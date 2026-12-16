<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use function Safe\preg_match;

/** A field of a new type: its name and its type, as written in PHP (`list<Shop\Domain\Item>`). */
final readonly class Field
{
    /** A field's name: a PHP variable's, without the `$`. */
    public const string NAME = '/^[A-Za-z_][A-Za-z0-9_]*$/D';

    public function __construct(public string $name, public string $type)
    {
    }

    /** @throws InvalidPlan */
    public static function of(mixed $data, string $where): self
    {
        $data = Read::object($data, "a field of $where");
        $name = Read::text($data, 'name', "a field of $where");
        if (preg_match(self::NAME, $name) !== 1 || $name === 'this') {
            throw new InvalidPlan("$where: \"$name\" is not a field's name");
        }

        return new self($name, Read::type($data, 'type', "the field $name of $where"));
    }
}
