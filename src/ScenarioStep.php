<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/** A line of a scenario, matched to the step definition it runs, with its values. */
final readonly class ScenarioStep
{
    /**
     * @param StepKeyword $keyword what the line is for (an `And` or a `But` takes the keyword of
     *     the step before it)
     * @param string $text the line as it is written, without its keyword
     * @param ?StepDefinition $definition the step it runs; null when no step defines it
     * @param list<string> $values each placeholder's value, in the order of the definition's
     *     placeholders
     * @param ?string $argument the table under it (its rows, as written: `| name | email |`), or
     *     its text block's text (without the `"""`); null when it has none
     */
    public function __construct(
        public StepKeyword $keyword,
        public string $text,
        public ?StepDefinition $definition,
        public array $values = [],
        public ?string $argument = null,
    ) {
    }
}
