<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use LogicException;
use Tkotosz\NoThrow\NoThrow;
use Tkotosz\Types\Type;
use Turnout\Pipeline\DomainError;
use Turnout\Pipeline\Pipeline;

use function Safe\preg_match;

/**
 * A plan written as PHP: the class making its pipeline (`__invoke()` returning `Pipeline::for(…)`
 * and its stages, steps named by class, with the `@return Pipeline<In, Out, Errors>` its rails
 * give), an empty class for each new component (`final readonly`, its `__invoke()` typed as
 * given, throwing `LogicException('Not implemented yet')`), and each new type (`final readonly`,
 * its fields promoted in its constructor), its imports sorted, as PSR-12 writes it.
 */
final class Code
{
    private const int WIDTH = 120;

    private const array SCALARS = [
        'string' => 'string',
        'int' => 'int',
        'float' => 'float',
        'bool' => 'bool',
        'null' => 'null',
        'mixed' => 'mixed',
    ];

    private const array ITERABLES = [
        'list' => 'listOf',
        'non-empty-list' => 'nonEmptyListOf',
        'iterable' => 'iterableOf',
        'array' => 'arrayOf',
    ];

    private function __construct()
    {
    }

    /**
     * The pipeline's class.
     *
     * @param list<string> $value what it gives, as its rails say (full class names)
     * @param list<string> $errors the errors that leave it, BrokenPipe too when one can
     * @throws InvalidPlan when a type it takes cannot be written for `Pipeline::for()`
     */
    public static function pipeline(Plan $plan, array $value, array $errors): Written
    {
        $imports = new Imports(TypeText::namespaceOf($plan->class), TypeText::short($plan->class));
        $pipeline = $imports->name(Pipeline::class);
        $lines = new Lines();
        $lines->add('        return ' . self::start($imports, $plan->inputType, $plan->name));
        $at = self::stages($imports, $plan->stages, '            ', $lines);
        $lines->end(';');
        $types = [
            $imports->type($plan->inputType),
            $value === [] ? 'never' : $imports->type(implode('|', $value)),
            $errors === [] ? 'never' : $imports->type(implode('|', $errors)),
        ];
        $doc = "    /** @return $pipeline<" . implode(', ', $types) . '> */';
        $doc = strlen($doc) <= self::WIDTH ? [$doc] : [
            '    /**',
            "     * @return $pipeline<",
            ...array_map(static fn (string $type): string => "     *     $type,", $types),
            '     * >',
            '     */',
        ];
        $head = [
            ...self::head($plan->class, $imports),
            '{',
            ...$doc,
            "    public function __invoke(): $pipeline",
            '    {',
        ];

        return new Written(
            implode("\n", [...$head, ...$lines->all(), '    }', '}', '']),
            array_map(static fn (int $index): int => count($head) + $index + 1, $at),
        );
    }

    /** A new component's class: typed as given, its body not written yet. */
    public static function component(NewComponent $component): string
    {
        $imports = new Imports(TypeText::namespaceOf($component->class), TypeText::short($component->class));
        $input = TypeText::parts($component->inputType);
        $gives = [...$component->value, ...$component->errors];
        if ($component->kind === 'tee') {
            // a tee's value goes on unchanged: it gives nothing, or a domain error
            $gives = $component->errors === [] ? [] : [...$component->errors, 'null'];
        }
        $gives = $gives === [] ? ['void'] : $gives;
        $parameter = self::parameter($component, $input);
        $takes = self::native($imports, $input);
        $returns = self::native($imports, $gives);
        $tags = [];
        $written = $imports->type(implode('|', $input));
        if (!self::says($takes, $written)) {
            $tags[] = "@param $written \$$parameter";
        }
        $written = $imports->type(implode('|', $gives));
        if (!self::says($returns, $written)) {
            $tags[] = "@return $written";
        }
        $logic = $imports->name(LogicException::class);
        $tags[] = "@throws $logic not implemented yet";
        $doc = count($tags) === 1
            ? ["    /** $tags[0] */"]
            : ['    /**', ...array_map(static fn (string $tag): string => "     * $tag", $tags), '     */'];
        $attribute = $component->noThrow ? ['    #[' . $imports->name(NoThrow::class) . ']'] : [];

        return implode("\n", [
            ...self::head($component->class, $imports),
            '{',
            ...$doc,
            ...$attribute,
            "    public function __invoke($takes \$$parameter): $returns",
            '    {',
            "        throw new $logic('Not implemented yet');",
            '    }',
            '}',
            '',
        ]);
    }

