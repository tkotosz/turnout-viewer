<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Planner\Field;
use Turnout\Viewer\Planner\NewType;
use Turnout\Viewer\Planner\Plan;
use Turnout\Viewer\Planner\Project;
use Turnout\Viewer\Planner\TestStubs;
use Turnout\Viewer\Tests\Given;

use function Safe\file_put_contents;
use function Safe\mkdir;

final class TestStubsTest extends TestCase
{
    private const string PLACE_ORDER = 'Shop\\Application\\PlaceOrder\\PlaceOrder';

    private const string WRITE_RECEIPT = 'Shop\\Application\\PlaceOrder\\Component\\WriteReceipt';

    private const string BEHAT = <<<'PHP'
        <?php

        declare(strict_types=1);

        use Behat\Config\Config;
        use Behat\Config\Profile;
        use Behat\Config\Suite;
        use Shop\Tests\Application\ExampleContext;
        use Shop\Tests\TestContainer;

        return new Config()->withProfile(
            new Profile('default')->withSuite(
                new Suite('application', ['autowire' => true])->withContexts(
                    ExampleContext::class,
                ),
            ),
        );

        PHP;

    private string $root;

    public static function setUpBeforeClass(): void
    {
        Shop::load();
    }

    protected function setUp(): void
    {
        $this->root = Shop::copy();
        file_put_contents(
            "$this->root/composer.json",
            '{"autoload": {"psr-4": {"Shop\\\\": "src/"}}, "autoload-dev": {"psr-4": {"Shop\\\\Tests\\\\": "tests/"}}}',
        );
        file_put_contents("$this->root/behat.php", self::BEHAT);
        mkdir("$this->root/tests/Application", 0777, true);
        file_put_contents("$this->root/tests/Application/LastResult.php", '<?php');
        mkdir("$this->root/vendor/bin", 0777, true);
        file_put_contents("$this->root/vendor/bin/phpunit", '<?php');
    }

    protected function tearDown(): void
    {
        Given::remove($this->root);
    }

    public function testWritesAUseCasesFeatureAndContextAndAUnitTestForEachNewComponent(): void
    {
        $stubs = TestStubs::of(self::plan('Shop\\Application\\PlaceOrder\\Data\\NewOrder'), $this->project(), [
            self::WRITE_RECEIPT,
            'Shop\\Domain\\Stamp',
        ]);

        self::assertSame(
            [
                'features/place_order.feature',
                'tests/Application/PlaceOrderContext.php',
                'tests/Unit/Application/PlaceOrder/WriteReceiptTest.php',
                'tests/Unit/Domain/StampTest.php',
            ],
            array_keys($stubs->files),
        );
        self::assertSame([], $stubs->notes);
        self::assertSame(<<<'GHERKIN'
            Feature: Place order
              In order to …
              As …
              I want …

              Rules:
                - …

              Scenario: …
                When place order with 1
                # Then …: what it gives, or the domain error it refuses with

            GHERKIN, $stubs->files['features/place_order.feature']);
        self::assertSame(<<<'PHP'
            <?php

            declare(strict_types=1);

            namespace Shop\Tests\Application;

            use Behat\Behat\Context\Context;
            use Behat\Step\When;
            use Shop\Application\PlaceOrder\Data\NewOrder;
            use Shop\Application\PlaceOrder\PlaceOrder;
            use Turnout\Pipelines;

            /**
             * The steps of the PlaceOrder use case (features/place_order.feature): the `When` that runs it,
             * its result kept in the scenario's LastResult; the `Then`s about what it gave are to write.
             */
            final class PlaceOrderContext implements Context
            {
                /** @param Pipelines $pipelines runs a use case, its steps made as the kernel makes them */
                public function __construct(
                    private readonly Pipelines $pipelines,
                    private readonly LastResult $lastResult,
                ) {
                }

                #[When('place order with :items')]
                public function placeOrder(int $items): void
                {
                    $this->lastResult->value = $this->pipelines->run(PlaceOrder::class, new NewOrder($items));
                }
            }

            PHP, $stubs->files['tests/Application/PlaceOrderContext.php']);
        self::assertSame(<<<'PHP'
            <?php

            declare(strict_types=1);

            namespace Shop\Tests\Unit\Application\PlaceOrder;

            use PHPUnit\Framework\TestCase;

            /** WriteReceipt: what it gives for what it takes, and the domain errors it gives. */
            final class WriteReceiptTest extends TestCase
            {
                public function testWhatItGives(): void
                {
                    self::markTestIncomplete('Not written yet: the tests of WriteReceipt');
                }
            }

            PHP, $stubs->files['tests/Unit/Application/PlaceOrder/WriteReceiptTest.php']);
        self::assertSame(<<<'PHP'
            <?php

            declare(strict_types=1);

            use Behat\Config\Config;
            use Behat\Config\Profile;
            use Behat\Config\Suite;
            use Shop\Tests\Application\ExampleContext;
            use Shop\Tests\Application\PlaceOrderContext;
            use Shop\Tests\TestContainer;

            return new Config()->withProfile(
                new Profile('default')->withSuite(
                    new Suite('application', ['autowire' => true])->withContexts(
                        ExampleContext::class,
                        PlaceOrderContext::class,
                    ),
                ),
            );

            PHP, $stubs->behat);
    }

