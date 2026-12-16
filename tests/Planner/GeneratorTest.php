<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Planner\Field;
use Turnout\Viewer\Planner\Generated;
use Turnout\Viewer\Planner\Generator;
use Turnout\Viewer\Planner\NewComponent;
use Turnout\Viewer\Planner\NewType;
use Turnout\Viewer\Planner\Plan;
use Turnout\Viewer\Planner\PlanStage;
use Turnout\Viewer\Planner\Problem;
use Turnout\Viewer\Planner\Project;
use Turnout\Viewer\Tests\Given;

use function Safe\file_get_contents;
use function Safe\file_put_contents;
use function Safe\json_encode;
use function Safe\mkdir;

final class GeneratorTest extends TestCase
{
    private const string COMPONENT = 'Shop\\Application\\PlaceOrder\\Component\\';

    private const string ORDER = 'Shop\\Domain\\Order';

    private const string RECEIPT = 'Shop\\Domain\\Receipt';

    private string $root;

    public static function setUpBeforeClass(): void
    {
        Shop::load();
    }

    protected function setUp(): void
    {
        $this->root = Shop::copy();
    }

    protected function tearDown(): void
    {
        Given::remove($this->root);
    }

    public function testWritesThePipelinesClassAndTheNewComponentsItNames(): void
    {
        $generated = $this->generator()->generate(self::plan(), ['Shop\\Domain\\Receipt'], []);

        self::assertInstanceOf(Generated::class, $generated);
        self::assertSame(
            [
                'Shop\\Application\\PlaceOrder\\PlaceOrder' => 'src/Application/PlaceOrder/PlaceOrder.php',
                self::COMPONENT . 'WriteReceipt' => 'src/Application/PlaceOrder/Component/WriteReceipt.php',
            ],
            $generated->files,
        );
        self::assertSame([], $generated->tools);
        self::assertSame([], $generated->problems);
        self::assertSame(['s1' => 19, 's2' => 20], $generated->lines);
        self::assertStringContainsString(
            "->pipe(WriteReceipt::class);\n",
            file_get_contents("$this->root/src/Application/PlaceOrder/PlaceOrder.php"),
        );
        self::assertStringContainsString(
            'final readonly class WriteReceipt',
            file_get_contents("$this->root/src/Application/PlaceOrder/Component/WriteReceipt.php"),
        );
        // a new component no stage names is not written
        self::assertFileDoesNotExist("$this->root/src/Application/PlaceOrder/Component/Unused.php");
    }

    public function testWritesThePlansNewTypesAndItsTestStubs(): void
    {
        file_put_contents(
            "$this->root/composer.json",
            '{"autoload": {"psr-4": {"Shop\\\\": "src/"}}, "autoload-dev": {"psr-4": {"Shop\\\\Tests\\\\": "tests/"}}}',
        );
        file_put_contents("$this->root/behat.php", "<?php\n\nreturn new Config()->withContexts(\n    A::class,\n);\n");
        mkdir("$this->root/tests/Application", 0777, true);
        file_put_contents("$this->root/tests/Application/LastResult.php", '<?php');
        mkdir("$this->root/vendor/bin", 0777, true);
        file_put_contents("$this->root/vendor/bin/phpunit", '<?php');
        file_put_contents(
            "$this->root/vendor/bin/phpstan",
            '<?php file_put_contents("checked.txt", implode(" ", array_slice($argv, 6)));',
        );
        $plan = self::plan();
        $plan = new Plan($plan->name, $plan->class, $plan->inputType, $plan->stages, $plan->components, [
            new NewType('Shop\\Application\\PlaceOrder\\Error\\Refused', 'error', [new Field('why', 'string')]),
        ], true);

        $generated = $this->generator()->generate($plan, [self::RECEIPT], []);

        self::assertInstanceOf(Generated::class, $generated);
        self::assertSame(
            'src/Application/PlaceOrder/Error/Refused.php',
            $generated->files['Shop\\Application\\PlaceOrder\\Error\\Refused'] ?? null,
        );
        self::assertStringContainsString(
            'final readonly class Refused implements DomainError',
            file_get_contents("$this->root/src/Application/PlaceOrder/Error/Refused.php"),
        );
        self::assertSame(
            [
                'features/place_order.feature',
                'tests/Application/PlaceOrderContext.php',
                'tests/Unit/Application/PlaceOrder/WriteReceiptTest.php',
            ],
            $generated->tests,
        );
        foreach ($generated->tests as $test) {
            self::assertFileExists("$this->root/$test");
        }
        self::assertSame(["behat.php: the use case's context added to its contexts"], $generated->notes);
        self::assertStringContainsString("    PlaceOrderContext::class,\n", file_get_contents("$this->root/behat.php"));
        self::assertSame(
            'src/Application/PlaceOrder/PlaceOrder.php src/Application/PlaceOrder/Component/WriteReceipt.php '
                . 'src/Application/PlaceOrder/Error/Refused.php tests/Application/PlaceOrderContext.php '
                . 'tests/Unit/Application/PlaceOrder/WriteReceiptTest.php',
            file_get_contents("$this->root/checked.txt"),
        );
    }

