<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

/**
 * A plan written as code: the files, by class (relative to the project: the pipeline's first, then
 * each new component's), the tools run on them (`phpcbf`, `phpstan`: those the project has), what PHPStan
 * said, and the line each stage is written at in the pipeline's file (by the stage's id).
 */
final readonly class Generated
{
    /**
     * @param array<string, string> $files
     * @param list<string> $tools
     * @param list<Problem> $problems
     * @param array<string, int> $lines
     */
    public function __construct(public array $files, public array $tools, public array $problems, public array $lines)
    {
    }
}
