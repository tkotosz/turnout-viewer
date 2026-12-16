<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use Safe\Exceptions\FilesystemException;
use Safe\Exceptions\JsonException;

use function Safe\file_get_contents;
use function Safe\file_put_contents;
use function Safe\json_decode;
use function Safe\mkdir;
use function Safe\proc_close;
use function Safe\tempnam;
use function Safe\unlink;

/**
 * Generating: a plan written as code into the project, the pipeline's class, each new component's
 * that its stages name and each new type's, in the files its namespaces give, and its test stubs
 * when it asks for them (`TestStubs`). It never overwrites: when a class or a file is there
 * already, nothing is written (the one file it adds to is `behat.php`: a use case's context). Then
 * the project's own tools on the new files, when it has them: `vendor/bin/phpcbf` (with its PHPCS
 * configuration), then `vendor/bin/phpstan`, whose errors are given back by file and line; the
 * files stay written for the developer to fix.
 */
final readonly class Generator
{
    public function __construct(private Project $project)
    {
    }

    /**
     * @param list<string> $value what the pipeline gives, as its rails say (full class names)
     * @param list<string> $errors the errors that leave it, BrokenPipe too when one can
     * @return Generated|string what was written, or why nothing was
     * @throws InvalidPlan when the plan cannot be written as code
     * @throws FilesystemException when a file cannot be written
     */
    public function generate(Plan $plan, array $value, array $errors): Generated|string
    {
        $named = $plan->classesNamed();
        $written = Code::pipeline($plan, $value, $errors);
        $files = [$plan->class => $written->code];
        $components = [];
        foreach ($plan->components as $component) {
            if (in_array($component->class, $named, true)) {
                $files[$component->class] = Code::component($component);
                $components[] = $component->class;
            }
        }
        foreach ($plan->types as $type) {
            $files[$type->class] = Code::type($type);
        }
        $paths = [];
        foreach (array_keys($files) as $class) {
            $path = $this->project->fileOf($class);
            if ($path === null) {
                return "$class is outside the project's namespaces (autoload.psr-4 in composer.json): "
                    . 'nothing was written';
            }
            if (is_file($this->project->root . "/$path") || class_exists($class) || interface_exists($class)) {
                return "$class is there already ($path): the planner never overwrites code, so nothing was written";
            }
            $paths[$class] = $path;
        }
        $stubs = TestStubs::of($plan, $this->project, $components);
        foreach (array_keys($stubs->files) as $path) {
            if (is_file($this->project->root . "/$path")) {
                return "$path is there already: the planner never overwrites a file, so nothing was written";
            }
        }
        foreach ($files as $class => $code) {
            $this->write($paths[$class], $code);
        }
        foreach ($stubs->files as $path => $code) {
            $this->write($path, $code);
        }
        $notes = $stubs->notes;
        if ($stubs->behat !== null) {
            file_put_contents($this->project->root . '/behat.php', $stubs->behat);
            $notes[] = 'behat.php: the use case\'s context added to its contexts';
        }
        $files = $paths;
        $tests = array_map(strval(...), array_keys($stubs->files));
        $paths = [
            ...array_values($paths),
            ...array_values(array_filter($tests, static fn (string $path): bool => str_ends_with($path, '.php'))),
        ];
        $tools = [];
        $problems = [];
        if (is_file($this->project->root . '/vendor/bin/phpcbf') && $this->hasCodeStyle()) {
            $tools[] = 'phpcbf';
            $this->run(['vendor/bin/phpcbf', ...$paths]);
        }
        if (is_file($this->project->root . '/vendor/bin/phpstan')) {
            $tools[] = 'phpstan';
            $problems = $this->problems($this->run([
                'vendor/bin/phpstan',
                'analyse',
                '--error-format=json',
                '--no-progress',
                '--no-interaction',
                '--memory-limit=1G',
                ...$paths,
            ]));
        }

        return new Generated($files, $tools, $problems, $written->lines, $tests, $notes);
    }

    /**
     * A new file of the project, its folder made when there is none.
     *
     * @throws FilesystemException
     */
    private function write(string $path, string $code): void
    {
        $file = $this->project->root . "/$path";
        if (!is_dir(dirname($file))) {
            mkdir(dirname($file), recursive: true);
        }
        file_put_contents($file, $code);
    }

    /** Whether the project says its code style (a PHPCS configuration): without one, phpcbf would apply its own. */
    private function hasCodeStyle(): bool
    {
        foreach (['phpcs.xml', 'phpcs.xml.dist', '.phpcs.xml', '.phpcs.xml.dist'] as $file) {
            if (is_file($this->project->root . "/$file")) {
                return true;
            }
        }

        return false;
    }

    /**
     * What PHPStan's JSON says: each error by file (relative to the project) and line.
     *
     * @param array{exit: int, output: string, errors: string} $ran
     * @return list<Problem>
     */
    private function problems(array $ran): array
    {
        try {
            $report = json_decode($ran['output'], true);
        } catch (JsonException) {
            $report = null;
        }
        if (!is_array($report)) {
            $said = trim($ran['errors'] . "\n" . $ran['output']);

            $said = $said === '' ? "exit code {$ran['exit']}" : $said;

            return [new Problem(null, null, "PHPStan did not finish: $said")];
        }
        $problems = [];
        foreach (is_array($report['files'] ?? null) ? $report['files'] : [] as $file => $found) {
            $file = (string) $file;
            $relative = str_starts_with($file, $this->project->root . '/')
                ? substr($file, strlen($this->project->root) + 1)
                : $file;
            $messages = is_array($found) && is_array($found['messages'] ?? null) ? $found['messages'] : [];
            foreach ($messages as $message) {
                if (is_array($message) && is_string($message['message'] ?? null)) {
                    $line = $message['line'] ?? null;
                    $problems[] = new Problem($relative, is_int($line) ? $line : null, $message['message']);
                }
            }
        }
        foreach (is_array($report['errors'] ?? null) ? $report['errors'] : [] as $error) {
            if (is_string($error)) {
                $problems[] = new Problem(null, null, $error);
            }
        }

        return $problems;
    }

    /**
     * A tool of the project run with PHP in its folder: its exit code, output and error output.
     *
     * @param non-empty-list<string> $command the tool (relative to the project) and its arguments
     * @return array{exit: int, output: string, errors: string}
     */
    private function run(array $command): array
    {
        $output = tempnam(sys_get_temp_dir(), 'turnout-planner-');
        $errors = tempnam(sys_get_temp_dir(), 'turnout-planner-');
        try {
            // PHP's own: Safe's version takes the command as a string only (run by a shell)
            $process = proc_open(
                [PHP_BINARY, ...$command],
                [0 => ['file', '/dev/null', 'r'], 1 => ['file', $output, 'w'], 2 => ['file', $errors, 'w']],
                $pipes,
                $this->project->root,
            );
            $exit = $process === false ? 127 : proc_close($process);

            return ['exit' => $exit, 'output' => file_get_contents($output), 'errors' => file_get_contents($errors)];
        } finally {
            unlink($output);
            unlink($errors);
        }
    }
}
