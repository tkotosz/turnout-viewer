<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/** A piece of code kept by the scratchpad: its name, and when it was saved. */
final readonly class ScratchPiece
{
    /** @param int $saved when it was saved last (a Unix time) */
    public function __construct(
        public string $name,
        public int $saved,
    ) {
    }
}
