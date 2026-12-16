<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

/**
 * A type a plan adds: a class to write, a data class or a domain error, made of its fields (in
 * order; none: no constructor).
 */
final readonly class NewType
{
    public const array KINDS = ['data', 'error'];

    /**
     * @param value-of<self::KINDS> $kind
     * @param list<Field> $fields
     */
    public function __construct(public string $class, public string $kind, public array $fields)
    {
    }

    /** @throws InvalidPlan */
    public static function of(mixed $data): self
    {
        $data = Read::object($data, 'a new type');
        $class = Read::className($data, 'class', 'a new type');
        $where = "the new type $class";
        $kind = Read::text($data, 'kind', $where);
        if (!in_array($kind, self::KINDS, true)) {
            throw new InvalidPlan("$where: a new type is a data class or a domain error, not \"$kind\"");
        }
        $fields = array_map(
            static fn (mixed $field): Field => Field::of($field, $where),
            Read::list($data, 'fields', $where, optional: true),
        );
        $names = array_map(static fn (Field $field): string => $field->name, $fields);
        if (count($names) !== count(array_unique($names))) {
            throw new InvalidPlan("$where: two fields have the same name");
        }

        return new self($class, $kind, $fields);
    }

    /** Whether it is a domain error (it implements `DomainError`). */
    public function isError(): bool
    {
        return $this->kind === 'error';
    }
}
