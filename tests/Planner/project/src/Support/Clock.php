<?php

declare(strict_types=1);

namespace Shop\Support;

/** The time now: no __invoke(), so not a part to plan with. */
final readonly class Clock
{
    public function now(): int
    {
        return time();
    }
}
