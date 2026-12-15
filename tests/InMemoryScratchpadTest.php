<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Document;
use Turnout\Viewer\InMemoryScratchpad;
use Turnout\Viewer\ScratchPiece;
use Turnout\Viewer\ScratchResult;
use Turnout\Viewer\Thrown;

final class InMemoryScratchpadTest extends TestCase
{
    public function testGivesTheServicesFilesGiven(): void
    {
        self::assertSame(
            ['tests/services.php', 'config/services.demo.php'],
            new InMemoryScratchpad(['tests/services.php', 'config/services.demo.php'])->servicesFiles(),
        );
        self::assertSame([], new InMemoryScratchpad()->servicesFiles());
    }

    public function testRunsAPieceOfCodeGivingTheResultGivenForIt(): void
    {
        $kept = [new Document('/r/1.json', 0, Given::trace('20261208-000001-000000-aaaa', 'Visit', 'v1'))];
        $visited = new ScratchResult('<pre class=sf-dump>3</pre>', "visited\n", null, $kept);
        $scratchpad = new InMemoryScratchpad(['tests/services.php'], ["run(Visit::class, 'ada')" => $visited]);

        self::assertSame($visited, $scratchpad->run("\n  run(Visit::class, 'ada')  \n", 'tests/services.php'));
        self::assertSame($visited, $scratchpad->run("run(Visit::class, 'ada')", null));
        self::assertSame(
            [
                ['code' => "\n  run(Visit::class, 'ada')  \n", 'services' => 'tests/services.php'],
                ['code' => "run(Visit::class, 'ada')", 'services' => null],
            ],
            $scratchpad->ran(),
        );
    }

    public function testAPieceOfCodeItWasGivenNoResultForThrows(): void
    {
        $scratchpad = new InMemoryScratchpad([], ['1 + 1' => new ScratchResult('2')]);

        self::assertEquals(
            new ScratchResult(
                null,
                thrown: new Thrown(
                    'LogicException',
                    'InMemoryScratchpad was given no result for this code',
                    'scratch',
                    1,
                ),
            ),
            $scratchpad->run('1 + 2', null),
        );
        self::assertSame([['code' => '1 + 2', 'services' => null]], $scratchpad->ran());
    }

    public function testKeepsPiecesOfCodeTheOneSavedLastFirst(): void
    {
        $now = 1000;
        $scratchpad = new InMemoryScratchpad(
            pieces: ['visits' => 'run(Visit::class)', 7 => '7 * 6'],
            clock: static function () use (&$now): int {
                return $now++;
            },
        );

        self::assertEquals([new ScratchPiece('visits', 0), new ScratchPiece('7', 0)], $scratchpad->saved());
        self::assertSame('7 * 6', $scratchpad->load('7'));
        self::assertNull($scratchpad->load('nothing'));

        $scratchpad->save('users', '$container->get(Users::class)');
        $scratchpad->save('visits', 'run(Visit::class, "ada")');

        self::assertEquals(
            [new ScratchPiece('visits', 1001), new ScratchPiece('users', 1000), new ScratchPiece('7', 0)],
            $scratchpad->saved(),
        );
        self::assertSame('run(Visit::class, "ada")', $scratchpad->load('visits'));
        self::assertSame('$container->get(Users::class)', $scratchpad->load('users'));
    }

    public function testSavesAtTheTimeByDefault(): void
    {
        $scratchpad = new InMemoryScratchpad();
        $before = time();

        $scratchpad->save('now', 'time()');

        [$piece] = $scratchpad->saved();
        self::assertSame('now', $piece->name);
        self::assertGreaterThanOrEqual($before, $piece->saved);
        self::assertLessThanOrEqual(time(), $piece->saved);
    }
}