    public function testMakesTheInputOfANewTypesFieldsFromTheStepsWordsWrappingALongRun(): void
    {
        $plan = new Plan(
            'Place a very long order, (really)',
            'Shop\\Application\\PlaceAVeryLongOrderForSomeoneSomewhere\\PlaceAVeryLongOrderForSomeoneSomewhere',
            'Shop\\Application\\Asked',
            [],
            [],
            [new NewType('Shop\\Application\\Asked', 'data', [
                new Field('who', 'string'),
                new Field('items', 'int'),
                new Field('weight', 'float'),
            ])],
            true,
        );

        $stubs = TestStubs::of($plan, $this->project(), []);

        $feature = $stubs->files['features/place_a_very_long_order_for_someone_somewhere.feature'] ?? '';
        self::assertStringContainsString('    When place a very long order really with "who", 1 and 1.5', $feature);
        self::assertStringContainsString(<<<'PHP'
                #[When('place a very long order really with :who, :items and :weight')]
                public function placeAVeryLongOrderForSomeoneSomewhere(string $who, int $items, float $weight): void
                {
                    $this->lastResult->value = $this->pipelines->run(
                        PlaceAVeryLongOrderForSomeoneSomewhere::class,
                        new Asked($who, $items, $weight),
                    );
                }
            PHP, $stubs->files['tests/Application/PlaceAVeryLongOrderForSomeoneSomewhereContext.php'] ?? '');
    }

    public function testTakesAScalarInputAsOneValue(): void
    {
        $stubs = TestStubs::of(self::plan('string'), $this->project(), []);

        self::assertStringContainsString(
            'When place order with "value"',
            $stubs->files['features/place_order.feature'] ?? '',
        );
        self::assertStringContainsString(<<<'PHP'
                #[When('place order with :value')]
                public function placeOrder(string $value): void
                {
                    $this->lastResult->value = $this->pipelines->run(PlaceOrder::class, $value);
                }
            PHP, $stubs->files['tests/Application/PlaceOrderContext.php'] ?? '');
    }

    public function testLeavesAnInputTheWordsCannotGiveToBeMadeByHand(): void
    {
        $plan = self::plan('Shop\\Application\\Asked');
        $withClass = new Plan($plan->name, $plan->class, $plan->inputType, [], [], [
            new NewType('Shop\\Application\\Asked', 'data', [new Field('order', 'Shop\\Domain\\Order')]),
        ], true);

        $stubs = TestStubs::of($withClass, $this->project(), []);
        $list = TestStubs::of(self::plan('list<Shop\\Domain\\Order>'), $this->project(), []);

        self::assertStringContainsString("    When place order\n", $stubs->files['features/place_order.feature'] ?? '');
        self::assertStringContainsString(<<<'PHP'
                /** @throws LogicException not written yet: the input made from the step's words */
                #[When('place order')]
                public function placeOrder(): void
                {
                    throw new LogicException('Make the Asked to run Place order with');
                }
            PHP, $stubs->files['tests/Application/PlaceOrderContext.php'] ?? '');
        self::assertStringContainsString(
            "throw new LogicException('Make the list<Shop\\\\Domain\\\\Order> to run Place order with');",
            $list->files['tests/Application/PlaceOrderContext.php'] ?? '',
        );
    }

    public function testNamesTheContextInFullWhenAnotherClassHasItsName(): void
    {
        file_put_contents(
            "$this->root/behat.php",
            str_replace('use Shop\\Tests\\TestContainer;', 'use Other\\PlaceOrderContext;', self::BEHAT),
        );

        $behat = TestStubs::of(self::plan('string'), $this->project(), [])->behat ?? '';

        self::assertStringContainsString("            \\Shop\\Tests\\Application\\PlaceOrderContext::class,\n", $behat);
        self::assertStringNotContainsString('use Shop\\Tests\\Application\\PlaceOrderContext;', $behat);
    }

