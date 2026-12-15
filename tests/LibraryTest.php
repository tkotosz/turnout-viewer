<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Document;
use Turnout\Viewer\Library;

final class LibraryTest extends TestCase
{
    public function testTellsPipelinesAndTracesApartByTheirFormatWhereverTheyAre(): void
    {
        $library = Library::of([
            new Document('/a/one.json', 0, Given::pipeline('Words', 'v1')),
            new Document('/b/deep/two.json', 0, Given::trace('20261208-000001-000000-aaaa', 'Words', 'v1')),
        ]);

        self::assertSame(['Words'], $library->names());
        self::assertSame(['20261208-000001-000000-aaaa'], array_column($library->runs('Words'), 'id'));
        self::assertSame([], $library->skipped);
    }

    public function testShowsTheNewestVersionOfAPipelineAndListsEveryRunNewestFirst(): void
    {
        $library = Library::of([
            new Document('/p/old.json', 1000, Given::pipeline('Words', 'v1')),
            new Document('/p/new.json', 2000, Given::pipeline('Words', 'v2')),
            new Document('/t/1.json', 0, Given::trace('20261208-000001-000000-aaaa', 'Words', 'v1')),
            new Document('/t/2.json', 0, Given::trace('20261208-000002-000000-bbbb', 'Words', 'v2')),
            new Document('/t/3.json', 0, Given::trace('20261208-000003-000000-cccc', 'Other', 'v9')),
        ]);

        self::assertSame('v2', $library->pipeline('Words')?->version);
        self::assertSame(
            [['20261208-000002-000000-bbbb', 'v2'], ['20261208-000001-000000-aaaa', 'v1']],
            array_map(static fn (array $run): array => [$run['id'], $run['version']], $library->runs('Words')),
        );
        self::assertSame([], $library->trace('Words', '20261208-000001-000000-aaaa')?->events);
        self::assertNull($library->trace('Other', '20261208-000001-000000-aaaa'));
        self::assertNull($library->trace('Words', '20261208-000009-000000-none'));
    }

    public function testGivesEveryRunOfEveryPipelineNewestFirst(): void
    {
        $library = Library::of([
            new Document('/p/words.json', 0, Given::pipeline('Words', 'v1')),
            new Document('/t/1.json', 0, Given::trace('20261208-000001-000000-aaaa', 'Words', 'v1')),
            new Document('/t/3.json', 0, Given::trace('20261208-000003-000000-cccc', 'Other', 'v9')),
            new Document('/t/2.json', 0, Given::trace('20261208-000002-000000-bbbb', 'Words', 'v1')),
        ]);

        self::assertSame(
            ['20261208-000003-000000-cccc', '20261208-000002-000000-bbbb', '20261208-000001-000000-aaaa'],
            array_map(static fn (object $trace): mixed => $trace->id ?? null, $library->traces()),
        );
        self::assertSame([], Library::of([])->traces());
    }

    public function testOfTwoVersionsChangedInTheSameSecondShowsTheFileNamedLast(): void
    {
        $library = Library::of([
            new Document('/p/b.json', 1000, Given::pipeline('Words', 'v2')),
            new Document('/p/a.json', 1000, Given::pipeline('Words', 'v1')),
        ]);

        self::assertSame('v2', $library->pipeline('Words')?->version);
    }

    public function testAVersionFoundTwiceIsKeptOnceTheNewestFile(): void
    {
        $older = Given::pipeline('Words', 'v1');
        $older->title = 'older';
        $library = Library::of([
            new Document('/p/older.json', 1000, $older),
            new Document('/p/newer.json', 2000, Given::pipeline('Words', 'v1')),
            new Document('/p/other.json', 500, Given::pipeline('Words', 'v0')),
        ]);

        self::assertFalse(isset($library->pipeline('Words', 'v1')->title));
        self::assertSame('v0', $library->pipeline('Words', 'v0')?->version);
    }

    public function testGivesAVersionAskedForAndSaysWhichRunsHaveTheVersionTheyRanOnAmongTheFiles(): void
    {
        $unversioned = Given::trace('20261208-000003-000000-dddd', 'Words', 'v9');
        unset($unversioned->version);
        $library = Library::of([
            new Document('/p/old.json', 1000, Given::pipeline('Words', 'v1')),
            new Document('/p/new.json', 2000, Given::pipeline('Words', 'v2')),
            new Document('/t/1.json', 0, Given::trace('20261208-000001-000000-aaaa', 'Words', 'v1')),
            new Document('/t/2.json', 0, Given::trace('20261208-000002-000000-bbbb', 'Words', 'v2')),
            new Document('/t/0.json', 0, Given::trace('20261208-000000-000000-0000', 'Words', 'v0')),
            new Document('/t/3.json', 0, $unversioned),
        ]);

        self::assertSame('v1', $library->pipeline('Words', 'v1')?->version);
        self::assertNull($library->pipeline('Words', 'v0'));
        self::assertNull($library->pipeline('Nothing'));
        self::assertSame(
            [[null, true], ['v2', true], ['v1', true], ['v0', false]],
            array_map(
                static fn (array $run): array => [$run['version'] ?? null, $run['versionKept']],
                $library->runs('Words'),
            ),
        );
    }

