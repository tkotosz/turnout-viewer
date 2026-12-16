<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use Turnout\Pipeline\DomainError;

use function Safe\preg_match_all;

/**
 * Types as written in PHP and its PHPDoc (`Order|OutOfStock`, `list<Item>`, `?string`), read as
 * the planner needs them: a union's parts, a part's class, the value and the domain errors of
 * what a component gives.
 */
final class TypeText
{
    /** A class's full name, its namespaces separated by `\`. */
    public const string CLASS_NAME = '/^[A-Za-z_][A-Za-z0-9_]*(?:\\\\[A-Za-z_][A-Za-z0-9_]*)*$/D';

    /**
     * What a type may be written with in a plan: names, a generic's `<>`, an array shape's `{}` and
     * `:`, `,`, `|`, `?`, `-` (`non-empty-list`) and spaces. Nothing that could end a PHPDoc
     * comment or a line of code.
     */
    public const string ALLOWED = '/^[A-Za-z0-9_\\\\|<>{},:?\- ]+$/D';

    private function __construct()
    {
    }

    /**
     * The parts of a union, at its top level (`Invalid<A|B>|C`: two), trimmed, without a leading
     * `\`; `?X` is `X` and `null`.
     *
     * @return list<string>
     */
    public static function parts(string $type): array
    {
        $parts = [];
        $part = '';
        $depth = 0;
        foreach (str_split("$type|") as $char) {
            $depth += match ($char) {
                '<', '{', '(' => 1,
                '>', '}', ')' => -1,
                default => 0,
            };
            if ($char === '|' && $depth === 0) {
                $part = ltrim(trim($part), '\\');
                if (str_starts_with($part, '?')) {
                    $parts[] = ltrim(substr($part, 1), '\\');
                    $parts[] = 'null';
                } elseif ($part !== '') {
                    $parts[] = $part;
                }
                $part = '';
            } else {
                $part .= $char;
            }
        }

        return array_values(array_unique($parts));
    }

    /** A part's class or type without its arguments: `Invalid<A>` is `Invalid`, `list<A>` is `list`. */
    public static function base(string $part): string
    {
        $at = strcspn($part, '<{');

        return trim(substr($part, 0, $at));
    }

    /** Whether a part of a type is a domain error (a generic one too: `Invalid<A>`). */
    private static function isError(string $part): bool
    {
        $base = self::base($part);

        return (class_exists($base) || interface_exists($base)) && is_a($base, DomainError::class, true);
    }

    /**
     * What a component gives on the value track: the parts of its output that are not domain
     * errors (`never`, giving nothing, left out).
     *
     * @return list<string>
     */
    public static function values(string $output): array
    {
        return array_values(array_filter(
            self::parts($output),
            static fn (string $part): bool => $part !== 'never' && !self::isError($part),
        ));
    }

    /**
     * The domain errors a component gives.
     *
     * @return list<string>
     */
    public static function errors(string $output): array
    {
        return array_values(array_filter(self::parts($output), self::isError(...)));
    }

    /**
     * The classes, interfaces and enums a type names, a generic's arguments included.
     *
     * @return list<class-string>
     */
    public static function classes(string $type): array
    {
        preg_match_all('/\\\\?[A-Za-z_][A-Za-z0-9_]*(?:\\\\[A-Za-z_][A-Za-z0-9_]*)*/', $type, $matches);
        $classes = [];
        foreach ($matches[0] as $name) {
            $name = ltrim($name, '\\');
            // class_exists() is true for an enum too
            if ((class_exists($name) || interface_exists($name)) && !in_array($name, $classes, true)) {
                $classes[] = $name;
            }
        }

        return $classes;
    }

    /** A class's short name: `Shop\Domain\Order` is `Order`. */
    public static function short(string $class): string
    {
        $at = strrpos($class, '\\');

        return $at === false ? $class : substr($class, $at + 1);
    }

    /** A class's namespace: `Shop\Domain\Order` is `Shop\Domain`; none is ``. */
    public static function namespaceOf(string $class): string
    {
        $at = strrpos($class, '\\');

        return $at === false ? '' : substr($class, 0, $at);
    }
}
