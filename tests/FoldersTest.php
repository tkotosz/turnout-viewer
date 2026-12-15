<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use PHPUnit\Framework\TestCase;
use stdClass;
use Turnout\Viewer\Document;
use Turnout\Viewer\Folders;

use function Safe\chmod;
use function Safe\file_put_contents;
use function Safe\mkdir;
use function Safe\tempnam;
use function Safe\touch;
use function Safe\unlink;

final class FoldersTest extends TestCase
{
    private string $folder;

    protected function setUp(): void
    {
        $this->folder = tempnam(sys_get_temp_dir(), 'turnout-viewer-');
        unlink($this->folder);
        mkdir("$this->folder/deep/deeper", recursive: true);
    }

    protected function tearDown(): void
    {
        Given::remove($this->folder);
    }

    public function testReadsEveryJsonFileUnderAFolderAtEveryLevel(): void
    {
        file_put_contents("$this->folder/one.json", '{"format":"turnout.pipeline/1"}');
        file_put_contents("$this->folder/deep/deeper/two.json", '{"format":"turnout.trace/1"}');
        file_put_contents("$this->folder/deep/notes.txt", 'not a document');
        touch("$this->folder/one.json", 1_700_000_000);

        $read = self::byFile(new Folders([$this->folder])->documents());

        self::assertSame(["$this->folder/deep/deeper/two.json", "$this->folder/one.json"], array_keys($read));
        self::assertSame(1_700_000_000, $read["$this->folder/one.json"]->modified);
        self::assertInstanceOf(stdClass::class, $read["$this->folder/one.json"]->data);
        self::assertSame('turnout.pipeline/1', $read["$this->folder/one.json"]->data->format);
    }

    public function testReadsAFileGivenAndNothingFromAPathThatIsNotThere(): void
    {
        file_put_contents("$this->folder/one.json", '{"format":"turnout.pipeline/1"}');
        file_put_contents("$this->folder/notes.txt", '{}');

        $read = self::byFile(new Folders([
            "$this->folder/one.json",
            "$this->folder/notes.txt",
            "$this->folder/nowhere",
        ])->documents());

        self::assertSame(["$this->folder/one.json"], array_keys($read));
    }

    public function testGivesAFileThatIsNotJsonYetWithNoData(): void
    {
        file_put_contents("$this->folder/half.json", '{"format":"turnout.tr');

        $read = self::byFile(new Folders([$this->folder])->documents());

        self::assertEquals(["$this->folder/half.json" => new Document("$this->folder/half.json", 0, null)], $read);
    }

    public function testGivesAFileItMayNotReadWithNoData(): void
    {
        file_put_contents("$this->folder/locked.json", '{"format":"turnout.pipeline/1"}');
        chmod("$this->folder/locked.json", 0);
        if (is_readable("$this->folder/locked.json")) {
            self::markTestSkipped('run as a user who reads every file');
        }

        $read = self::byFile(new Folders([$this->folder])->documents());

        self::assertEquals(["$this->folder/locked.json" => new Document("$this->folder/locked.json", 0, null)], $read);
    }

    public function testKeepsEmptyObjectsAsObjects(): void
    {
        file_put_contents("$this->folder/one.json", '{"types":{},"stages":[]}');

        $data = self::byFile(new Folders([$this->folder])->documents())["$this->folder/one.json"]->data;

        self::assertInstanceOf(stdClass::class, $data);
        self::assertEquals(new stdClass(), $data->types);
        self::assertSame([], $data->stages);
    }

    public function testGivesTheDocumentsUnderAFolderOfExamplesAsExamples(): void
    {
        mkdir("$this->folder/examples/visit", recursive: true);
        file_put_contents("$this->folder/traces.json", '{"format":"turnout.trace/1"}');
        file_put_contents("$this->folder/examples/visit/one.json", '{"format":"turnout.trace/1"}');
        file_put_contents("$this->folder/examples-not.json", '{"format":"turnout.trace/1"}');

        $read = self::byFile(new Folders([$this->folder], ["$this->folder/examples/"])->documents());

        self::assertSame(
            [
                "$this->folder/examples-not.json" => false,
                "$this->folder/examples/visit/one.json" => true,
                "$this->folder/traces.json" => false,
            ],
            array_map(static fn (Document $document): bool => $document->example, $read),
        );
        $file = self::byFile(new Folders([$this->folder], ["$this->folder/traces.json"])->documents());
        self::assertTrue($file["$this->folder/traces.json"]->example);
        self::assertFalse($file["$this->folder/examples-not.json"]->example);
    }

    public function testGivesAFileHeldByTwoFoldersGivenOnce(): void
    {
        file_put_contents("$this->folder/deep/one.json", '{"format":"turnout.trace/1"}');

        $folders = new Folders([$this->folder, "$this->folder/deep", "$this->folder/deep/one.json"]);
        $files = [];
        foreach ($folders->documents() as $document) {
            $files[] = $document->file;
        }

        self::assertSame(["$this->folder/deep/one.json"], $files);
    }

    public function testGivesAnExampleItCannotReadAsAnExampleWithNoData(): void
    {
        file_put_contents("$this->folder/deep/half.json", '{"format":"turnout.tr');

        $read = self::byFile(new Folders([], ["$this->folder/deep"])->documents());

        self::assertEquals(
            ["$this->folder/deep/half.json" => new Document("$this->folder/deep/half.json", 0, null, true)],
            $read,
        );
    }

    /**
     * @param iterable<Document> $documents
     * @return array<string, Document> by file, sorted
     */
    private static function byFile(iterable $documents): array
    {
        $byFile = [];
        foreach ($documents as $document) {
            $byFile[$document->file] = $document;
        }
        ksort($byFile);

        return $byFile;
    }
}
