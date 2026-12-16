<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use function Safe\preg_replace_callback;

/**
 * The classes a file being written names, imported with `use`: each by its short name, or by an
 * alias when another class has that name already (`DomainOrder`). A class of the file's own
 * namespace needs no `use`.
 */
final class Imports
{
    /** @var array<string, string> each class named, by its full name: the name the file uses */
    private array $names = [];

    /**
     * @param string $namespace the file's namespace
     * @param string $own the short name of the class the file declares (no other class takes it)
     */
    public function __construct(private readonly string $namespace, private readonly string $own)
    {
    }

    /** The name a class is used by in the file, imported. */
    public function name(string $class): string
    {
        $class = ltrim($class, '\\');
        if (isset($this->names[$class])) {
            return $this->names[$class];
        }
        $taken = [$this->own, ...array_values($this->names)];
        $segments = explode('\\', $class);
        $name = array_pop($segments);
        // taken: the namespace's segments before it, one more at a time (`Domain` + `Order`)
        while (in_array($name, $taken, true) && $segments !== []) {
            $name = array_pop($segments) . $name;
        }
        for ($number = 2; in_array($name, $taken, true); $number++) {
            $name = TypeText::short($class) . $number;
        }
        $this->names[$class] = $name;

        return $name;
    }

    /** A type as written with full class names, with the names the file uses (`list<Order>`). */
    public function type(string $type): string
    {
        return preg_replace_callback(
            '/(?<![A-Za-z0-9_\\\\$])\\\\?[A-Za-z_][A-Za-z0-9_]*(?:\\\\[A-Za-z_][A-Za-z0-9_]*)*/',
            function (array $match): string {
                $written = is_string($match[0] ?? null) ? $match[0] : '';
                $name = ltrim($written, '\\');

                // a name in a namespace is a class, even one not there (PHPStan says so); a name
                // alone, when it is one (`DateTimeImmutable`, not `string`)
                return str_contains($name, '\\') || class_exists($name) || interface_exists($name)
                    ? $this->name($name)
                    : $written;
            },
            $type,
        );
    }

    /**
     * The `use` lines, sorted by name, namespace by namespace; none for a class of the file's own
     * namespace.
     *
     * @return list<string>
     */
    public function lines(): array
    {
        $used = [];
        foreach ($this->names as $class => $name) {
            if (TypeText::namespaceOf($class) === $this->namespace && $name === TypeText::short($class)) {
                continue;
            }
            $used[$class] = $name === TypeText::short($class) ? "use $class;" : "use $class as $name;";
        }
        uksort($used, static function (string $a, string $b): int {
            $left = explode('\\', $a);
            $right = explode('\\', $b);
            foreach ($left as $index => $segment) {
                if (!isset($right[$index])) {
                    return 1;
                }
                $order = strcasecmp($segment, $right[$index]);
                if ($order !== 0) {
                    return $order;
                }
            }

            return count($left) <=> count($right);
        });

        return array_values($used);
    }
}