    public function testNeverWritesOverATestStubThatIsThere(): void
    {
        $plan = self::plan();
        $plan = new Plan($plan->name, $plan->class, $plan->inputType, $plan->stages, $plan->components, [], true);
        mkdir("$this->root/vendor/bin", 0777, true);
        file_put_contents("$this->root/vendor/bin/phpunit", '<?php');
        file_put_contents(
            "$this->root/composer.json",
            '{"autoload": {"psr-4": {"Shop\\\\": "src/"}}, "autoload-dev": {"psr-4": {"Shop\\\\Tests\\\\": "tests/"}}}',
        );
        mkdir("$this->root/tests/Unit/Application/PlaceOrder", 0777, true);
        file_put_contents("$this->root/tests/Unit/Application/PlaceOrder/WriteReceiptTest.php", '<?php // mine');

        self::assertSame(
            'tests/Unit/Application/PlaceOrder/WriteReceiptTest.php is there already: the planner never overwrites a '
                . 'file, so nothing was written',
            $this->generator()->generate($plan, [], []),
        );
        self::assertFileDoesNotExist("$this->root/src/Application/PlaceOrder/PlaceOrder.php");
    }

    public function testNeverOverwritesWritingNothingWhenAClassIsThere(): void
    {
        file_put_contents("$this->root/src/Application/PlaceOrder/Component/WriteReceipt.php", '<?php // mine');

        self::assertSame(
            self::COMPONENT . 'WriteReceipt is there already (src/Application/PlaceOrder/Component/WriteReceipt.php): '
                . 'the planner never overwrites code, so nothing was written',
            $this->generator()->generate(self::plan(), [], []),
        );
        self::assertFileDoesNotExist("$this->root/src/Application/PlaceOrder/PlaceOrder.php");
        self::assertSame(
            '<?php // mine',
            file_get_contents("$this->root/src/Application/PlaceOrder/Component/WriteReceipt.php"),
        );
    }

    public function testNeverWritesOverAClassTheProjectLoadsFromElsewhere(): void
    {
        $plan = new Plan('Order', 'Shop\\Domain\\Order', 'string', [], []);
        Given::remove("$this->root/src/Domain/Order.php");

        self::assertSame(
            'Shop\\Domain\\Order is there already (src/Domain/Order.php): '
                . 'the planner never overwrites code, so nothing was written',
            $this->generator()->generate($plan, [], []),
        );
    }

    public function testWritesNothingOutsideTheProjectsNamespaces(): void
    {
        $plan = new Plan('Elsewhere', 'Elsewhere\\Thing', 'string', [], []);

        self::assertSame(
            "Elsewhere\\Thing is outside the project's namespaces (autoload.psr-4 in composer.json): "
                . 'nothing was written',
            $this->generator()->generate($plan, [], []),
        );
    }

