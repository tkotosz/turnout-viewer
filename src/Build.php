<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use Safe\Exceptions\FilesystemException;
use ValueError;

use function Safe\file_get_contents;
use function Safe\realpath;

/**
 * An app's build (`dist/` for the viewer, `dist/planner/` for the planner), served: a file of it,
 * and the app's page for every other address (its addresses are deep: /Users/choose/…).
 */
final readonly class Build
{
    private const array TYPES = [
        'html' => 'text/html',
        'js' => 'text/javascript',
        'css' => 'text/css',
        'svg' => 'image/svg+xml',
        'json' => 'application/json',
    ];

    /**
     * @param string $folder where the build is
     * @param string $app the app, as the answer names it when it is not built (`The viewer`)
     */
    public function __construct(private string $folder, private string $app)
    {
    }

    /** The build's file at a path, or the app's page (`index.html`). */
    public function file(string $path): Answer
    {
        try {
            $folder = realpath($this->folder);
            $wanted = realpath($folder . $path);
            // anything not a file of the build is the app
            $file = str_starts_with($wanted, "$folder/") && is_file($wanted) ? $wanted : "$folder/index.html";
        } catch (FilesystemException | ValueError) {
            // not there, or not a path (a null byte in it)
            $file = "$this->folder/index.html";
        }
        if (!is_file($file)) {
            return new Answer(503, 'text/plain', "$this->app is not built: npm run build\n");
        }
        try {
            $body = file_get_contents($file);
        } catch (FilesystemException $exception) {
            return new Answer(500, 'text/plain', $exception->getMessage() . "\n");
        }

        return new Answer(200, self::TYPES[pathinfo($file, PATHINFO_EXTENSION)] ?? 'application/octet-stream', $body);
    }
}
