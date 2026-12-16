<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Planner\Planner;

final class PlannerTest extends TestCase
{
    public function testIsStartedOnTheCurrentFolderOrTheOneGivenOnAPort(): void
    {
        self::assertSame(['port' => 8071, 'root' => '/work/shop'], Planner::options([], '/work/shop'));
        self::assertSame(
            ['port' => 9000, 'root' => '/work/shop/app'],
            Planner::options(['--port', '9000', 'app'], '/work/shop'),
        );
        self::assertSame(['port' => 8071, 'root' => '/elsewhere'], Planner::options(['/elsewhere'], '/work/shop'));
        self::assertSame(1, Planner::options(['--port', '1'], '/work')['port'] ?? null);
        self::assertSame(65535, Planner::options(['--port', '65535'], '/work')['port'] ?? null);
    }

    public function testSaysWhatIsWrongWithItsArguments(): void
    {
        self::assertSame('--port takes a number: "x"', Planner::options(['--port', 'x'], '/work'));
        self::assertSame('--port takes a number: ""', Planner::options(['--port'], '/work'));
        self::assertSame('--port takes a number: "70000"', Planner::options(['--port', '70000'], '/work'));
        self::assertSame('--port takes a number: "0"', Planner::options(['--port', '0'], '/work'));
        self::assertSame('no option --root', Planner::options(['--root', 'x'], '/work'));
        self::assertSame('one project folder only', Planner::options(['a', 'b'], '/work'));
    }
}
