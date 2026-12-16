<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use LogicException;
use ReflectionClass;
use ReflectionNamedType;
use Safe\Exceptions\FilesystemException;

use function Safe\file_get_contents;
use function Safe\preg_match;
use function Safe\preg_replace;

/**
 * A plan's test stubs, as the project's layout allows them:
 *
 * - for a use case (a class named as its namespace's last part: `Shop\Application\PlaceOrder\PlaceOrder`)
 *   in a project with a `behat.php` and a `LastResult` in its tests' `Application` namespace: its
 *   feature (`features/<use_case>.feature`: a title, an empty "Rules:", one scenario to fill) and
 *   its context (`<tests>\Application\<UseCase>Context`, its `When` running the use case into
 *   `LastResult`), and the context added to `behat.php`;
 * - for each new component written, in a project with PHPUnit: a unit test marked incomplete.
 *
 * What is not written is said, with why (`notes`).
 */
final readonly class TestStubs
{
    /** The types a step's words can give (Behat's placeholders), with the example written for each. */
    private const array FROM_WORDS = ['string' => null, 'int' => '1', 'float' => '1.5'];

    /**
     * @param array<string, string> $files each file to write, relative to the project: its contents
     * @param ?string $behat `behat.php` with the context added, or null to leave it as it is
     * @param list<string> $notes what is not written, and why; what to add by hand
     */
    private function __construct(public array $files, public ?string $behat, public array $notes)
    {
    }

    /**
     * @param list<string> $components the new components written (their classes)
     * @throws FilesystemException when behat.php cannot be read
     */
    public static function of(Plan $plan, Project $project, array $components): self
    {
        if (!$plan->tests) {
            return new self([], null, []);
        }
        $files = [];
        $notes = [];
        $behat = null;
        $tests = $project->testsNamespace();
        $lastResult = $tests === null ? null : $project->testFileOf("{$tests}Application\\LastResult");
        $useCase = TypeText::short($plan->class);
        if ($useCase !== TypeText::short(TypeText::namespaceOf($plan->class))) {
            $notes[] = "No feature: {$plan->class} is not a use case (a class named as its namespace's last part)";
        } elseif (!is_file("$project->root/behat.php")) {
            $notes[] = 'No feature: the project has no behat.php';
        } elseif ($tests === null || $lastResult === null || !is_file("$project->root/$lastResult")) {
            $notes[] = 'No feature: the project\'s tests have no Application\\LastResult (autoload-dev.psr-4)';
        } else {
            $context = "{$tests}Application\\{$useCase}Context";
            $file = $project->testFileOf($context);
            if ($file !== null) {
                $parameters = self::parameters($plan);
                $files['features/' . self::snakeCase($useCase) . '.feature'] = self::feature($plan, $parameters);
                $files[$file] = self::context($plan, $context, $parameters);
                $behat = self::listed(file_get_contents("$project->root/behat.php"), $context);
                if ($behat === null) {
                    $notes[] = 'behat.php is left as it is (no one withContexts(…) to add to): add '
                        . TypeText::short($context) . '::class to its contexts';
                }
            }
        }
        if ($components !== []) {
            if (!is_file("$project->root/vendor/bin/phpunit")) {
                $notes[] = 'No unit tests: the project has no PHPUnit (vendor/bin/phpunit)';
            } elseif ($tests === null) {
                $notes[] = 'No unit tests: the project names no namespace for its tests (autoload-dev.psr-4)';
            } else {
                foreach ($components as $component) {
                    $test = self::unitTestOf($component, $project, $tests);
                    $file = $project->testFileOf($test);
                    if ($file !== null) {
                        $files[$file] = self::unitTest($test, $component);
                    }
                }
            }
        }

        return new self($files, $behat, $notes);
    }

    /**
     * The parameters the use case's input is made of, by name with their types (as written), from
     * the plan's new type or the class there is; null when it is no class (made of nothing to read).
     *
     * @return ?array<string, string>
     */
    private static function parameters(Plan $plan): ?array
    {
        $input = $plan->inputType;
        $type = $plan->type($input);
        if ($type !== null) {
            $parameters = [];
            foreach ($type->fields as $field) {
                $parameters[$field->name] = $field->type;
            }

            return $parameters;
        }
        if (!class_exists($input)) {
            return null;
        }
        $parameters = [];
        foreach (new ReflectionClass($input)->getConstructor()?->getParameters() ?? [] as $parameter) {
            $parameterType = $parameter->getType();
            $parameters[$parameter->getName()] = $parameterType instanceof ReflectionNamedType
                && !$parameterType->allowsNull()
                ? $parameterType->getName()
                : (string) $parameterType;
        }

        return $parameters;
    }

    /**
     * Whether the step's words can give the input: every parameter a string, an int or a float; or
     * an input that is one of those, taken as one `:value`.
     *
     * @param ?array<string, string> $parameters
     * @return ?array<string, string> the step's parameters, or null when it cannot
     */
    private static function fromWords(Plan $plan, ?array $parameters): ?array
    {
        if ($parameters === null) {
            return array_key_exists($plan->inputType, self::FROM_WORDS) ? ['value' => $plan->inputType] : null;
        }
        foreach ($parameters as $type) {
            if (!array_key_exists($type, self::FROM_WORDS)) {
                return null;
            }
        }

        return $parameters;
    }

    /**
     * The `When`'s words: the plan's name in lower case, then its placeholders (`with :a, :b and :c`).
     *
     * @param list<string> $placeholders
     */
    private static function words(Plan $plan, array $placeholders): string
    {
        // Behat reads `:name`, `(s)` and `/` in a step's words: the name is kept to plain words
        $name = trim(preg_replace('/\s+/', ' ', preg_replace('/[^\p{L}\p{N}\' -]+/u', ' ', $plan->name)));
        $words = mb_strtolower($name === '' ? TypeText::short($plan->class) : $name);
        if ($placeholders === []) {
            return $words;
        }
        $last = array_pop($placeholders);

        return "$words with " . ($placeholders === [] ? $last : implode(', ', $placeholders) . " and $last");
    }

    /** @param ?array<string, string> $parameters */
    private static function feature(Plan $plan, ?array $parameters): string
    {
        $step = self::fromWords($plan, $parameters);
        $examples = [];
        foreach ($step ?? [] as $name => $type) {
            $examples[] = self::FROM_WORDS[$type] ?? "\"$name\"";
        }

        return implode("\n", [
            "Feature: {$plan->name}",
            '  In order to …',
            '  As …',
            '  I want …',
            '',
            '  Rules:',
            '    - …',
            '',
            '  Scenario: …',
            '    When ' . self::words($plan, $examples),
            '    # Then …: what it gives, or the domain error it refuses with',
            '',
        ]);
    }

    /**
     * The use case's context: its `When`, running the use case on its input made from the step's
     * words, into `LastResult`.
     *
     * @param ?array<string, string> $parameters
     */
    private static function context(Plan $plan, string $context, ?array $parameters): string
    {
        $namespace = TypeText::namespaceOf($context);
        $imports = new Imports($namespace, TypeText::short($context));
        $useCase = $imports->name($plan->class);
        $pipelines = $imports->name('Turnout\\Pipelines');
        $behatContext = $imports->name('Behat\\Behat\\Context\\Context');
        $when = $imports->name('Behat\\Step\\When');
        $method = lcfirst(TypeText::short($plan->class));
        $step = self::fromWords($plan, $parameters);
        if ($step === null) {
            $logic = $imports->name(LogicException::class);
            $what = class_exists($plan->inputType) || $plan->type($plan->inputType) !== null
                ? TypeText::short($plan->inputType)
                : $plan->inputType;
            $body = [
                "    /** @throws $logic not written yet: the input made from the step's words */",
                "    #[$when('" . self::quoted(self::words($plan, [])) . "')]",
                "    public function $method(): void",
                '    {',
                "        throw new $logic('" . self::quoted("Make the $what to run {$plan->name} with") . "');",
                '    }',
            ];
        } else {
            $placeholders = array_map(static fn (string $name): string => ":$name", array_keys($step));
            $arguments = array_map(static fn (string $name): string => "\$$name", array_keys($step));
            $typed = array_map(
                static fn (string $name, string $type): string => "$type \$$name",
                array_keys($step),
                $step,
            );
            $input = $parameters === null
                ? '$value'
                : 'new ' . $imports->name($plan->inputType) . '(' . implode(', ', $arguments) . ')';
            $run = "        \$this->lastResult->value = \$this->pipelines->run($useCase::class, $input);";
            $body = [
                "    #[$when('" . self::quoted(self::words($plan, $placeholders)) . "')]",
                "    public function $method(" . implode(', ', $typed) . '): void',
                '    {',
                ...(strlen($run) <= 120 ? [$run] : [
                    '        $this->lastResult->value = $this->pipelines->run(',
                    "            $useCase::class,",
                    "            $input,",
                    '        );',
                ]),
                '    }',
            ];
        }
        $uses = $imports->lines();

        return implode("\n", [
            '<?php',
            '',
            'declare(strict_types=1);',
            '',
            "namespace $namespace;",
            '',
            ...$uses,
            '',
            '/**',
            " * The steps of the $useCase use case (features/" . self::snakeCase(TypeText::short($plan->class))
                . '.feature): the `When` that runs it,',
            ' * its result kept in the scenario\'s LastResult; the `Then`s about what it gave are to write.',
            ' */',
            'final class ' . TypeText::short($context) . " implements $behatContext",
            '{',
            "    /** @param $pipelines \$pipelines runs a use case, its steps made as the kernel makes them */",
            '    public function __construct(',
            "        private readonly $pipelines \$pipelines,",
            '        private readonly LastResult $lastResult,',
            '    ) {',
            '    }',
            '',
            ...$body,
            '}',
            '',
        ]);
    }

    /**
     * `behat.php` with the context added: its `use` line among the others (by name), and its class
     * as the last argument of `withContexts(…)`; null when there is not exactly one `withContexts(`,
     * or it lists nothing yet.
     */
    private static function listed(string $behat, string $context): ?string
    {
        if (substr_count($behat, 'withContexts(') !== 1) {
            return null;
        }
        $start = (int) strpos($behat, 'withContexts(') + strlen('withContexts(');
        $depth = 1;
        $end = null;
        for ($at = $start; $at < strlen($behat); $at++) {
            $depth += match ($behat[$at]) {
                '(' => 1,
                ')' => -1,
                default => 0,
            };
            if ($depth === 0) {
                $end = $at;
                break;
            }
        }
        $arguments = $end === null ? '' : substr($behat, $start, $end - $start);
        if ($end === null || trim($arguments) === '' || !str_contains($arguments, "\n")) {
            return null;
        }
        $listed = rtrim($arguments);
        $lines = explode("\n", $listed);
        $last = $lines[count($lines) - 1];
        $indent = substr($last, 0, strlen($last) - strlen(ltrim($last)));
        $short = TypeText::short($context);
        $useLine = "use $context;";
        // by its short name, unless another class imported has it
        $byShortName = str_contains($behat, $useLine)
            || preg_match('/^use [^;]*\\\\' . preg_quote($short, '/') . ';$/m', $behat) !== 1;
        $name = $byShortName ? $short : "\\$context";
        $arguments = rtrim($listed, ',') . ",\n$indent$name::class," . substr($arguments, strlen($listed));
        $behat = substr($behat, 0, $start) . $arguments . substr($behat, $end);

        return $byShortName && !str_contains($behat, $useLine) ? self::used($behat, $useLine) : $behat;
    }

    /** A `use` line put among the others, before the first that comes after it by name. */
    private static function used(string $behat, string $useLine): string
    {
        $lines = explode("\n", $behat);
        $uses = array_keys(array_filter($lines, static fn (string $line): bool => str_starts_with($line, 'use ')));
        if ($uses === []) {
            $at = array_search('', $lines, true);
            array_splice($lines, $at === false ? 1 : $at + 1, 0, [$useLine, '']);

            return implode("\n", $lines);
        }
        $before = null;
        foreach ($uses as $index) {
            if (strcasecmp(rtrim($lines[$index], ';'), rtrim($useLine, ';')) > 0) {
                $before = $index;
                break;
            }
        }
        array_splice($lines, $before ?? $uses[count($uses) - 1] + 1, 0, [$useLine]);

        return implode("\n", $lines);
    }

    /**
     * A component's unit test: in the tests' `Unit` namespace, as the component's after the
     * project's prefix, a last `Component` left out (`Shop\Application\PlaceOrder\Component\X` is
     * tested in `Shop\Tests\Unit\Application\PlaceOrder\XTest`).
     */
    private static function unitTestOf(string $component, Project $project, string $tests): string
    {
        $relative = $component;
        foreach (array_keys($project->namespaces) as $prefix) {
            if (str_starts_with($component, $prefix)) {
                $relative = substr($component, strlen($prefix));
                break;
            }
        }
        $namespace = TypeText::namespaceOf($relative);
        $namespace = $namespace === 'Component' ? '' : preg_replace('/\\\\Component$/', '', $namespace);

        return "{$tests}Unit\\" . ($namespace === '' ? '' : "$namespace\\") . TypeText::short($component) . 'Test';
    }

    private static function unitTest(string $test, string $component): string
    {
        $short = TypeText::short($component);

        return implode("\n", [
            '<?php',
            '',
            'declare(strict_types=1);',
            '',
            'namespace ' . TypeText::namespaceOf($test) . ';',
            '',
            'use PHPUnit\\Framework\\TestCase;',
            '',
            "/** $short: what it gives for what it takes, and the domain errors it gives. */",
            'final class ' . TypeText::short($test) . ' extends TestCase',
            '{',
            '    public function testWhatItGives(): void',
            '    {',
            "        self::markTestIncomplete('" . self::quoted("Not written yet: the tests of $short") . "');",
            '    }',
            '}',
            '',
        ]);
    }

    /** `PlaceOrder` as `place_order`: a feature's file name. */
    private static function snakeCase(string $name): string
    {
        return strtolower(preg_replace('/(?<!^)[A-Z]/', '_$0', $name));
    }

    /** Text put in a single-quoted PHP string. */
    private static function quoted(string $text): string
    {
        return str_replace(['\\', "'"], ['\\\\', "\\'"], $text);
    }
}
