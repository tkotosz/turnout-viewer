<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

/** Lines of code being written, one after the other; the last one can still be added to. */
final class Lines
{
    /** @var list<string> */
    private array $lines = [];

    /** Adds a line; its index (from 0). */
    public function add(string $line): int
    {
        $this->lines[] = $line;

        return count($this->lines) - 1;
    }

    /** Adds to the end of the last line (`,`, `;`). */
    public function end(string $text): void
    {
        $last = array_pop($this->lines);
        if ($last !== null) {
            $this->lines[] = $last . $text;
        }
    }

    /** Puts text in a line after its indentation (`'name' => ` before a part). */
    public function insert(int $index, string $text): void
    {
        $this->lines = array_map(
            static function (int $at, string $line) use ($index, $text): string {
                $indent = strlen($line) - strlen(ltrim($line));

                return $at === $index ? substr($line, 0, $indent) . $text . substr($line, $indent) : $line;
            },
            array_keys($this->lines),
            $this->lines,
        );
    }

    /** @return list<string> */
    public function all(): array
    {
        return $this->lines;
    }
}
