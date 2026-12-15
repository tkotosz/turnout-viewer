<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use Safe\Exceptions\FilesystemException;
use Safe\Exceptions\UrlException;
use stdClass;
use Throwable;
use ValueError;

use function Safe\file_get_contents;
use function Safe\file_put_contents;
use function Safe\parse_url;
use function Safe\realpath;

/**
 * The viewer, served by PHP's built-in server on the documents given: its build (`dist/`) for
 * every address that is not a file of it (the viewer's addresses are deep: /Users/choose/…), and
 * what the viewer asks:
 *
 * - GET /api/pipelines: the pipelines' names;
 * - GET /api/pipeline?name=…: one, its newest version, or …&version=…: the one asked for;
 * - GET /api/runs?name=…: its runs, newest first, each saying whether it is an example;
 * - GET /api/run?name=…&id=…: one, with its events;
 * - GET /api/editor: the address opening a step's file in the editor, or null.
 *
 * The documents are read again on every request. The one given (a pipeline, a run) is checked
 * against its format's JSON Schema; the lists only look at the shape the viewer needs.
 */
final readonly class Server
{
    private const array TYPES = [
        'html' => 'text/html',
        'js' => 'text/javascript',
        'css' => 'text/css',
        'svg' => 'image/svg+xml',
        'json' => 'application/json',
    ];

    private string $dist;

    /**
     * @param ?string $editorLink the address opening a file in the editor (EditorLink::template()),
     *     or null for none
     * @param ?string $dist the viewer's build, this package's by default
     * @param string $terminal where the server tells what it skipped and refused: the terminal it
     *     was started in
     */
    public function __construct(
        private Documents $documents,
        private ?string $editorLink = null,
        ?string $dist = null,
        private string $terminal = 'php://stderr',
    ) {
        $this->dist = $dist ?? dirname(__DIR__) . '/dist';
    }

    /** @param array<array-key, mixed> $query the request's query parameters */
    public function answer(string $path, array $query): Answer
    {
        if (!str_starts_with($path, '/api/')) {
            return $this->file($path);
        }
        if ($path === '/api/editor') {
            return Answer::json(200, ['link' => $this->editorLink]);
        }
        $name = is_string($query['name'] ?? null) ? $query['name'] : '';
        try {
            $library = Library::of($this->documents->documents());
        } catch (Throwable $exception) {
            return Answer::json(500, ['error' => $exception->getMessage()]);
        }
        if ($path === '/api/pipelines') {
            foreach ($library->skipped as $skipped) {
                $this->tell("skipped {$skipped['file']}: {$skipped['reason']}");
            }

            return Answer::json(200, $library->names());
        }
        if ($path === '/api/pipeline') {
            $version = is_string($query['version'] ?? null) ? $query['version'] : null;
            $pipeline = $library->pipeline($name, $version);

            return $pipeline !== null
                ? $this->checked(Library::PIPELINE, $pipeline)
                : Answer::json(404, [
                    'error' => $version === null ? "no pipeline $name" : "no version $version of $name",
                ]);
        }
        if ($path === '/api/runs') {
            return Answer::json(200, $library->runs($name));
        }
        if ($path === '/api/run') {
            $trace = $library->trace($name, is_string($query['id'] ?? null) ? $query['id'] : '');

            return $trace !== null
                ? $this->checked(Library::TRACE, $trace)
                : Answer::json(404, ['error' => 'no such run']);
        }

        return Answer::json(404, ['error' => "no $path"]);
    }

    /** Answers the request PHP's built-in server is handling: for its router script. */
    public function serve(): void
    {
        $uri = is_string($_SERVER['REQUEST_URI'] ?? null) ? $_SERVER['REQUEST_URI'] : '/';
        try {
            $path = parse_url($uri, PHP_URL_PATH);
        } catch (UrlException) {
            $path = '/';
        }
        $answer = $this->answer(rawurldecode(is_string($path) ? $path : '/'), $_GET);
        http_response_code($answer->status);
        header("Content-Type: $answer->contentType");
        echo $answer->body;
    }

    /**
     * The document given, when its format's JSON Schema accepts it; what is wrong with it otherwise
     * (422, and on the terminal).
     *
     * @param Library::PIPELINE|Library::TRACE $format
     */
    private function checked(string $format, stdClass $document): Answer
    {
        $problem = new SchemaCheck()->problem($format, $document);
        if ($problem === null) {
            return Answer::json(200, $document);
        }
        $error = "not a valid $format document: $problem";
        $this->tell($error);

        return Answer::json(422, ['error' => $error]);
    }

    private function file(string $path): Answer
    {
        try {
            $dist = realpath($this->dist);
            $wanted = realpath($dist . $path);
            // anything not a file of the build is the viewer
            $file = str_starts_with($wanted, "$dist/") && is_file($wanted) ? $wanted : "$dist/index.html";
        } catch (FilesystemException | ValueError) {
            // not there, or not a path (a null byte in it)
            $file = "$this->dist/index.html";
        }
        if (!is_file($file)) {
            return new Answer(503, 'text/plain', "The viewer is not built: npm run build\n");
        }
        try {
            $body = file_get_contents($file);
        } catch (FilesystemException $exception) {
            return new Answer(500, 'text/plain', $exception->getMessage() . "\n");
        }

        return new Answer(200, self::TYPES[pathinfo($file, PATHINFO_EXTENSION)] ?? 'application/octet-stream', $body);
    }

    /** A line on the terminal the server was started in. */
    private function tell(string $line): void
    {
        try {
            file_put_contents($this->terminal, "$line\n", FILE_APPEND);
        } catch (FilesystemException) {
            // no terminal to tell
        }
    }
}
