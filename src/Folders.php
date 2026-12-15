<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use FilesystemIterator;
use JsonException;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use Safe\Exceptions\FilesystemException;
use SplFileInfo;

use function Safe\file_get_contents;
use function Safe\filemtime;
use function Safe\json_decode;

/**
 * The documents in folders: every `.json` file under each folder given (every level), and each
 * file given itself. A file that can't be read, or isn't JSON (perhaps still being written), is
 * given with no data: the library skips it, and it is read again on the next request.
 *
 * The folders of examples hold the runs the tests kept: their documents are given as examples. A
 * file under a folder of examples is one, even when a folder given with the others holds it too
 * (`var` and `var/examples`), and a file is given once, however many of the folders hold it.
 */
final readonly class Folders implements Documents
{
    /** @var list<string> */
    private array $examples;

    /**
     * @param list<string> $paths folders, or files
     * @param list<string> $examples folders of examples (or files), read as the others are
     */
    public function __construct(private array $paths, array $examples = [])
    {
        $this->examples = array_map(static fn (string $path): string => rtrim($path, '/'), $examples);
    }

    public function documents(): iterable
    {
        $given = [];
        foreach ([...$this->examples, ...$this->paths] as $path) {
            foreach (self::jsonFiles($path) as $file) {
                if (!isset($given[$file])) {
                    $given[$file] = true;
                    yield self::read($file, $this->isExample($file));
                }
            }
        }
    }

    private function isExample(string $file): bool
    {
        foreach ($this->examples as $examples) {
            if ($file === $examples || str_starts_with($file, "$examples/")) {
                return true;
            }
        }

        return false;
    }

    /** @return iterable<string> */
    private static function jsonFiles(string $path): iterable
    {
        if (is_file($path) && str_ends_with($path, '.json')) {
            yield $path;
        }
        if (!is_dir($path)) {
            return;
        }
        $files = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($path, FilesystemIterator::SKIP_DOTS),
        );
        /** @var SplFileInfo $file */
        foreach ($files as $file) {
            if ($file->isFile() && $file->getExtension() === 'json') {
                yield $file->getPathname();
            }
        }
    }

    private static function read(string $file, bool $example): Document
    {
        if (!is_readable($file)) {
            return new Document($file, 0, null, $example);
        }
        try {
            return new Document($file, filemtime($file), json_decode(file_get_contents($file)), $example);
        } catch (FilesystemException | JsonException) {
            return new Document($file, 0, null, $example);
        }
    }
}