    /**
     * A new type's class: its fields promoted in a `#[NoThrow]` constructor (none: no constructor),
     * a domain error implementing `DomainError`.
     */
    public static function type(NewType $type): string
    {
        $imports = new Imports(TypeText::namespaceOf($type->class), TypeText::short($type->class));
        $implements = $type->isError() ? ' implements ' . $imports->name(DomainError::class) : '';
        $body = [];
        if ($type->fields !== []) {
            $tags = [];
            $parameters = [];
            foreach ($type->fields as $field) {
                $parts = TypeText::parts($field->type);
                $native = self::native($imports, $parts);
                $written = $imports->type(implode('|', $parts));
                if (!self::says($native, $written)) {
                    $tags[] = "@param $written \$$field->name";
                }
                $parameters[] = "public $native \$$field->name";
            }
            $doc = match (count($tags)) {
                0 => [],
                1 => ["    /** $tags[0] */"],
                default => [
                    '    /**',
                    ...array_map(static fn (string $tag): string => "     * $tag", $tags),
                    '     */',
                ],
            };
            $line = '    public function __construct(' . implode(', ', $parameters) . ')';
            $signature = strlen($line) <= self::WIDTH ? [$line, '    {'] : [
                '    public function __construct(',
                ...array_map(static fn (string $parameter): string => "        $parameter,", $parameters),
                '    ) {',
            ];
            $body = [...$doc, '    #[' . $imports->name(NoThrow::class) . ']', ...$signature, '    }'];
        }
        $head = self::head($type->class, $imports);
        $head[count($head) - 1] .= $implements;

        return implode("\n", [...$head, '{', ...$body, '}', '']);
    }

    /**
     * The file's opening, up to its class's name: its namespace and imports.
     *
     * @return list<string>
     */
    private static function head(string $class, Imports $imports): array
    {
        $uses = $imports->lines();

        return [
            '<?php',
            '',
            'declare(strict_types=1);',
            '',
            'namespace ' . TypeText::namespaceOf($class) . ';',
            '',
            ...($uses === [] ? [] : [...$uses, '']),
            'final readonly class ' . TypeText::short($class),
        ];
    }

    /**
     * The stages written, each a line starting with `->` (a construct: more lines); where each
     * starts (its line's index), by its id, nested stages too.
     *
     * @param list<PlanStage> $stages
     * @return array<string, int>
     * @throws InvalidPlan
     */
    private static function stages(Imports $imports, array $stages, string $indent, Lines $lines): array
    {
        $at = [];
        foreach ($stages as $stage) {
            $named = $stage->name === null ? '' : ', ' . self::text($stage->name);
            if ($stage->class !== null) {
                $method = match ($stage->kind) {
                    'tee' => 'tee',
                    'handler' => 'pipeError',
                    default => 'pipe',
                };
                $at[$stage->id] = $lines->add("{$indent}->$method(" . $imports->name($stage->class) . "::class$named)");
                continue;
            }
            $pipeline = $imports->name(Pipeline::class);
            $inner = "$indent    ";
            $at[$stage->id] = $lines->add(match ($stage->kind) {
                'tee' => "{$indent}->tee(",
                'all', 'validateAll' => "{$indent}->pipe($pipeline::{$stage->kind}([",
                default => "{$indent}->pipe($pipeline::{$stage->kind}(",
            });
            foreach ($stage->parts as $part) {
                $first = $lines->add($inner . self::start($imports, $part->inputType, $part->name));
                $at += self::stages($imports, $part->stages, "$inner    ", $lines);
                $lines->end(',');
                if ($stage->kind === 'all' || $stage->kind === 'validateAll') {
                    $lines->insert($first, self::text($part->name) . ' => ');
                }
            }
            if ($stage->kind === 'tee') {
                // a tee given a pipeline: its name, if any, the next argument
                if ($stage->name !== null) {
                    $lines->add($inner . self::text($stage->name) . ',');
                }
                $lines->add("$indent)");
            } elseif ($stage->kind === 'all' || $stage->kind === 'validateAll') {
                $into = $stage->into === null ? '' : ', ' . $imports->name($stage->into) . '::class';
                $lines->add("$indent]$into)$named)");
            } else {
                $lines->add("$indent)$named)");
            }
        }

        return $at;
    }

    /** @throws InvalidPlan */
    private static function start(Imports $imports, string $inputType, string $name): string
    {
        return $imports->name(Pipeline::class) . '::for(' . self::typeFor($imports, $inputType) . ', '
            . self::text($name) . ')';
    }

