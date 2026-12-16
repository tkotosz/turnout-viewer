<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/** How a try went: whether it passed, what Behat said, and the runs it kept. */
final readonly class TryResult
{
    /**
     * @param bool $passed whether its scenario passed (a try with no `Then` passes when its steps
     *     ran without an error)
     * @param string $output Behat's output, as it gave it
     * @param list<Document> $documents the runs the try kept (`turnout.trace/1`), and the
     *     documents of the pipelines they ran on (`turnout.pipeline/1`)
     * @param list<StepOutcome> $steps how each step went, in the try's order; empty when the
     *     tool can't tell (the viewer then says only whether the scenario passed)
     */
    public function __construct(
        public bool $passed,
        public string $output,
        public array $documents = [],
        public array $steps = [],
    ) {
    }
}
