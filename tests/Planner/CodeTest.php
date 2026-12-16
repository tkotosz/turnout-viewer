<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Planner\Code;
use Turnout\Viewer\Planner\Field;
use Turnout\Viewer\Planner\InvalidPlan;
use Turnout\Viewer\Planner\NewComponent;
use Turnout\Viewer\Planner\NewType;
use Turnout\Viewer\Planner\Plan;
use Turnout\Viewer\Planner\PlanPart;
use Turnout\Viewer\Planner\PlanStage;

final class CodeTest extends TestCase
{
    private const string COMPONENT = 'Shop\\Application\\PlaceOrder\\Component\\';

    private const string NEW_ORDER = 'Shop\\Application\\PlaceOrder\\Data\\NewOrder';

    private const string ORDER = 'Shop\\Domain\\Order';

    private const string RECEIPT = 'Shop\\Domain\\Receipt';

    private const string BROKEN = 'Turnout\\Pipeline\\BrokenPipe';

    private const string EMPTY = 'Shop\\Domain\\EmptyOrder';

    public static function setUpBeforeClass(): void
    {
        Shop::load();
    }

    public function testWritesThePipelinesClassItsStepsNamedByClassItsImportsSorted(): void
    {
        $plan = new Plan('Place order', 'Shop\\Application\\PlaceOrder\\PlaceOrder', self::NEW_ORDER, [
            new PlanStage('s1', 'step', self::COMPONENT . 'CheckItems', null),
            new PlanStage('s2', 'step', self::COMPONENT . 'ReserveStock', "Reserve the stock's items"),
            new PlanStage('s3', 'tee', self::COMPONENT . 'Audit', null),
            new PlanStage('s4', 'handler', 'Shop\\Application\\Shared\\AnswerProblem', null),
        ], []);

        $written = Code::pipeline($plan, [self::ORDER, self::RECEIPT], [self::BROKEN]);

        self::assertSame(<<<'PHP'
            <?php

            declare(strict_types=1);

            namespace Shop\Application\PlaceOrder;

            use Shop\Application\PlaceOrder\Component\Audit;
            use Shop\Application\PlaceOrder\Component\CheckItems;
            use Shop\Application\PlaceOrder\Component\ReserveStock;
            use Shop\Application\PlaceOrder\Data\NewOrder;
            use Shop\Application\Shared\AnswerProblem;
            use Shop\Domain\Order;
            use Shop\Domain\Receipt;
            use Turnout\Pipeline\BrokenPipe;
            use Turnout\Pipeline\Pipeline;

            final readonly class PlaceOrder
            {
                /** @return Pipeline<NewOrder, Order|Receipt, BrokenPipe> */
                public function __invoke(): Pipeline
                {
                    return Pipeline::for(NewOrder::class, 'Place order')
                        ->pipe(CheckItems::class)
                        ->pipe(ReserveStock::class, 'Reserve the stock\'s items')
                        ->tee(Audit::class)
                        ->pipeError(AnswerProblem::class);
                }
            }

            PHP, $written->code);
        self::assertSame(['s1' => 23, 's2' => 24, 's3' => 25, 's4' => 26], $written->lines);
    }

