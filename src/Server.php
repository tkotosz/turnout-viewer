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
 * Given `Tries` (trying a scenario from the viewer), also:
 *
 * - GET /api/try/steps: the step definitions a try picks from;
 * - GET /api/try/scenario?title=…: the steps of the scenario of a title (an example run's label);
 * - POST /api/try, the try's steps as Gherkin in the body: whether it passed, Behat's output, the
 *   runs it kept (oldest first) and the pipelines they ran on.
 *
 * Without them, these answer 404: the viewer shows no Try button.
 *
 * The documents are read again on every request. The one given (a pipeline, a run, a try's) is
 * checked against its format's JSON Schema; the lists only look at the shape the viewer needs.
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
     * @param ?Tries $tries trying a scenario from the viewer; null: no tries, the viewer only reads
     */
    public function __construct(
        private Documents $documents,
        private ?string $editorLink = null,
        ?string $dist = null,
        private string $terminal = 'php://stderr',
        private ?Tries $tries = null,
    ) {
        $this->dist = $dist ?? dirname(__DIR__) . '/dist';
    }

    /**
     * @param array<array-key, mixed> $query the request's query parameters
     * @param string $method the request's method
     * @param string $body the request's body (a try's steps)
     */
    public function answer(string $path, array $query, string $method = 'GET', string $body = ''): Answer
    {
        if (!str_starts_with($path, '/api/')) {
            return $this->file($path);
        }
        if ($path === '/api/editor') {
            return Answer::json(200, ['link' => $this->editorLink]);
        }
        if (in_array($path, ['/api/try/steps', '/api/try/scenario', '/api/try'], true)) {
            return $this->try($path, $query, $method, $body);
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
        $method = is_string($_SERVER['REQUEST_METHOD'] ?? null) ? $_SERVER['REQUEST_METHOD'] : 'GET';
        try {
            $body = $method === 'POST' ? file_get_contents('php://input') : '';
        } catch (FilesystemException) {
            $body = '';
        }
        $answer = $this->answer(rawurldecode(is_string($path) ? $path : '/'), $_GET, $method, $body);
        http_response_code($answer->status);
        header("Content-Type: $answer->contentType");
        echo $answer->body;
    }

    /** @param array<array-key, mixed> $query */
    private function try(string $path, array $query, string $method, string $body): Answer
    {
        if ($this->tries === null) {
            return Answer::json(404, ['error' => 'no tries: this viewer was started without them']);
        }
        try {
            if ($path === '/api/try/steps') {
                return Answer::json(200, array_map(self::definition(...), $this->tries->steps()));
            }
            if ($path === '/api/try/scenario') {
                $title = is_string($query['title'] ?? null) ? $query['title'] : '';
                $steps = $this->tries->scenario($title);

                return $steps === null
                    ? Answer::json(404, ['error' => "no scenario titled \"$title\""])
                    : Answer::json(200, array_map(self::scenarioStep(...), $steps));
            }
            if ($method !== 'POST') {
                return Answer::json(405, ['error' => 'a try is run with POST, its steps the body']);
            }

            return $this->tried($this->tries->run($body));
        } catch (Throwable $exception) {
            return Answer::json(500, ['error' => $exception->getMessage()]);
        }
    }

    /**
     * How a try went, and the runs it kept (oldest first: in the order they ran), each with the
     * pipeline it ran on, when the try gave it; a document its schema does not accept is left out,
     * and the terminal says why.
     */
    private function tried(TryResult $result): Answer
    {
        $library = Library::of($result->documents);
        foreach ($library->skipped as $skipped) {
            $this->tell("skipped {$skipped['file']}: {$skipped['reason']}");
        }
        $runs = [];
        $pipelines = [];
        foreach (array_reverse($library->traces()) as $trace) {
            if (!$this->accepted(Library::TRACE, $trace)) {
                continue;
            }
            $runs[] = $trace;
            $name = is_string($trace->pipeline ?? null) ? $trace->pipeline : '';
            $pipeline = $library->pipeline($name, is_string($trace->version ?? null) ? $trace->version : null);
            if (
                $pipeline !== null
                && !in_array($pipeline, $pipelines, true)
                && $this->accepted(Library::PIPELINE, $pipeline)
            ) {
                $pipelines[] = $pipeline;
            }
        }

        return Answer::json(200, [
            'passed' => $result->passed,
            'output' => $result->output,
            'runs' => $runs,
            'pipelines' => $pipelines,
        ]);
    }

    /**
     * Whether its format's JSON Schema accepts a document; the terminal says why not.
     *
     * @param Library::PIPELINE|Library::TRACE $format
     */
    private function accepted(string $format, stdClass $document): bool
    {
        $problem = new SchemaCheck()->problem($format, $document);
        if ($problem !== null) {
            $this->tell("not a valid $format document: $problem");
        }

        return $problem === null;
    }

    /** @return array{keyword: string, pattern: string, parts: list<array<string, string|bool>>, argument: ?string} */
    private static function definition(StepDefinition $step): array
    {
        return [
            'keyword' => $step->keyword->value,
            'pattern' => $step->pattern,
            'parts' => array_map(
                static fn (string|Placeholder $part): array => is_string($part)
                    ? ['text' => $part]
                    : ['placeholder' => $part->name, 'turnip' => $part->turnip],
                $step->parts,
            ),
            'argument' => $step->argument?->value,
        ];
    }

    /** @return array<string, mixed> */
    private static function scenarioStep(ScenarioStep $step): array
    {
        return [
            'keyword' => $step->keyword->value,
            'text' => $step->text,
            'definition' => $step->definition === null ? null : self::definition($step->definition),
            'values' => $step->values,
            'argument' => $step->argument,
        ];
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
