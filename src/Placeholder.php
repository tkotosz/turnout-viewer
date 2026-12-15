<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/** A value in a step definition's pattern: a Turnip placeholder (`:name`), or a regex's group. */
final readonly class Placeholder
{
    /**
     * @param string $name the placeholder's name (`name` for `:name`; a group's name, or its number)
     * @param bool $turnip whether it is a Turnip placeholder: its value is written as it is when it
     *     is a word or a number, in quotes otherwise (`"ada@example.com"`); a regex group's value
     *     is written as it is (the quotes around it, if any, are part of the pattern's text)
     */
    public function __construct(
        public string $name,
        public bool $turnip = false,
    ) {
    }
}
