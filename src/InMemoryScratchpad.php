<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use Closure;

/**
 * A scratchpad running nothing, for tests and for the viewer's end-to-end run: the services files
 * given, the result given for each piece of code (by its code, its first and last spaces left
 * out), and the pieces kept in memory. A piece of code it was given no result for "throws" a
 * `LogicException` saying so.
 */
final class InMemoryScratchpad implements Scratchpad
{
    /** @var list<array{code: string, services: ?string}> */
    private array $ran = [];

    /** @var list<array{name: string, code: string, saved: int}> the one saved last first */
    private array $pieces = [];

    /** @var Closure(): int */
    private readonly Closure $clock;

    /**
     * @param list<string> $servicesFiles
     * @param array<string, ScratchResult> $results the result of each piece of code, by its code
     * @param array<array-key, string> $pieces the pieces kept at first: their code by name (a name
     *     of digits only is an int key), the one saved last first (saved at 0)
     * @param ?Closure(): int $clock the time a piece is saved at; `time()` by default
     */
    public function __construct(
        private readonly array $servicesFiles = [],
        private readonly array $results = [],
        array $pieces = [],
        ?Closure $clock = null,
    ) {
        foreach ($pieces as $name => $code) {
            $this->pieces[] = ['name' => (string) $name, 'code' => $code, 'saved' => 0];
        }
        $this->clock = $clock ?? time(...);
    }

    public function servicesFiles(): array
    {
        return $this->servicesFiles;
    }

    public function run(string $code, ?string $services): ScratchResult
    {
        $this->ran[] = ['code' => $code, 'services' => $services];

        return $this->results[trim($code)] ?? new ScratchResult(
            null,
            thrown: new Thrown('LogicException', 'InMemoryScratchpad was given no result for this code', 'scratch', 1),
        );
    }

    public function saved(): array
    {
        return array_map(
            static fn (array $piece): ScratchPiece => new ScratchPiece($piece['name'], $piece['saved']),
            $this->pieces,
        );
    }

    public function load(string $name): ?string
    {
        foreach ($this->pieces as $piece) {
            if ($piece['name'] === $name) {
                return $piece['code'];
            }
        }

        return null;
    }

    public function save(string $name, string $code): void
    {
        $others = array_filter($this->pieces, static fn (array $piece): bool => $piece['name'] !== $name);
        // spread, the others are numbered again
        $this->pieces = [['name' => $name, 'code' => $code, 'saved' => ($this->clock)()], ...$others];
    }

    /** @return list<array{code: string, services: ?string}> the pieces of code run, with their services files */
    public function ran(): array
    {
        return $this->ran;
    }
}
