<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

/** What PHPStan said about a file written: the file (relative to the project) and line, when it says. */
final readonly class Problem
{
    public function __construct(public ?string $file, public ?int $line, public string $message)
    {
    }
}
