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
 */
final readonly class Folders implements Documents
{
    /** @param list<string> $paths folders, or files */
    public function __construct(private array $paths)
    {
    }

    public function documents(): iterable
    {
        foreach ($this->paths as $path) {
            foreach (self::jsonFiles($path) as $file) {
                yield self::read($file);
            }
        }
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

    private static function read(string $file): Document
    {
        if (!is_readable($file)) {
            return new Document($file, 0, null);
        }
        try {
            return new Document($file, filemtime($file), json_decode(file_get_contents($file)));
        } catch (FilesystemException | JsonException) {
            return new Document($file, 0, null);
        }
    }
}
