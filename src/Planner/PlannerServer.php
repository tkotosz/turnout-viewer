<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use Closure;
use Safe\Exceptions\FilesystemException;
use Safe\Exceptions\JsonException;
use Safe\Exceptions\UrlException;
use Throwable;
use Turnout\Viewer\Answer;
use Turnout\Viewer\Build;
use Turnout\Viewer\LocalPage;

use function Safe\file_get_contents;
use function Safe\file_put_contents;
use function Safe\json_decode;
use function Safe\json_encode;
use function Safe\parse_url;
use function Safe\preg_match;

/**
 * The planner, served by PHP's built-in server on a project: its build (`dist/planner/`) for every
 * address that is not a file of it, and what the planner asks:
 *
 * - GET /api/project: the project's folder and namespaces, and what it has for test stubs
 *   (`{root, namespaces, tests: {namespace, folders, behat, phpunit}}`);
 * - GET /api/palette: its components and pipelines, the classes found and named (`Palette`), and
 *   the classes that could not be read;
 * - GET /api/drafts: the drafts, the one saved last first;
 * - GET /api/draft?name=…: one, as it was saved;
 * - POST /api/draft, `{"name": …, "draft": {…}}`: keeps it (in `var/planner/<name>.json`);
 * - POST /api/draft/remove, `{"name": …}`: removes it;
 * - POST /api/generate, `{"name": …, "plan": {…}, "value": […], "errors": […]}`: the plan written
 *   as code (`Generator`), then its draft removed: the files written (`{class, file}`), the tools run, PHPStan's
 *   errors by file and line, the line of each stage in the pipeline's file, the test stubs written
 *   and notes; 409 when nothing was written (a class or a file is there already), 422 for a plan
 *   that cannot be written.
 *
 * It writes files and runs the project's tools, so it answers only its own page, on 127.0.0.1 or
 * localhost, a POST only with a JSON body; and nothing at all in a project whose `APP_ENV` is
 * `prod`.
 */
