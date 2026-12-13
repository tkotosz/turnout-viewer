<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/**
 * The address that opens a file at a line in an editor: `{file}` (relative to the project, as the
 * documents give it) and `{line}` left for the viewer to fill. Known editors by name; any other
 * given as its address, with `{path}` (the file's whole path) or `{file}`, and `{line}`.
 */
final class EditorLink
{
    /** by name: `{path}` is the file's whole path */
    private const array EDITORS = [
        'vscode' => 'vscode://file{path}:{line}',
        'zed' => 'zed://file{path}:{line}',
        'phpstorm' => 'phpstorm://open?file={path}&line={line}',
    ];

    private function __construct()
    {
    }

    /**
     * The address for the editor named (or given as an address) and the project's folder; null for
     * no editor (the viewer shows paths, no links), for an address without `{line}` and a file, and
     * for one needing the project's folder (`{path}`, a known editor) when none is given.
     */
    public static function template(string $editor, string $root): ?string
    {
        $address = self::EDITORS[$editor] ?? $editor;
        if (
            !str_contains($address, '{line}')
            || (!str_contains($address, '{path}') && !str_contains($address, '{file}'))
            || (str_contains($address, '{path}') && $root === '')
        ) {
            return null;
        }

        return str_replace('{path}', rtrim($root, '/') . '/{file}', $address);
    }
}
