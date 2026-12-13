<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use PHPUnit\Framework\TestCase;
use stdClass;
use Turnout\Viewer\Library;
use Turnout\Viewer\SchemaCheck;

use function Safe\scandir;

final class SchemaCheckTest extends TestCase
{
    public function testAcceptsThePipelinesAndRunsTheTestsUseWrittenByTheLibrary(): void
    {
        $check = new SchemaCheck();
        $pipelines = Given::fixture('pipelines.json');
        foreach (get_object_vars($pipelines) as $name => $pipeline) {
            self::assertInstanceOf(stdClass::class, $pipeline);
            self::assertNull($check->problem(Library::PIPELINE, $pipeline), $name);
        }
        $runs = array_diff(scandir(dirname(__DIR__) . '/packages/core/test/runs'), ['.', '..']);
        self::assertNotEmpty($runs);
        foreach ($runs as $file) {
            self::assertNull($check->problem(Library::TRACE, Given::fixture("runs/$file")), $file);
        }
    }

    public function testSaysWhatIsWrongWithADocumentItsSchemaDoesNotAccept(): void
    {
        $check = new SchemaCheck();
        $pipeline = Given::pipeline('Words', 'v1');
        $run = Given::fixture('runs/created.json');
        $run->outcome = 'maybe';

        self::assertSame(
            '/version The string should match pattern: ^[0-9a-f]{12}$',
            $check->problem(Library::PIPELINE, $pipeline),
        );
        self::assertSame('/outcome The data should match one item from enum', $check->problem(Library::TRACE, $run));
    }

    public function testTellsThreeThingsWrongWhenThereAreThree(): void
    {
        $run = Given::fixture('runs/created.json');
        $run->outcome = 'maybe';
        $run->ms = 'fast';
        $run->at = 7;

        self::assertSame(
            '/at The data (integer) must match the type: string; '
            . '/ms The data (string) must match the type: number; '
            . '/outcome The data should match one item from enum',
            new SchemaCheck()->problem(Library::TRACE, $run),
        );
    }

    public function testTellsTheFirstThreeThingsWrongAndThatThereAreMore(): void
    {
        $run = Given::fixture('runs/created.json');
        $run->outcome = 'maybe';
        $run->failed = 'no';
        $run->ms = 'fast';
        $run->at = 7;

        self::assertSame(
            '/at The data (integer) must match the type: string; '
            . '/ms The data (string) must match the type: number; '
            . '/outcome The data should match one item from enum (and more)',
            new SchemaCheck()->problem(Library::TRACE, $run),
        );
    }
}