    public function testListsARunByItsSummaryWithoutItsEventsOrInput(): void
    {
        $library = Library::of([
            new Document('/t/1.json', 0, Given::trace('20261208-000001-000000-aaaa', 'Words', 'v1')),
        ]);

        self::assertEquals(
            [[
                'id' => '20261208-000001-000000-aaaa',
                'label' => null,
                'at' => '2026-12-08T00:00:00+00:00',
                'ms' => 1,
                'outcome' => 'value',
                'failed' => false,
                'result' => Given::object(['type' => 'string']),
                'version' => 'v1',
                'versionKept' => false,
                'example' => false,
            ]],
            $library->runs('Words'),
        );
    }

    public function testSaysWhichRunsAreExamples(): void
    {
        $library = Library::of([
            new Document('/t/1.json', 0, Given::trace('20261208-000001-000000-aaaa', 'Words', 'v1')),
            new Document('/e/2.json', 0, Given::trace('20261208-000002-000000-bbbb', 'Words', 'v1'), example: true),
            new Document('/e/3.json', 0, Given::trace('20261208-000003-000000-cccc', 'Words', 'v1'), example: true),
        ]);

        self::assertSame(
            [
                ['20261208-000003-000000-cccc', true],
                ['20261208-000002-000000-bbbb', true],
                ['20261208-000001-000000-aaaa', false],
            ],
            array_map(static fn (array $run): array => [$run['id'], $run['example']], $library->runs('Words')),
        );
        self::assertSame('20261208-000002-000000-bbbb', $library->trace('Words', '20261208-000002-000000-bbbb')?->id);
    }

    public function testNamesThePipelinesInAlphabeticalOrderWhateverTheirCase(): void
    {
        $library = Library::of([
            new Document('/p/1.json', 0, Given::pipeline('users', 'v1')),
            new Document('/p/2.json', 0, Given::pipeline('Orders', 'v1')),
            new Document('/p/3.json', 0, Given::pipeline('Accounts', 'v1')),
            new Document('/p/4.json', 0, Given::pipeline('2025', 'v1')),
            new Document('/p/5.json', 0, Given::pipeline('b', 'v1')),
            new Document('/p/6.json', 0, Given::pipeline('B', 'v1')),
            new Document('/p/7.json', 0, Given::pipeline('a', 'v1')),
        ]);

        self::assertSame(['2025', 'a', 'Accounts', 'B', 'b', 'Orders', 'users'], $library->names());
    }

    public function testSkipsWhatItCannotReadAndSaysWhy(): void
    {
        $newer = Given::pipeline('Words', 'v1');
        $newer->format = 'turnout.pipeline/2';
        $other = Given::object(['format' => 'acme.report/1']);
        $nameless = Given::pipeline('Words', 'v1');
        unset($nameless->name);
        $eventless = Given::trace('20261208-000001-000000-aaaa', 'Words', 'v1');
        unset($eventless->events);
        $ofNoPipeline = Given::trace('20261208-000001-000000-aaaa', 'Words', 'v1');
        unset($ofNoPipeline->pipeline);
        $idless = Given::trace('20261208-000001-000000-aaaa', 'Words', 'v1');
        unset($idless->id);
        $stageless = Given::pipeline('Words', 'v1');
        unset($stageless->stages);
        $library = Library::of([
            new Document('/x/settings.json', 0, Given::object(['hello' => 1])),
            new Document('/x/newer.json', 0, $newer),
            new Document('/x/other.json', 0, $other),
            new Document('/x/broken.json', 0, null),
            new Document('/x/list.json', 0, [1, 2]),
            new Document('/x/nameless.json', 0, $nameless),
            new Document('/x/eventless.json', 0, $eventless),
            new Document('/x/of-no-pipeline.json', 0, $ofNoPipeline),
            new Document('/x/idless.json', 0, $idless),
            new Document('/x/stageless.json', 0, $stageless),
        ]);

        self::assertSame([], $library->names());
        self::assertSame([], $library->runs('Words'));
        self::assertSame(
            [
                ['file' => '/x/settings.json', 'reason' => 'not a Turnout document (no format)'],
                [
                    'file' => '/x/newer.json',
                    'reason' => 'format turnout.pipeline/2: this viewer reads turnout.pipeline/1 and turnout.trace/1',
                ],
                ['file' => '/x/other.json', 'reason' => 'format acme.report/1: not a Turnout document'],
                ['file' => '/x/broken.json', 'reason' => 'not a Turnout document (no format)'],
                ['file' => '/x/list.json', 'reason' => 'not a Turnout document (no format)'],
                [
                    'file' => '/x/nameless.json',
                    'reason' => 'not a valid turnout.pipeline/1 document: a pipeline has a name and stages',
                ],
                [
                    'file' => '/x/eventless.json',
                    'reason' => 'not a valid turnout.trace/1 document: a run has an id, its pipeline and its events',
                ],
                [
                    'file' => '/x/of-no-pipeline.json',
                    'reason' => 'not a valid turnout.trace/1 document: a run has an id, its pipeline and its events',
                ],
                [
                    'file' => '/x/idless.json',
                    'reason' => 'not a valid turnout.trace/1 document: a run has an id, its pipeline and its events',
                ],
                [
                    'file' => '/x/stageless.json',
                    'reason' => 'not a valid turnout.pipeline/1 document: a pipeline has a name and stages',
                ],
            ],
            $library->skipped,
        );
    }
}