    public function testWritesTheConstructsWithTheirPipelines(): void
    {
        $order = 'Shop\\Domain\\Order';
        $plan = new Plan('Constructs', 'Shop\\Constructs', 'list<Shop\\Domain\\Order>', [
            new PlanStage('s1', 'each', null, null, [
                new PlanPart('order', $order, [new PlanStage('s2', 'step', 'Shop\\Domain\\Receive', null)]),
            ]),
            new PlanStage('s3', 'tee', null, 'Log them', [new PlanPart('log', 'iterable<Shop\\Domain\\Order>', [])]),
            new PlanStage('s4', 'choose', null, 'Which', [
                new PlanPart('first', '?string', []),
                new PlanPart('second', 'string|int', []),
            ]),
            new PlanStage('s5', 'validateAll', null, null, [
                new PlanPart('id', 'mixed', [
                    new PlanStage('s6', 'pipeline', 'Shop\\Application\\ShowOrder\\ShowOrder', null),
                ]),
                new PlanPart('it\'s', 'array<string, bool>', []),
            ], 'Shop\\Domain\\Receipt'),
            new PlanStage('s7', 'tee', null, null, [new PlanPart('again', $order, [])]),
            new PlanStage('s8', 'all', null, null, [new PlanPart('maybe', 'null|int', [])]),
        ], []);

        $written = Code::pipeline($plan, ['Shop\\Domain\\Receipt'], []);

        self::assertStringContainsString(<<<'PHP'
                /** @return Pipeline<list<Order>, Receipt, never> */
                public function __invoke(): Pipeline
                {
                    return Pipeline::for(Type::listOf(Order::class), 'Constructs')
                        ->pipe(Pipeline::each(
                            Pipeline::for(Order::class, 'order')
                                ->pipe(Receive::class),
                        ))
                        ->tee(
                            Pipeline::for(Type::iterableOf(Order::class), 'log'),
                            'Log them',
                        )
                        ->pipe(Pipeline::choose(
                            Pipeline::for(Type::nullable(Type::string()), 'first'),
                            Pipeline::for(Type::anyOf(Type::string(), Type::int()), 'second'),
                        ), 'Which')
                        ->pipe(Pipeline::validateAll([
                            'id' => Pipeline::for(Type::mixed(), 'id')
                                ->pipe(ShowOrder::class),
                            'it\'s' => Pipeline::for(Type::arrayOf(Type::bool()), 'it\'s'),
                        ], Receipt::class))
                        ->tee(
                            Pipeline::for(Order::class, 'again'),
                        )
                        ->pipe(Pipeline::all([
                            'maybe' => Pipeline::for(Type::nullable(Type::int()), 'maybe'),
                        ]));
                }
            PHP, $written->code);
        self::assertStringContainsString(
            "use Shop\\Application\\ShowOrder\\ShowOrder;\nuse Shop\\Domain\\Order;",
            $written->code,
        );
        self::assertStringContainsString(
            "use Tkotosz\\Types\\Type;\nuse Turnout\\Pipeline\\Pipeline;\n",
            $written->code,
        );
        self::assertSame(
            ['s1' => 20, 's2' => 22, 's3' => 24, 's4' => 28, 's5' => 32, 's6' => 34, 's7' => 37, 's8' => 40],
            $written->lines,
        );
    }

    public function testWrapsALongReturnTypeAndAliasesClassesOfTheSameName(): void
    {
        $plan = new Plan('Long', 'Shop\\Domain\\Long', 'Shop\\Application\\PlaceOrder\\Data\\NewOrder', [], []);

        $written = Code::pipeline(
            $plan,
            [self::NEW_ORDER, self::ORDER, self::RECEIPT, 'list<Shop\\Domain\\Order>'],
            ['Shop\\Domain\\EmptyOrder', 'Shop\\Domain\\OutOfStock', 'Shop\\Domain\\OrderNotFound', self::BROKEN],
        );

        self::assertStringContainsString(<<<'PHP'
                /**
                 * @return Pipeline<
                 *     NewOrder,
                 *     NewOrder|Order|Receipt|list<Order>,
                 *     EmptyOrder|OutOfStock|OrderNotFound|BrokenPipe,
                 * >
                 */
                public function __invoke(): Pipeline
                {
                    return Pipeline::for(NewOrder::class, 'Long');
                }
            PHP, $written->code);
        // a class of the file's own namespace needs no use; the others do
        self::assertStringNotContainsString('use Shop\\Domain\\Order;', $written->code);
        self::assertStringContainsString(
            "use Shop\\Application\\PlaceOrder\\Data\\NewOrder;\nuse Turnout\\Pipeline\\BrokenPipe;",
            $written->code,
        );
    }

    public function testRefusesAnInputTypeThatCannotBeWrittenForPipelineFor(): void
    {
        $this->expectExceptionObject(new InvalidPlan(
            'callable cannot be the type a pipeline takes: a class, a scalar, a list of one, or a union of those',
        ));

        Code::pipeline(new Plan('Odd', 'Shop\\Odd', 'callable', [], []), [], []);
    }

    public function testWritesANewComponentTypedAsGivenNotImplementedYet(): void
    {
        $code = Code::component(new NewComponent(
            self::COMPONENT . 'WriteReceipt',
            'step',
            'Shop\\Domain\\Order',
            ['Shop\\Domain\\Receipt'],
            ['Shop\\Domain\\OutOfStock'],
            true,
        ));

        self::assertSame(<<<'PHP'
            <?php

            declare(strict_types=1);

            namespace Shop\Application\PlaceOrder\Component;

            use LogicException;
            use Shop\Domain\Order;
            use Shop\Domain\OutOfStock;
            use Shop\Domain\Receipt;
            use Tkotosz\NoThrow\NoThrow;

            final readonly class WriteReceipt
            {
                /** @throws LogicException not implemented yet */
                #[NoThrow]
                public function __invoke(Order $order): Receipt|OutOfStock
                {
                    throw new LogicException('Not implemented yet');
                }
            }

            PHP, $code);
    }

