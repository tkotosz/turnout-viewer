<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use Safe\Exceptions\FilesystemException;

use function Safe\file_get_contents;
use function Safe\file_put_contents;
use function Safe\filemtime;
use function Safe\glob;
use function Safe\mkdir;
use function Safe\preg_match;
use function Safe\unlink;

/**
 * The plans not generated yet: each a JSON file in a folder (a project's `var/planner/`), saved as
 * the board changes, so an unfinished plan can be left and picked up again. The format is the
 * planner's own: nothing else reads it.
 */
final readonly class Drafts
{
    /** A draft's name: lower-case letters, digits and `-`, starting with a letter or a digit. */
    public const string NAME = '/^[a-z0-9][a-z0-9-]{0,63}$/D';

    public function __construct(private string $folder)
    {
    }

    /** @return list<array{name: string, saved: int}> the drafts, the one saved last first */
    public function saved(): array
    {
        $drafts = [];
        foreach (glob("$this->folder/*.json") ?: [] as $file) {
            $name = basename($file, '.json');
            if (preg_match(self::NAME, $name) === 1) {
                $drafts[] = ['name' => $name, 'saved' => filemtime($file)];
            }
        }
        usort($drafts, static fn (array $a, array $b): int => [$b['saved'], $a['name']] <=> [$a['saved'], $b['name']]);

        return $drafts;
    }

    /** A draft as it was saved (JSON), or null for none of that name. */
    public function load(string $name): ?string
    {
        $file = $this->file($name);
        if ($file === null || !is_file($file)) {
            return null;
        }
        try {
            return file_get_contents($file);
        } catch (FilesystemException) {
            return null;
        }
    }

    /** @throws FilesystemException when the folder or the file cannot be written */
    public function save(string $name, string $json): void
    {
        $file = $this->file($name) ?? throw new FilesystemException("not a draft's name: \"$name\"");
        if (file_exists($this->folder) && !is_dir($this->folder)) {
            throw new FilesystemException("$this->folder is not a folder: the drafts cannot be kept");
        }
        if (!is_dir($this->folder)) {
            mkdir($this->folder, recursive: true);
        }
        file_put_contents($file, $json);
    }

    /** @throws FilesystemException when the file is there and cannot be removed */
    public function remove(string $name): void
    {
        $file = $this->file($name);
        if ($file !== null && is_file($file)) {
            unlink($file);
        }
    }

    private function file(string $name): ?string
    {
        return preg_match(self::NAME, $name) === 1 ? "$this->folder/$name.json" : null;
    }
}