    public function testRunsTheProjectsCodeStyleFixerThenPhpstanOnTheNewFiles(): void
    {
        // the project's code style: its phpcs.xml.dist
        mkdir("$this->root/vendor/bin", 0777, true);
        file_put_contents(
            "$this->root/vendor/bin/phpcbf",
            '<?php file_put_contents("fixed.txt", implode(" ", array_slice($argv, 1)));',
        );
        file_put_contents("$this->root/vendor/bin/phpstan", '<?php echo ' . var_export(json_encode([
            'totals' => ['errors' => 1, 'file_errors' => 2],
            'files' => [
                "$this->root/src/Application/PlaceOrder/Component/WriteReceipt.php" => [
                    'errors' => 1,
                    'messages' => [['message' => 'is #[NoThrow] but throws LogicException.', 'line' => 18]],
                ],
                '/elsewhere/Other.php' => ['errors' => 1, 'messages' => [['message' => 'odd'], 'not a message']],
            ],
            'errors' => ['Ignored error pattern was not matched'],
        ]), true) . '; file_put_contents("checked.txt", implode(" ", array_slice($argv, 1)));');

        $generated = $this->generator()->generate(self::plan(), ['Shop\\Domain\\Receipt'], []);

        self::assertInstanceOf(Generated::class, $generated);
        self::assertSame(['phpcbf', 'phpstan'], $generated->tools);
        self::assertSame(
            'src/Application/PlaceOrder/PlaceOrder.php src/Application/PlaceOrder/Component/WriteReceipt.php',
            file_get_contents("$this->root/fixed.txt"),
        );
        self::assertSame(
            'analyse --error-format=json --no-progress --no-interaction --memory-limit=1G '
                . 'src/Application/PlaceOrder/PlaceOrder.php src/Application/PlaceOrder/Component/WriteReceipt.php',
            file_get_contents("$this->root/checked.txt"),
        );
        self::assertEquals(
            [
                new Problem(
                    'src/Application/PlaceOrder/Component/WriteReceipt.php',
                    18,
                    'is #[NoThrow] but throws LogicException.',
                ),
                new Problem('/elsewhere/Other.php', null, 'odd'),
                new Problem(null, null, 'Ignored error pattern was not matched'),
            ],
            $generated->problems,
        );
    }

    public function testRunsNoCodeStyleFixerWithoutTheProjectsCodeStyle(): void
    {
        Given::remove("$this->root/phpcs.xml.dist");
        mkdir("$this->root/vendor/bin", 0777, true);
        file_put_contents("$this->root/vendor/bin/phpcbf", '<?php file_put_contents("fixed.txt", "PEAR");');

        $generated = $this->generator()->generate(self::plan(), [], []);

        self::assertInstanceOf(Generated::class, $generated);
        self::assertSame([], $generated->tools);
        self::assertFileDoesNotExist("$this->root/fixed.txt");
    }

    public function testFindsTheProjectsCodeStyleByEachNamePhpcsReads(): void
    {
        Given::remove("$this->root/phpcs.xml.dist");
        mkdir("$this->root/vendor/bin", 0777, true);
        file_put_contents("$this->root/vendor/bin/phpcbf", '<?php');
        $plan = static fn (string $name): Plan => new Plan($name, "Shop\\Application\\$name", 'string', [], []);

        foreach (['phpcs.xml', '.phpcs.xml', '.phpcs.xml.dist'] as $index => $file) {
            file_put_contents("$this->root/$file", '<ruleset name="shop"/>');
            $generated = $this->generator()->generate($plan("Plan$index"), [], []);
            Given::remove("$this->root/$file");

            self::assertInstanceOf(Generated::class, $generated);
            self::assertSame(['phpcbf'], $generated->tools, $file);
        }
    }

    public function testSaysWhenPhpstanDidNotFinish(): void
    {
        mkdir("$this->root/vendor/bin", 0777, true);
        file_put_contents("$this->root/vendor/bin/phpstan", '<?php fwrite(STDERR, "Out of memory\n"); exit(255);');
        $plan = new Plan('Show', 'Shop\\Application\\Show', 'string', [], []);

        $said = $this->generator()->generate($plan, [], []);
        file_put_contents("$this->root/vendor/bin/phpstan", '<?php exit(1);');
        Given::remove("$this->root/src/Application/Show.php");
        $silent = $this->generator()->generate($plan, [], []);

        self::assertInstanceOf(Generated::class, $said);
        self::assertEquals([new Problem(null, null, 'PHPStan did not finish: Out of memory')], $said->problems);
        self::assertInstanceOf(Generated::class, $silent);
        self::assertEquals([new Problem(null, null, 'PHPStan did not finish: exit code 1')], $silent->problems);
    }

    private function generator(): Generator
    {
        $project = Project::of($this->root);
        self::assertInstanceOf(Project::class, $project);

        return new Generator($project);
    }

    private static function plan(): Plan
    {
        return new Plan(
            'Place order',
            'Shop\\Application\\PlaceOrder\\PlaceOrder',
            'Shop\\Domain\\Order',
            [
                new PlanStage('s1', 'step', self::COMPONENT . 'Nothing', null),
                new PlanStage('s2', 'step', self::COMPONENT . 'WriteReceipt', null),
            ],
            [
                new NewComponent(self::COMPONENT . 'WriteReceipt', 'step', self::ORDER, [self::RECEIPT], [], true),
                new NewComponent(self::COMPONENT . 'Unused', 'step', self::ORDER, [self::RECEIPT], [], false),
            ],
        );
    }
}
