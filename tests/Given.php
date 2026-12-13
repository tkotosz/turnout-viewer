<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use stdClass;
use Turnout\Viewer\Document;
use Turnout\Viewer\Documents;
use UnexpectedValueException;

use function Safe\file_get_contents;
use function Safe\json_decode;
use function Safe\json_encode;
use function Safe\rmdir;
use function Safe\scandir;
use function Safe\unlink;

/** Documents made in a test, and the fixtures the viewer's TypeScript tests use too. */
final readonly class Given implements Documents
{
    /** @param list<Document> $documents */
    public function __construct(private array $documents)
    {
    }

    public function documents(): iterable
    {
        return $this->documents;
    }

    /** A pipeline's document, as the library writes one (decoded as the viewer reads files). */
    public static function pipeline(string $name, string $version): stdClass
    {
        return self::object([
            'format' => 'turnout.pipeline/1',
            'name' => $name,
            'version' => $version,
            'inputType' => 'Word',
            'value' => ['string'],
            'errors' => [],
            'throws' => null,
            'broken' => false,
            'stages' => [],
        ]);
    }

    /** A run's document. */
    public static function trace(string $id, string $name, string $version): stdClass
    {
        return self::object([
            'format' => 'turnout.trace/1',
            'id' => $id,
            'pipeline' => $name,
            'version' => $version,
            'label' => null,
            'at' => '2026-12-08T00:00:00+00:00',
            'ms' => 1,
            'outcome' => 'value',
            'failed' => false,
            'input' => ['type' => 'Word'],
            'result' => ['type' => 'string'],
            'events' => [],
        ]);
    }

    /** A fixture of packages/core/test/: `pipelines.json` (by name) or `runs/<name>.json`. */
    public static function fixture(string $file): stdClass
    {
        $read = json_decode(file_get_contents(dirname(__DIR__) . "/packages/core/test/$file"));
        self::assertObject($read);

        return $read;
    }

    /** Removes a file, or a folder and everything in it. */
    public static function remove(string $path): void
    {
        if (is_dir($path) && !is_link($path)) {
            foreach (array_diff(scandir($path), ['.', '..']) as $entry) {
                self::remove("$path/$entry");
            }
            rmdir($path);
        } elseif (file_exists($path) || is_link($path)) {
            unlink($path);
        }
    }

    /** @param array<string, mixed> $data */
    public static function object(array $data): stdClass
    {
        $object = json_decode(json_encode($data));
        self::assertObject($object);

        return $object;
    }

    /** @phpstan-assert stdClass $value */
    private static function assertObject(mixed $value): void
    {
        if (!$value instanceof stdClass) {
            throw new UnexpectedValueException('not a JSON object');
        }
    }
}
