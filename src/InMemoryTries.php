<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use function Safe\preg_match;
use function Safe\preg_split;

/**
 * Tries without Behat, for tests and for the viewer's end-to-end run: the steps and the scenarios
 * given, and a try "run" by matching each of its lines to a step given. A try whose every line is
 * defined passes, and keeps the documents given; one with a line no step defines fails, keeping
 * nothing, and its output names the line.
 */
final class InMemoryTries implements Tries
{
    /** @var list<string> */
    private array $tried = [];

    /**
     * @param list<StepDefinition> $steps
     * @param array<string, list<ScenarioStep>> $scenarios each scenario's steps, by its title
     * @param list<Document> $documents what a try that passes keeps: runs, and their pipelines
     */
    public function __construct(
        private readonly array $steps,
        private readonly array $scenarios = [],
        private readonly array $documents = [],
    ) {
    }

    public function steps(): array
    {
        return $this->steps;
    }

    public function scenario(string $title): ?array
    {
        return $this->scenarios[$title] ?? null;
    }

    public function run(string $steps): TryResult
    {
        $this->tried[] = $steps;
        $lines = [];
        $block = false;
        foreach (preg_split('/\R/', $steps) as $line) {
            $line = trim($line);
            [$keyword, $text] = [...explode(' ', $line, 2), ''];
            if ($line === '"""') {
                $block = !$block;
            } elseif (!$block && in_array($keyword, ['Given', 'When', 'Then', 'And', 'But'], true) && $text !== '') {
                $lines[] = [$line, $text];
            }
        }
        if ($lines === []) {
            return new TryResult(false, "No steps.\n");
        }
        $undefined = [];
        foreach ($lines as [$line, $text]) {
            if (!$this->defines($text)) {
                $undefined[] = $line;
            }
        }
        // with a step undefined, nothing runs: the others are skipped
        $outcomes = array_map(
            fn (array $line): StepOutcome => match (true) {
                !$this->defines($line[1]) => StepOutcome::Undefined,
                $undefined !== [] => StepOutcome::Skipped,
                default => StepOutcome::Passed,
            },
            $lines,
        );
        $count = count($lines);
        if ($undefined !== []) {
            return new TryResult(
                false,
                "1 scenario (1 undefined)\n$count steps (" . count($undefined) . " undefined)\n\n"
                    . implode("\n", array_map(static fn (string $line): string => "undefined: $line", $undefined))
                    . "\n",
                steps: $outcomes,
            );
        }

        return new TryResult(
            true,
            "1 scenario (1 passed)\n$count steps ($count passed)\n",
            $this->documents,
            $outcomes,
        );
    }

    /** @return list<string> the tries run, as they were given */
    public function tried(): array
    {
        return $this->tried;
    }

    private function defines(string $text): bool
    {
        foreach ($this->steps as $step) {
            $pattern = '';
            foreach ($step->parts as $part) {
                $pattern .= match (true) {
                    is_string($part) => preg_quote($part, '/'),
                    $part->turnip => '(?:"[^"]*"|\'[^\']*\'|-?[\w.,]+)',
                    default => '.*?',
                };
            }
            if (preg_match("/^$pattern\$/", $text) === 1) {
                return true;
            }
        }

        return false;
    }
}
