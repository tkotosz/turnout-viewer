<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use Closure;
use Safe\Exceptions\FilesystemException;
use Safe\Exceptions\JsonException;
use Safe\Exceptions\UrlException;
use stdClass;
use Throwable;
use ValueError;

use function Safe\file_get_contents;
use function Safe\file_put_contents;
use function Safe\json_decode;
use function Safe\json_encode;
use function Safe\parse_url;
use function Safe\preg_match;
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
 * Given a `Scratchpad` (running a piece of code in the application), also:
 *
 * - GET /api/scratch/services: the services files that can be laid over the container;
 * - POST /api/scratch, `{"code": …, "services": …|null}`: the result as HTML, what it printed,
 *   what it threw (`{class, message, file, line}` or null), the runs it kept (oldest first) and the
 *   pipelines they ran on;
 * - GET /api/scratch/pieces: the pieces of code kept, the one saved last first;
 * - GET /api/scratch/piece?name=…: one, with its code;
 * - POST /api/scratch/piece, `{"name": …, "code": …}`: keeps it, answering the pieces kept.
 *
 * Without one, these answer 404: the viewer shows no scratchpad. With one, they answer only a
 * request made on 127.0.0.1 or localhost (the Host it names: not another name a page could point
 * at this machine), from the viewer's own page (an Origin, when sent, of the same address), and a
 * POST only with a JSON body (which another site's page cannot send without asking first): any
 * page open in the browser could otherwise run code on this machine.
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

    /** A piece of code's name: letters, digits, `.`, `_` and `-`, starting with a letter or a digit. */
    public const string PIECE_NAME = '/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/D';

    private const array SCRATCH = [
        '/api/scratch',
        '/api/scratch/services',
        '/api/scratch/pieces',
        '/api/scratch/piece',
    ];

    private string $dist;

    /**
     * @param ?string $editorLink the address opening a file in the editor (EditorLink::template()),
     *     or null for none
     * @param ?string $dist the viewer's build, this package's by default
     * @param string $terminal where the server tells what it skipped and refused: the terminal it
     *     was started in
     * @param ?Tries $tries trying a scenario from the viewer; null: no tries, the viewer only reads
     * @param ?Scratchpad $scratchpad running a piece of code from the viewer; null: no scratchpad
     */
    public function __construct(
        private Documents $documents,
        private ?string $editorLink = null,
        ?string $dist = null,
        private string $terminal = 'php://stderr',
        private ?Tries $tries = null,
        private ?Scratchpad $scratchpad = null,
    ) {
        $this->dist = $dist ?? dirname(__DIR__) . '/dist';
    }

    /**
     * @param array<array-key, mixed> $query the request's query parameters
     * @param string $method the request's method
     * @param string $body the request's body (a try's steps, a scratchpad's JSON)
     * @param array<string, string> $headers the request's headers, by their names in lower case
     *     (`host`, `origin`, `content-type`): the scratchpad answers only the viewer's own page
     */
    public function answer(
        string $path,
        array $query,
        string $method = 'GET',
        string $body = '',
        array $headers = [],
    ): Answer {
        if (!str_starts_with($path, '/api/')) {
            return $this->file($path);
        }
        if ($path === '/api/editor') {
            return Answer::json(200, ['link' => $this->editorLink]);
        }
        if (in_array($path, ['/api/try/steps', '/api/try/scenario', '/api/try'], true)) {
            return $this->try($path, $query, $method, $body);
        }
        if (in_array($path, self::SCRATCH, true)) {
            return $this->scratch($path, $query, $method, $body, $headers);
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
        $answer = $this->answer(rawurldecode(is_string($path) ? $path : '/'), $_GET, $method, $body, self::headers());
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

    /** How a try went, and the runs it kept, with the pipelines they ran on. */
    private function tried(TryResult $result): Answer
    {
        return Answer::json(200, [
            'passed' => $result->passed,
            'output' => $result->output,
            ...$this->kept($result->documents),
        ]);
    }

    /**
     * @param array<array-key, mixed> $query
     * @param array<string, string> $headers
     */
    private function scratch(string $path, array $query, string $method, string $body, array $headers): Answer
    {
        $scratchpad = $this->scratchpad;
        if ($scratchpad === null) {
            return Answer::json(404, ['error' => 'no scratchpad: this viewer was started without one']);
        }
        $refused = self::refused($headers);
        if ($refused !== null) {
            return Answer::json(403, ['error' => $refused]);
        }
        // a piece of code is loaded with GET, kept with POST
        $wanted = [
            '/api/scratch' => 'POST',
            '/api/scratch/services' => 'GET',
            '/api/scratch/pieces' => 'GET',
        ][$path] ?? null;
        if ($wanted !== null && $method !== $wanted) {
            return Answer::json(405, ['error' => "$path is asked for with $wanted"]);
        }
        if ($method !== 'POST') {
            return self::answered(fn (): Answer => match ($path) {
                '/api/scratch/services' => Answer::json(200, $scratchpad->servicesFiles()),
                '/api/scratch/pieces' => $this->pieces($scratchpad),
                default => $this->piece($scratchpad, is_string($query['name'] ?? null) ? $query['name'] : ''),
            });
        }
        if (!str_starts_with(strtolower($headers['content-type'] ?? ''), 'application/json')) {
            return Answer::json(415, ['error' => 'the scratchpad takes a JSON body (Content-Type: application/json)']);
        }
        try {
            $data = json_decode($body, true);
        } catch (JsonException) {
            // PHP's own message changes from one version to the next
            return Answer::json(400, ['error' => 'the body is not JSON']);
        }
        $data = is_array($data) ? $data : [];

        return self::answered(fn (): Answer => $path === '/api/scratch'
            ? $this->ranScratch($scratchpad, $data)
            : $this->savedPiece($scratchpad, $data));
    }

    /**
     * What the scratchpad answers, or what went wrong asking it (500).
     *
     * @param Closure(): Answer $asking
     */
    private static function answered(Closure $asking): Answer
    {
        try {
            return $asking();
        } catch (Throwable $exception) {
            return Answer::json(500, ['error' => $exception->getMessage()]);
        }
    }

    /**
     * Why the scratchpad does not answer a request, if it does not: one not made on 127.0.0.1 or
     * localhost, or not from the viewer's own page.
     *
     * @param array<string, string> $headers
     */
    private static function refused(array $headers): ?string
    {
        $host = $headers['host'] ?? '';
        if (preg_match('/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/', $host) !== 1) {
            return 'the scratchpad answers only on 127.0.0.1 or localhost';
        }
        $origin = $headers['origin'] ?? null;
        if ($origin !== null && $origin !== "http://$host") {
            return "the scratchpad answers only the viewer's own page";
        }

        return null;
    }

    /** @param array<array-key, mixed> $data the code, and the services file laid over the container */
    private function ranScratch(Scratchpad $scratchpad, array $data): Answer
    {
        $code = $data['code'] ?? null;
        if (!is_string($code)) {
            return Answer::json(422, ['error' => 'no code to run']);
        }
        $services = $data['services'] ?? null;
        if (
            $services !== null
            && (!is_string($services) || !in_array($services, $scratchpad->servicesFiles(), true))
        ) {
            return Answer::json(422, [
                'error' => 'not a services file the scratchpad offers: '
                    . json_encode($services, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ]);
        }
        $result = $scratchpad->run($code, $services);
        $thrown = $result->thrown;

        return Answer::json(200, [
            'html' => $result->html,
            'output' => $result->output,
            'thrown' => $thrown === null ? null : [
                'class' => $thrown->class,
                'message' => $thrown->message,
                'file' => $thrown->file,
                'line' => $thrown->line,
            ],
            ...$this->kept($result->documents),
        ]);
    }

    private function pieces(Scratchpad $scratchpad): Answer
    {
        return Answer::json(200, array_map(
            static fn (ScratchPiece $piece): array => ['name' => $piece->name, 'saved' => $piece->saved],
            $scratchpad->saved(),
        ));
    }

    private function piece(Scratchpad $scratchpad, string $name): Answer
    {
        $code = preg_match(self::PIECE_NAME, $name) === 1 ? $scratchpad->load($name) : null;

        return $code === null
            ? Answer::json(404, ['error' => "no piece of code named \"$name\""])
            : Answer::json(200, ['name' => $name, 'code' => $code]);
    }

    /** @param array<array-key, mixed> $data the piece's name and code */
    private function savedPiece(Scratchpad $scratchpad, array $data): Answer
    {
        $name = $data['name'] ?? null;
        $code = $data['code'] ?? null;
        if (!is_string($name) || preg_match(self::PIECE_NAME, $name) !== 1) {
            return Answer::json(422, [
                'error' => 'a name is letters, digits, ".", "_", "-", starting with a letter or a digit, 64 at most',
            ]);
        }
        if (!is_string($code)) {
            return Answer::json(422, ['error' => 'no code to keep']);
        }
        $scratchpad->save($name, $code);

        return $this->pieces($scratchpad);
    }

    /**
     * The runs a try or a piece of code kept (oldest first: in the order they ran), and the
     * pipelines they ran on, when given; a document its schema does not accept is left out, and
     * the terminal says why.
     *
     * @param list<Document> $documents
     * @return array{runs: list<stdClass>, pipelines: list<stdClass>}
     */
    private function kept(array $documents): array
    {
        $library = Library::of($documents);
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

        return ['runs' => $runs, 'pipelines' => $pipelines];
    }

    /**
     * The headers of the request PHP's built-in server is handling, by their names in lower case.
     *
     * @return array<string, string>
     */
    private static function headers(): array
    {
        $headers = [];
        foreach ($_SERVER as $key => $value) {
            if (is_string($key) && is_string($value) && str_starts_with($key, 'HTTP_')) {
                $headers[strtolower(str_replace('_', '-', substr($key, 5)))] = $value;
            }
        }
        if (is_string($_SERVER['CONTENT_TYPE'] ?? null)) {
            $headers['content-type'] = $_SERVER['CONTENT_TYPE'];
        }

        return $headers;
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
