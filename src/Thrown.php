<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/** What a piece of code run in the scratchpad threw: the exception's class, its message, and where. */
final readonly class Thrown
{
    /**
     * @param string $class the exception's class, by its full name
     * @param string $file where it was thrown, as the implementation names it (relative to the
     *     project, or the piece of code itself)
     */
    public function __construct(
        public string $class,
        public string $message,
        public string $file,
        public int $line,
    ) {
    }
}
