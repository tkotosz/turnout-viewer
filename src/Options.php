<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/**
 * What `turnout-viewer` was started with:
 * `[--port 8070] [--editor vscode|zed|phpstorm|<address>] [--root <project>] [--examples <folder>]…
 * <folder or file> …`.
 */
final readonly class Options
{
    public const string USAGE = <<<'TEXT'
        Usage: turnout-viewer [--port 8070] [--editor vscode|zed|phpstorm|<address>] [--root <project>]
                              [--examples <folder>]… <folder or file> …

        Serves the viewer on http://127.0.0.1:<port>, on every .json document under the folders (and
        the files) given, read again on every request. The runs under a folder given with --examples
        (any number of times) are examples: runs the tests kept, listed apart from the runs that
        happened. With an editor (--editor, or TURNOUT_EDITOR) and the project's folder (--root), a
        step's file is a link opening it there; an address gives {path} (needing --root) or {file},
        and {line}.
        TEXT;

    /**
     * @param list<string> $paths the folders and files to read, whole paths
     * @param ?string $editorLink the address opening a file in the editor, or null for none
     * @param list<string> $examples the folders of examples (runs the tests kept) to read, whole paths
     */
    private function __construct(
        public int $port,
        public array $paths,
        public ?string $editorLink,
        public array $examples,
    ) {
    }

    /**
     * @param list<string> $arguments the command's arguments
     * @param string $editor the editor when none is given (TURNOUT_EDITOR)
     * @param string $folder the folder relative paths are in
     * @return self|string the options, or what is wrong with the arguments
     */
    public static function parse(array $arguments, string $editor, string $folder): self|string
    {
        $port = 8070;
        $root = '';
        $paths = [];
        $examples = [];
        for ($index = 0; $index < count($arguments); $index++) {
            $argument = $arguments[$index];
            if (in_array($argument, ['--port', '--editor', '--root', '--examples'], true)) {
                $value = $arguments[++$index] ?? null;
                if ($value === null) {
                    return "$argument takes a value";
                }
                if ($argument === '--port') {
                    $port = (int) $value;
                    if (!ctype_digit($value) || $port < 1 || $port > 65535) {
                        return "--port takes a number: \"$value\"";
                    }
                } elseif ($argument === '--editor') {
                    $editor = $value;
                } elseif ($argument === '--examples') {
                    $examples[] = self::whole($value, $folder);
                } else {
                    $root = self::whole($value, $folder);
                }
            } elseif (str_starts_with($argument, '--')) {
                return "no option $argument";
            } else {
                $paths[] = self::whole($argument, $folder);
            }
        }
        $link = EditorLink::template($editor, $root);
        if ($editor !== '' && $link === null) {
            return '--editor is vscode, zed, phpstorm, or an address with {file} and {line}; '
                . 'one with {path}, or a known editor, needs --root <project>';
        }

        return new self($port, $paths, $link, $examples);
    }

    /** The path made whole from the folder it is relative to, `.` and `..` resolved (as written: no links followed). */
    private static function whole(string $path, string $folder): string
    {
        $parts = [];
        foreach (explode('/', str_starts_with($path, '/') ? $path : "$folder/$path") as $part) {
            if ($part === '..') {
                array_pop($parts);
            } elseif ($part !== '' && $part !== '.') {
                $parts[] = $part;
            }
        }

        return '/' . implode('/', $parts);
    }
}