    public function testWritesWhatTheNativeTypesCannotSayInPhpDoc(): void
    {
        $tee = Code::component(new NewComponent('Shop\\Audit', 'tee', 'list<Shop\\Domain\\Order>', ['x'], [], false));
        $handler = Code::component(new NewComponent(
            'Shop\\Answer',
            'handler',
            'Shop\\Domain\\EmptyOrder|Shop\\Domain\\OutOfStock',
            ['non-empty-string', 'Turnout\\Pipeline\\Invalid<Shop\\Domain\\OutOfStock>'],
            [],
            false,
        ));
        $step = Code::component(new NewComponent(
            'Shop\\Count',
            'step',
            'array{a: int}|iterable<int>',
            ['positive-int', 'mixed'],
            ['Shop\\Domain\\Lost'],
            false,
        ));
        $nothing = Code::component(new NewComponent('Shop\\Nothing', 'step', 'string', [], [], false));
        $logs = Code::component(
            new NewComponent('Shop\\Logs', 'tee', self::ORDER, [], ['Shop\\Domain\\OutOfStock', self::EMPTY], false),
        );

        self::assertStringContainsString(<<<'PHP'
                /**
                 * @param list<Order> $items
                 * @throws LogicException not implemented yet
                 */
                public function __invoke(array $items): void
            PHP, $tee);
        self::assertStringContainsString(<<<'PHP'
                /**
                 * @return non-empty-string|Invalid<OutOfStock>
                 * @throws LogicException not implemented yet
                 */
                public function __invoke(EmptyOrder|OutOfStock $error): string|Invalid
            PHP, $handler);
        self::assertStringContainsString(<<<'PHP'
                /**
                 * @param array{a: int}|iterable<int> $items
                 * @return positive-int|mixed|Lost
                 * @throws LogicException not implemented yet
                 */
                public function __invoke(array|iterable $items): mixed
            PHP, $step);
        self::assertStringContainsString('use Shop\\Domain\\Lost;', $step);
        self::assertStringContainsString('public function __invoke(string $value): void', $nothing);
        self::assertStringContainsString('public function __invoke(Order $order): OutOfStock|EmptyOrder|null', $logs);
    }

    public function testWritesANewDataClassItsFieldsPromotedInItsConstructor(): void
    {
        $written = Code::type(new NewType('Shop\\Application\\PlaceOrder\\Data\\Placed', 'data', [
            new Field('order', self::ORDER),
            new Field('lines', 'non-empty-list<Shop\\Domain\\Item>'),
            new Field('note', '?string'),
        ]));

        self::assertSame(<<<'PHP'
            <?php

            declare(strict_types=1);

            namespace Shop\Application\PlaceOrder\Data;

            use Shop\Domain\Item;
            use Shop\Domain\Order;
            use Tkotosz\NoThrow\NoThrow;

            final readonly class Placed
            {
                /** @param non-empty-list<Item> $lines */
                #[NoThrow]
                public function __construct(public Order $order, public array $lines, public ?string $note)
                {
                }
            }

            PHP, $written);
    }

    public function testWritesANewDomainErrorAndWrapsALongConstructor(): void
    {
        $error = Code::type(new NewType('Shop\\Application\\PlaceOrder\\Error\\OutOfItems', 'error', [
            new Field('order', self::ORDER),
            new Field('missingItems', 'list<Shop\\Domain\\Item>'),
            new Field('alsoMissing', 'array<string, int>'),
            new Field('whenAskedForTheThirdTime', 'string|int'),
        ]));
        $empty = Code::type(new NewType('Shop\\Domain\\Nothing', 'error', []));

        self::assertSame(<<<'PHP'
            <?php

            declare(strict_types=1);

            namespace Shop\Application\PlaceOrder\Error;

            use Shop\Domain\Item;
            use Shop\Domain\Order;
            use Tkotosz\NoThrow\NoThrow;
            use Turnout\Pipeline\DomainError;

            final readonly class OutOfItems implements DomainError
            {
                /**
                 * @param list<Item> $missingItems
                 * @param array<string, int> $alsoMissing
                 */
                #[NoThrow]
                public function __construct(
                    public Order $order,
                    public array $missingItems,
                    public array $alsoMissing,
                    public string|int $whenAskedForTheThirdTime,
                ) {
                }
            }

            PHP, $error);
        self::assertStringEndsWith("final readonly class Nothing implements DomainError\n{\n}\n", $empty);
    }
}