    /**
     * A type as `Pipeline::for()` takes it: a class string (`Order::class`), or a `Type`
     * (`Type::string()`, `Type::listOf(Item::class)`, `Type::nullable(…)`, `Type::anyOf(…)`).
     *
     * @throws InvalidPlan when it is none of those
     */
    private static function typeFor(Imports $imports, string $type): string
    {
        $parts = TypeText::parts($type);
        if (count($parts) === 1) {
            return self::partFor($imports, $parts[0], $type);
        }
        $type = $imports->name(Type::class);
        $others = array_values(array_filter($parts, static fn (string $part): bool => $part !== 'null'));
        if (count($parts) === 2 && count($others) === 1) {
            return "$type::nullable(" . self::partFor($imports, $others[0], $others[0]) . ')';
        }

        return "$type::anyOf(" . implode(', ', array_map(
            static fn (string $part): string => self::partFor($imports, $part, $part),
            $parts,
        )) . ')';
    }

    /** @throws InvalidPlan */
    private static function partFor(Imports $imports, string $part, string $whole): string
    {
        if (isset(self::SCALARS[$part])) {
            return $imports->name(Type::class) . '::' . self::SCALARS[$part] . '()';
        }
        if (self::isClass($part)) {
            return $imports->name($part) . '::class';
        }
        $base = TypeText::base($part);
        if (isset(self::ITERABLES[$base]) && preg_match('/^[^<]+<(.+)>$/', $part, $match) === 1) {
            // array<int, X>: the value is the last argument; a key other than array-key is left out
            $arguments = explode(',', $match[1] ?? '');
            $item = $arguments[count($arguments) - 1];

            return $imports->name(Type::class) . '::' . self::ITERABLES[$base] . '(' . self::typeFor($imports, $item)
                . ')';
        }

        throw new InvalidPlan(
            "$whole cannot be the type a pipeline takes: a class, a scalar, a list of one, or a union of those",
        );
    }

    /**
     * The native type of a union as written: arrays and lists are `array`, iterables `iterable`,
     * a generic class its class, refined scalars (`non-empty-string`) their scalar.
     *
     * @param list<string> $parts
     */
    private static function native(Imports $imports, array $parts): string
    {
        $native = [];
        foreach ($parts as $part) {
            $base = TypeText::base($part);
            $native[] = match (true) {
                str_starts_with($part, 'array{'),
                in_array($base, ['array', 'list', 'non-empty-list', 'non-empty-array'], true) => 'array',
                $base === 'iterable' => 'iterable',
                str_ends_with($base, '-string') => 'string',
                str_ends_with($base, '-int') => 'int',
                self::isClass($base) => $imports->name($base),
                default => $base,
            };
        }
        $native = array_values(array_unique($native));
        $others = array_values(array_diff($native, ['null']));
        if (count($native) === 2 && count($others) === 1) {
            // one type or null: `?string`
            return "?$others[0]";
        }

        return in_array('mixed', $native, true) ? 'mixed' : implode('|', $native);
    }

    /** Whether a native type says all a type as written does (`?string` says `string|null`): no PHPDoc needed. */
    private static function says(string $native, string $written): bool
    {
        $parts = static function (string $type): array {
            $parts = TypeText::parts($type);
            sort($parts);

            return $parts;
        };

        return $parts($native) === $parts($written);
    }

    /**
     * The name of `__invoke()`'s parameter: a class's (`$newOrder`), `$error` for a handler taking
     * several, `$items` for a list, `$value` otherwise.
     *
     * @param list<string> $input
     */
    private static function parameter(NewComponent $component, array $input): string
    {
        $first = $input[0] ?? 'mixed';
        if (count($input) === 1 && self::isClass($first)) {
            $name = lcfirst(TypeText::short($first));

            return $name === 'this' ? 'value' : $name;
        }
        if ($component->kind === 'handler') {
            return 'error';
        }

        return isset(self::ITERABLES[TypeText::base($first)]) ? 'items' : 'value';
    }

    /**
     * Whether a name in a type is a class: one in a namespace, even one not there (PHPStan says
     * so), or one alone that is (`DateTimeImmutable`, not `string`).
     */
    private static function isClass(string $name): bool
    {
        return preg_match(TypeText::CLASS_NAME, $name) === 1
            && (str_contains($name, '\\') || class_exists($name) || interface_exists($name));
    }

    /** A PHP string, single-quoted. */
    private static function text(string $text): string
    {
        return "'" . str_replace(['\\', "'"], ['\\\\', "\\'"], $text) . "'";
    }
}