final readonly class PlannerServer
{
    private string $dist;

    private Drafts $drafts;

    /**
     * @param ?string $dist the planner's build, this package's by default
     * @param string $terminal where the server tells what it could not read: the terminal it was
     *     started in
     */
    public function __construct(
        private Project $project,
        ?string $dist = null,
        private string $terminal = 'php://stderr',
    ) {
        $this->dist = $dist ?? dirname(__DIR__, 2) . '/dist/planner';
        $this->drafts = new Drafts("$project->root/var/planner");
    }

    /**
     * @param array<array-key, mixed> $query the request's query parameters
     * @param array<string, string> $headers the request's headers, by their names in lower case
     */
    public function answer(
        string $path,
        array $query,
        string $method = 'GET',
        string $body = '',
        array $headers = [],
    ): Answer {
        if (!str_starts_with($path, '/api/')) {
            return new Build($this->dist, 'The planner')->file($path);
        }
        $refused = LocalPage::refused($headers, 'the planner', "the planner's own page");
        if ($refused !== null) {
            return Answer::json(403, ['error' => $refused]);
        }
        if ($this->project->inProduction()) {
            return Answer::json(403, ['error' => 'the planner is for development: this project\'s APP_ENV is prod']);
        }
        $wanted = [
            '/api/project' => 'GET',
            '/api/palette' => 'GET',
            '/api/drafts' => 'GET',
            '/api/draft/remove' => 'POST',
            '/api/generate' => 'POST',
        ][$path] ?? ($path === '/api/draft' ? $method : null);
        if ($wanted === null) {
            return Answer::json(404, ['error' => "no $path"]);
        }
        if ($method !== $wanted) {
            return Answer::json(405, ['error' => "$path is asked for with $wanted"]);
        }
        if ($method === 'GET') {
            return self::answered(fn (): Answer => match ($path) {
                '/api/project' => Answer::json(200, [
                    'root' => $this->project->root,
                    'namespaces' => $this->project->namespaces,
                    'tests' => $this->tests(),
                ]),
                '/api/palette' => $this->palette(),
                '/api/drafts' => Answer::json(200, $this->drafts->saved()),
                default => $this->draft(is_string($query['name'] ?? null) ? $query['name'] : ''),
            });
        }
        if (!str_starts_with(strtolower($headers['content-type'] ?? ''), 'application/json')) {
            return Answer::json(415, ['error' => 'the planner takes a JSON body (Content-Type: application/json)']);
        }
        try {
            $data = json_decode($body, true);
        } catch (JsonException) {
            return Answer::json(400, ['error' => 'the body is not JSON']);
        }
        $data = is_array($data) ? $data : [];
        $name = is_string($data['name'] ?? null) ? $data['name'] : '';
        if (preg_match(Drafts::NAME, $name) !== 1) {
            return Answer::json(422, [
                'error' => 'a draft\'s name is lower-case letters, digits and "-", starting with a letter or a digit',
            ]);
        }

        return self::answered(fn (): Answer => match ($path) {
            '/api/draft' => $this->saved($name, $data['draft'] ?? null),
            '/api/draft/remove' => $this->removed($name),
            default => $this->generated($name, $data),
        });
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
        $answer = $this->answer(
            rawurldecode(is_string($path) ? $path : '/'),
            $_GET,
            $method,
            $body,
            LocalPage::headers(),
        );
        http_response_code($answer->status);
        header("Content-Type: $answer->contentType");
        echo $answer->body;
    }

    /**
     * What a request is answered with, or what went wrong answering it (500).
     *
     * @param Closure(): Answer $answering
     */
    private static function answered(Closure $answering): Answer
    {
        try {
            return $answering();
        } catch (Throwable $exception) {
            return Answer::json(500, ['error' => $exception->getMessage()]);
        }
    }

    /**
     * What the project has for test stubs: its tests' namespace and folders, a `behat.php` with a
     * `LastResult` (a use case's feature and context), PHPUnit (a unit test for each new component).
     *
     * @return array{namespace: ?string, folders: array<string, list<string>>, behat: bool, phpunit: bool}
     */
    private function tests(): array
    {
        $namespace = $this->project->testsNamespace();
        $lastResult = $namespace === null ? null : $this->project->testFileOf("{$namespace}Application\\LastResult");

        return [
            'namespace' => $namespace,
            'folders' => $this->project->testNamespaces,
            'behat' => is_file("{$this->project->root}/behat.php")
                && $lastResult !== null
                && is_file("{$this->project->root}/$lastResult"),
            'phpunit' => is_file("{$this->project->root}/vendor/bin/phpunit"),
        ];
    }

    private function palette(): Answer
    {
        $palette = Palette::of($this->project);
        foreach ($palette->skipped as $skipped) {
            $this->tell("skipped {$skipped['class']}: {$skipped['reason']}");
        }

        return Answer::json(200, [
            'components' => $palette->components,
            'classes' => $palette->classes,
            'skipped' => $palette->skipped,
        ]);
    }

    private function draft(string $name): Answer
    {
        $draft = $this->drafts->load($name);

        return $draft === null
            ? Answer::json(404, ['error' => "no draft named \"$name\""])
            : new Answer(200, 'application/json', $draft);
    }

    private function saved(string $name, mixed $draft): Answer
    {
        if (!is_array($draft) || array_is_list($draft)) {
            return Answer::json(422, ['error' => 'no draft to keep: an object']);
        }
        $this->drafts->save(
            $name,
            json_encode($draft, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n",
        );

        return Answer::json(200, $this->drafts->saved());
    }

    private function removed(string $name): Answer
    {
        $this->drafts->remove($name);

        return Answer::json(200, $this->drafts->saved());
    }

    /** @param array<array-key, mixed> $data the plan, and what its rails say it gives */
    private function generated(string $name, array $data): Answer
    {
        $types = static fn (mixed $list): array => is_array($list)
            ? array_values(array_filter($list, static fn (mixed $type): bool => is_string($type)
                && preg_match(TypeText::ALLOWED, $type) === 1))
            : [];
        try {
            $plan = Plan::of($data['plan'] ?? null);
            $value = $types($data['value'] ?? null);
            $errors = $types($data['errors'] ?? null);
            $generated = new Generator($this->project)->generate($plan, $value, $errors);
        } catch (InvalidPlan $invalid) {
            return Answer::json(422, ['error' => $invalid->getMessage()]);
        }
        if (is_string($generated)) {
            return Answer::json(409, ['error' => $generated]);
        }
        $this->drafts->remove($name);
        $files = [];
        foreach ($generated->files as $class => $file) {
            $files[] = ['class' => $class, 'file' => $file];
        }

        return Answer::json(200, [
            'files' => $files,
            'tools' => $generated->tools,
            'problems' => array_map(
                static fn (Problem $problem): array => [
                    'file' => $problem->file,
                    'line' => $problem->line,
                    'message' => $problem->message,
                ],
                $generated->problems,
            ),
            // an object in JSON, also when empty
            'lines' => (object) $generated->lines,
            'tests' => $generated->tests,
            'notes' => $generated->notes,
        ]);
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
