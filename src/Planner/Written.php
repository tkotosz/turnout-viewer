<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

/** A class written as PHP: its code, and where each stage of a plan is in it (by the stage's id: its line). */
final readonly class Written
{
    /** @param array<string, int> $lines */
    public function __construct(public string $code, public array $lines = [])
    {
    }
}
