<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use Safe\Exceptions\FilesystemException;
use Safe\Exceptions\JsonException;

use function Safe\file_get_contents;
use function Safe\json_decode;
use function Safe\preg_match;

/**
 * A project to plan pipelines in: its folder, its own Composer namespaces (its composer.json's
 * `autoload.psr-4`), where its classes are found and new ones written, and its tests' namespaces
 * (`autoload-dev.psr-4`), where test stubs are written.
 */
final readonly class Project
{
    /** The environment the planner is refused in. */
    public const string PRODUCTION = 'prod';

    /**
     * @param string $root its folder, a whole path
     * @param array<string, list<string>> $namespaces each namespace (`Shop\`) and its folders,
     *     relative to the root, without a trailing `/`
     * @param array<string, list<string>> $testNamespaces the same for its tests (`Shop\Tests\`)
     */
    private function __construct(public string $root, public array $namespaces, public array $testNamespaces = [])
    {
    }

    /** @return self|string the project in a folder, or why the folder is not one */
    public static function of(string $root): self|string
    {
        $root = rtrim($root, '/');
        $file = "$root/composer.json";
        if (!is_file($file)) {
            return "no composer.json in $root: a project to plan in is a Composer project";
        }
        try {
            $composer = json_decode(file_get_contents($file), true);
        } catch (FilesystemException | JsonException) {
            return "$file is not JSON";
        }
        $composer = is_array($composer) ? $composer : [];
        $namespaces = self::psr4($composer['autoload'] ?? null);
        if ($namespaces === []) {
            return "$file names no namespaces of its own (autoload.psr-4): there is nothing to plan with";
        }

        return new self($root, $namespaces, self::psr4($composer['autoload-dev'] ?? null));
    }

    /**
     * The namespaces of an `autoload` (or `autoload-dev`) section: each prefix and its folders.
     *
     * @return array<string, list<string>>
     */
    private static function psr4(mixed $autoload): array
    {
        $psr4 = is_array($autoload) ? $autoload['psr-4'] ?? null : null;
        $namespaces = [];
        foreach (is_array($psr4) ? $psr4 : [] as $prefix => $folders) {
            $folders = array_values(array_filter(is_array($folders) ? $folders : [$folders], is_string(...)));
            if (is_string($prefix) && $prefix !== '' && $folders !== []) {
                $namespaces[$prefix] = array_map(
                    static fn (string $folder): string => rtrim($folder, '/') === '' ? '.' : rtrim($folder, '/'),
                    $folders,
                );
            }
        }

        return $namespaces;
    }

    /**
     * The file a class is written in by the project's namespaces, relative to the root (the
     * longest namespace that has it, its first folder); null for a class outside them.
     */
    public function fileOf(string $class): ?string
    {
        return self::fileIn($class, $this->namespaces);
    }

    /** The file of a class of the tests, by the tests' namespaces, as `fileOf()` finds one of the code. */
    public function testFileOf(string $class): ?string
    {
        return self::fileIn($class, $this->testNamespaces);
    }

    /**
     * The tests' namespace (the first of `autoload-dev.psr-4`, `Shop\Tests\`), or null when the
     * project names none.
     */
    public function testsNamespace(): ?string
    {
        return array_key_first($this->testNamespaces);
    }

    /** @param array<string, list<string>> $namespaces */
    private static function fileIn(string $class, array $namespaces): ?string
    {
        $found = null;
        foreach ($namespaces as $prefix => $folders) {
            if (str_starts_with($class, $prefix) && ($found === null || strlen($prefix) > strlen($found))) {
                $found = $prefix;
            }
        }
        if ($found === null) {
            return null;
        }
        $folder = $namespaces[$found][0] ?? '.';
        $path = str_replace('\\', '/', substr($class, strlen($found))) . '.php';

        return $folder === '.' ? $path : "$folder/$path";
    }

    /**
     * The project's `APP_ENV`, as a Turnout application reads it, kept simple: the variable when
     * the environment has it; otherwise the last `APP_ENV=` line of `.env`, then `.env.local`;
     * `prod` when there is a `.env` that names none (the framework's default). Null when there is
     * neither: not an application with environments.
     */
    public function environment(): ?string
    {
        $set = getenv('APP_ENV');
        if (is_string($set) && $set !== '') {
            return $set;
        }
        if (!is_file("$this->root/.env")) {
            return null;
        }
        $name = self::PRODUCTION;
        foreach (["$this->root/.env", "$this->root/.env.local"] as $file) {
            try {
                $lines = is_file($file) ? explode("\n", file_get_contents($file)) : [];
            } catch (FilesystemException) {
                $lines = [];
            }
            foreach ($lines as $line) {
                if (preg_match('/^\s*(?:export\s+)?APP_ENV\s*=\s*(["\']?)([^"\'#\s]*)\1/', $line, $match) === 1) {
                    $name = ($match[2] ?? '') !== '' ? $match[2] : self::PRODUCTION;
                }
            }
        }

        return $name;
    }

    /** Whether the planner is refused here: the project runs in production. */
    public function inProduction(): bool
    {
        return $this->environment() === self::PRODUCTION;
    }
}