    /** @return iterable<string, array{string, string}> */
    public static function uses(): iterable
    {
        $contexts = "\nreturn new Config()->withContexts(\n    A::class,\n);\n";
        $added = "\nreturn new Config()->withContexts(\n    A::class,\n    PlaceOrderContext::class,\n);\n";

        yield 'last of them' => [
            "<?php\n\nuse Behat\\Config\\Config;\n$contexts",
            "<?php\n\nuse Behat\\Config\\Config;\nuse Shop\\Tests\\Application\\PlaceOrderContext;\n$added",
        ];
        yield 'none yet' => [
            "<?php\n$contexts",
            "<?php\n\nuse Shop\\Tests\\Application\\PlaceOrderContext;\n$added",
        ];
        yield 'before the first after it by name, a longer name of it among them' => [
            "<?php\n\nuse Shop\\Tests\\Application\\PlaceOrderContext2;\nuse Shop\\Tests\\Zed;\n$contexts",
            "<?php\n\nuse Shop\\Tests\\Application\\PlaceOrderContext;\n"
                . "use Shop\\Tests\\Application\\PlaceOrderContext2;\nuse Shop\\Tests\\Zed;\n$added",
        ];
    }

    #[DataProvider('uses')]
    public function testPutsTheContextsUseLineAmongTheOthersByName(string $behat, string $added): void
    {
        file_put_contents("$this->root/behat.php", $behat);

        self::assertSame($added, TestStubs::of(self::plan('string'), $this->project(), [])->behat);
    }

    public function testSaysWhatItCannotAddToBehat(): void
    {
        file_put_contents("$this->root/behat.php", '<?php return new Config()->withContexts(A::class);');

        $stubs = TestStubs::of(self::plan('string'), $this->project(), []);

        self::assertNull($stubs->behat);
        self::assertSame(
            [
                'behat.php is left as it is (no one withContexts(…) to add to): '
                    . 'add PlaceOrderContext::class to its contexts',
            ],
            $stubs->notes,
        );
        self::assertArrayHasKey('tests/Application/PlaceOrderContext.php', $stubs->files);
    }

    public function testSaysWhyAStubIsNotWritten(): void
    {
        $other = new Plan('Show', 'Shop\\Application\\Show', 'string', [], [], [], true);

        self::assertSame(
            [
                'No feature: Shop\\Application\\Show is not a use case (a class named as its namespace\'s last part)',
            ],
            TestStubs::of($other, $this->project(), [])->notes,
        );
        Given::remove("$this->root/vendor");
        self::assertSame(
            [],
            array_keys(array_filter(
                TestStubs::of(self::plan('string'), $this->project(), [self::WRITE_RECEIPT])->files,
                static fn (string $file): bool => str_starts_with($file, 'tests/Unit'),
                ARRAY_FILTER_USE_KEY,
            )),
        );
        self::assertSame(
            ['No unit tests: the project has no PHPUnit (vendor/bin/phpunit)'],
            TestStubs::of(self::plan('string'), $this->project(), [self::WRITE_RECEIPT])->notes,
        );
        Given::remove("$this->root/tests/Application/LastResult.php");
        self::assertSame(
            ['No feature: the project\'s tests have no Application\\LastResult (autoload-dev.psr-4)'],
            TestStubs::of(self::plan('string'), $this->project(), [])->notes,
        );
        Given::remove("$this->root/behat.php");
        self::assertSame(
            ['No feature: the project has no behat.php'],
            TestStubs::of(self::plan('string'), $this->project(), [])->notes,
        );
        file_put_contents("$this->root/behat.php", self::BEHAT);
        file_put_contents("$this->root/composer.json", '{"autoload": {"psr-4": {"Shop\\\\": "src/"}}}');
        mkdir("$this->root/vendor/bin", 0777, true);
        file_put_contents("$this->root/vendor/bin/phpunit", '<?php');
        self::assertSame(
            [
                'No feature: the project\'s tests have no Application\\LastResult (autoload-dev.psr-4)',
                'No unit tests: the project names no namespace for its tests (autoload-dev.psr-4)',
            ],
            TestStubs::of(self::plan('string'), $this->project(), [self::WRITE_RECEIPT])->notes,
        );
    }

    public function testWritesNothingWhenThePlanAsksForNoTestStubs(): void
    {
        $plan = self::plan('string');
        $stubs = TestStubs::of(new Plan($plan->name, $plan->class, 'string', [], []), $this->project(), [
            self::WRITE_RECEIPT,
        ]);

        self::assertSame([], $stubs->files);
        self::assertNull($stubs->behat);
        self::assertSame([], $stubs->notes);
    }

    private function project(): Project
    {
        $project = Project::of($this->root);
        self::assertInstanceOf(Project::class, $project);

        return $project;
    }

    private static function plan(string $inputType): Plan
    {
        return new Plan('Place order', self::PLACE_ORDER, $inputType, [], [], [], true);
    }
}
