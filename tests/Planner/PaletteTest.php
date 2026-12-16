<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Planner\Palette;
use Turnout\Viewer\Planner\Project;
use Turnout\Viewer\Tests\Given;

use function Safe\file_put_contents;
use function Safe\mkdir;
use function Safe\spl_autoload_register;

final class PaletteTest extends TestCase
{
    public static function setUpBeforeClass(): void
    {
        Shop::load();
    }

    public function testFindsTheProjectsComponentsAndPipelinesByScanningItsNamespaces(): void
    {
        $palette = Palette::of(self::project(Shop::ROOT));

        self::assertSame(
            [
                'Shop\\Application\\PlaceOrder\\Component\\CheckItems',
                'Shop\\Application\\PlaceOrder\\Component\\ReserveStock',
                'Shop\\Application\\Shared\\AnswerProblem',
                'Shop\\Application\\Shared\\StampOrder',
                'Shop\\Application\\ShowOrder\\ShowOrder',
            ],
            array_column($palette->components, 'class'),
        );
        self::assertSame([], $palette->skipped);
    }

    public function testDescribesAComponentAsTheLibraryReadsAStepNamedByClass(): void
    {
        [$checkItems, $reserveStock, $answerProblem] = Palette::of(self::project(Shop::ROOT))->components;

        self::assertSame(
            [
                'class' => 'Shop\\Application\\PlaceOrder\\Component\\CheckItems',
                'kind' => 'component',
                'title' => 'CheckItems',
                'group' => 'Application\\PlaceOrder\\Component',
                'file' => 'src/Application/PlaceOrder/Component/CheckItems.php',
                'line' => 15,
                'inputType' => 'Shop\\Application\\PlaceOrder\\Data\\NewOrder',
                'value' => ['Shop\\Application\\PlaceOrder\\Data\\NewOrder'],
                'errors' => ['Shop\\Domain\\EmptyOrder'],
                'breaks' => false,
            ],
            $checkItems,
        );
        self::assertTrue($reserveStock['breaks']);
        self::assertSame('Shop\\Domain\\EmptyOrder|Shop\\Domain\\OutOfStock', $answerProblem['inputType']);
        self::assertArrayNotHasKey('effects', $answerProblem);
    }

    public function testReadsWhatAStepMarkedEffectsYieldsAndGives(): void
    {
        $stampOrder = Palette::of(self::project(Shop::ROOT))->components[3];

        self::assertSame(['DateTimeImmutable'], $stampOrder['value']);
        self::assertSame(['Turnout\\Pipeline\\Progress'], $stampOrder['effects'] ?? null);
    }

    public function testReadsAPipelineFromTheTypeItsClassDeclares(): void
    {
        $showOrder = Palette::of(self::project(Shop::ROOT))->components[4];

        self::assertSame('pipeline', $showOrder['kind']);
        self::assertSame('Application\\ShowOrder', $showOrder['group']);
        self::assertSame('string', $showOrder['inputType']);
        self::assertSame(['Shop\\Domain\\Order'], $showOrder['value']);
        self::assertSame(['Shop\\Domain\\OrderNotFound'], $showOrder['errors']);
        self::assertTrue($showOrder['breaks']);
    }

    public function testKnowsEveryClassFoundAndNamedWithWhatItExtendsAndImplements(): void
    {
        $classes = Palette::of(self::project(Shop::ROOT))->classes;

        self::assertSame(
            [
                'short' => 'OutOfStock',
                'kind' => 'class',
                'ancestors' => ['Shop\\Domain\\StockProblem', 'Turnout\\Pipeline\\DomainError'],
                'error' => true,
                'project' => true,
            ],
            $classes['Shop\\Domain\\OutOfStock'],
        );
        // named in a component's types: what it gives, what it yields
        self::assertSame(
            [
                'short' => 'DateTimeImmutable',
                'kind' => 'class',
                'ancestors' => ['DateTimeInterface'],
                'error' => false,
                'project' => false,
            ],
            $classes['DateTimeImmutable'],
        );
        self::assertFalse($classes['Turnout\\Pipeline\\Progress']['project']);
        self::assertArrayNotHasKey('Generator', $classes);
        // found by scanning, though it has no __invoke()
        self::assertFalse($classes['Shop\\Support\\Clock']['error']);
        // the library's errors, always
        self::assertSame(
            ['short' => 'DomainError', 'kind' => 'interface', 'ancestors' => [], 'error' => true, 'project' => false],
            $classes['Turnout\\Pipeline\\DomainError'],
        );
        self::assertSame(['Turnout\\Pipeline\\DomainError'], $classes['Turnout\\Pipeline\\BrokenPipe']['ancestors']);
        self::assertSame(array_keys($classes), array_values(array_unique(array_keys($classes))));
        $sorted = array_keys($classes);
        sort($sorted);
        self::assertSame($sorted, array_keys($classes));
    }

    public function testLeavesOutWhatCannotBePlacedAndSaysWhatCannotBeRead(): void
    {
        $root = Shop::copy();
        try {
            mkdir("$root/more/Broken", 0777, true);
            file_put_contents(
                "$root/composer.json",
                '{"autoload": {"psr-4": '
                    . '{"Shop\\\\": "src/", "Planner\\\\Scanned\\\\": "more/", "Nowhere\\\\": "gone/"}}}',
            );
            file_put_contents("$root/more/functions.php", "<?php\nfunction planned_helper(): void {}\n");
            file_put_contents("$root/more/Readme.txt", 'not PHP');
            file_put_contents(
                "$root/more/Abstract.php",
                '<?php namespace Planner\\Scanned; abstract class Abstract_ {}',
            );
            file_put_contents(
                "$root/more/Base.php",
                "<?php namespace Planner\\Scanned;\n"
                    . 'abstract class Base { public function __invoke(int $a): int { return $a; } }',
            );
            file_put_contents(
                "$root/more/Choice.php",
                "<?php namespace Planner\\Scanned;\n"
                    . 'enum Choice { case Yes; public function __invoke(int $a): int { return $a; } }',
            );
            file_put_contents(
                "$root/more/Step.php",
                "<?php namespace Planner\\Scanned;\ninterface Step { public function __invoke(int \$a): string; }",
            );
            file_put_contents(
                "$root/more/Broken/Orphan.php",
                "<?php namespace Planner\\Scanned\\Broken;\nfinal class Orphan extends \\Planner\\Missing {}",
            );
            spl_autoload_register(static function (string $class) use ($root): void {
                $prefix = 'Planner\\Scanned\\';
                if (str_starts_with($class, $prefix)) {
                    $file = "$root/more/" . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
                    if (is_file($file)) {
                        require_once $file;
                    }
                }
            });
            $palette = Palette::of(self::project($root));

            $scanned = array_values(array_filter(
                array_column($palette->components, 'class'),
                static fn (string $class): bool => str_starts_with($class, 'Planner\\'),
            ));
            self::assertSame(['Planner\\Scanned\\Step'], $scanned);
            self::assertSame('(top)', $palette->components[0]['group']);
            self::assertSame('Planner\\Scanned\\Broken\\Orphan', $palette->skipped[0]['class']);
            self::assertStringContainsString('Planner\\Missing', $palette->skipped[0]['reason']);
            self::assertSame('enum', $palette->classes['Planner\\Scanned\\Choice']['kind']);
        } finally {
            Given::remove($root);
        }
    }

    private static function project(string $root): Project
    {
        $project = Project::of($root);
        self::assertInstanceOf(Project::class, $project);

        return $project;
    }
}
