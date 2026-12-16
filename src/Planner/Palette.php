<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use FilesystemIterator;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use ReflectionClass;
use SplFileInfo;
use Throwable;
use Turnout\Pipeline\BrokenPipe;
use Turnout\Pipeline\Description\ComponentDescription;
use Turnout\Pipeline\DomainError;
use Turnout\Pipeline\Export\ComponentExport;
use Turnout\Pipeline\Invalid;
use Turnout\Pipeline\NoneAccepted;
use Turnout\Pipeline\NotAccepted;

use function Safe\preg_match;

/**
 * What pipelines are planned with: the classes found by scanning the folders of the project's own
 * namespaces. A class with a public `__invoke()` is a component (a step, a tee or a handler) or,
 * when its `__invoke()` takes nothing and returns a `Pipeline`, a pipeline; each is described as
 * the library reads a class named in a pipeline (`ComponentDescription`, `ComponentExport`), and
 * nothing is made. Every class found, and every class their types name, is in `classes`, with
 * what it extends and implements: what the planner needs to tell whether a step takes a value.
 *
 * @phpstan-type Component array{
 *     class: string,
 *     kind: 'component'|'pipeline',
 *     title: string,
 *     group: string,
 *     file?: string,
 *     line?: int,
 *     inputType: string,
 *     value: list<string>,
 *     errors: list<string>,
 *     breaks: bool,
 *     effects?: list<string>,
 *     templates?: list<string>,
 * }
 * @phpstan-type ClassInfo array{
 *     short: string,
 *     kind: 'class'|'interface'|'enum',
 *     ancestors: list<string>,
 *     error: bool,
 *     project: bool,
 * }
 */
final readonly class Palette
{
    /** The library's own classes a plan's rails carry: always known. */
    private const array LIBRARY = [
        DomainError::class,
        BrokenPipe::class,
        NotAccepted::class,
        NoneAccepted::class,
        Invalid::class,
    ];

    /**
     * @param list<Component> $components the components and pipelines, by group, then class
     * @param array<string, ClassInfo> $classes every class found or named, by its full name
     * @param list<array{class: string, reason: string}> $skipped classes that could not be read
     */
    private function __construct(public array $components, public array $classes, public array $skipped)
    {
    }

    public static function of(Project $project): self
    {
        $components = [];
        $classes = [];
        $skipped = [];
        foreach ($project->namespaces as $prefix => $folders) {
            foreach ($folders as $folder) {
                foreach (self::classesIn("$project->root/$folder", $prefix) as $class) {
                    try {
                        if (!class_exists($class) && !interface_exists($class)) {
                            // a file of functions, or one naming another class: not a class to plan with
                            continue;
                        }
                    } catch (Throwable $exception) {
                        $skipped[] = ['class' => $class, 'reason' => $exception->getMessage()];
                        continue;
                    }
                    $classes[$class] = self::info($class, true);
                    if (!self::invokable($class)) {
                        continue;
                    }
                    try {
                        $components[] = self::component($class, $prefix, $project->root);
                    } catch (Throwable $exception) {
                        $skipped[] = ['class' => $class, 'reason' => $exception->getMessage()];
                    }
                }
            }
        }
        $named = self::LIBRARY;
        foreach ($components as $component) {
            foreach ([$component['inputType'], ...$component['value'], ...$component['errors']] as $type) {
                $named = [...$named, ...TypeText::classes($type)];
            }
            $named = [...$named, ...$component['effects'] ?? []];
        }
        foreach ($named as $class) {
            if (!isset($classes[$class]) && (class_exists($class) || interface_exists($class))) {
                $classes[$class] = self::info($class, false);
            }
        }
        ksort($classes);
        usort(
            $components,
            static fn (array $a, array $b): int => [$a['group'], $a['class']] <=> [$b['group'], $b['class']],
        );

        return new self($components, $classes, $skipped);
    }

    /**
     * The class each PHP file under a folder declares by its namespace (PSR-4), sorted.
     *
     * @return list<string>
     */
    private static function classesIn(string $folder, string $prefix): array
    {
        if (!is_dir($folder)) {
            return [];
        }
        $classes = [];
        $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($folder, FilesystemIterator::SKIP_DOTS));
        foreach ($files as $file) {
            if (!$file instanceof SplFileInfo || !$file->isFile() || $file->getExtension() !== 'php') {
                continue;
            }
            $relative = substr($file->getPathname(), strlen($folder) + 1, -4);
            $class = $prefix . str_replace('/', '\\', $relative);
            if (preg_match(TypeText::CLASS_NAME, $class) === 1) {
                $classes[] = $class;
            }
        }
        sort($classes);

        return $classes;
    }

    /**
     * Whether a class can be named in a pipeline: a class (not abstract) or an interface, with a
     * `__invoke()`.
     *
     * @param class-string $class
     */
    private static function invokable(string $class): bool
    {
        $reflection = new ReflectionClass($class);
        if ($reflection->isEnum() || (!$reflection->isInterface() && $reflection->isAbstract())) {
            return false;
        }
        return $reflection->hasMethod('__invoke');
    }

    /**
     * A class described as the library reads it named in a pipeline: the export's words, and its
     * types with full class names (to write imports with).
     *
     * @param class-string $class
     * @return Component
     */
    private static function component(string $class, string $prefix, string $root): array
    {
        $description = ComponentDescription::of($class);
        $export = ComponentExport::of($description, $root);
        $component = [
            'class' => $class,
            'kind' => $export['kind'],
            'title' => $export['title'],
            'group' => substr(TypeText::namespaceOf($class), strlen($prefix)) ?: '(top)',
        ];
        if (isset($export['file'], $export['line'])) {
            $component['file'] = $export['file'];
            $component['line'] = $export['line'];
        }
        $component += [
            'inputType' => implode('|', TypeText::parts($description->inputType)) ?: 'mixed',
            'value' => TypeText::values($description->outputType),
            'errors' => TypeText::errors($description->outputType),
            'breaks' => $export['breaks'],
        ];
        if ($description->effects !== []) {
            $component['effects'] = $description->effects;
        }
        if ($description->templates !== []) {
            $component['templates'] = $description->templates;
        }

        return $component;
    }

    /**
     * @param class-string $class
     * @return ClassInfo
     */
    private static function info(string $class, bool $project): array
    {
        $reflection = new ReflectionClass($class);
        $ancestors = $reflection->getInterfaceNames();
        for ($parent = $reflection->getParentClass(); $parent !== false; $parent = $parent->getParentClass()) {
            $ancestors[] = $parent->getName();
        }
        sort($ancestors);

        return [
            'short' => $reflection->getShortName(),
            'kind' => $reflection->isInterface() ? 'interface' : ($reflection->isEnum() ? 'enum' : 'class'),
            'ancestors' => array_values(array_unique($ancestors)),
            'error' => is_a($class, DomainError::class, true),
            'project' => $project,
        ];
    }
}
