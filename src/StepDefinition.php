<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/**
 * A step the application's tests define (a `#[Given]`, `#[When]` or `#[Then]` method of a
 * context): what `behat -dl` lists, with its pattern split into text and placeholders, so a try
 * gives each placeholder a field of its own.
 */
final readonly class StepDefinition
{
    /**
     * @param string $pattern as Behat lists it (`:name has visited :times times`, or a regex)
     * @param non-empty-list<string|Placeholder> $parts the step's line, in order: text as it is
     *     written, and the placeholders between (`[new Placeholder('name', true), ' has visited ',
     *     new Placeholder('times', true), ' times']`); a Turnip pattern's optional words and
     *     alternatives (`visit(s)`, `visit/visits`) written in one of their forms
     * @param ?StepArgument $argument what it takes on the lines under it, if anything
     * @param ?string $group the part of the tests that defines it, to group the steps by in the
     *     picker (a context's name: `Compare users`); null when the tool doesn't say
     */
    public function __construct(
        public StepKeyword $keyword,
        public string $pattern,
        public array $parts,
        public ?StepArgument $argument = null,
        public ?string $group = null,
    ) {
    }
}
