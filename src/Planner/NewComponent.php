<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

/**
 * A component a plan adds: a class to write, of its kind (a step, a tee, a handler), with the type
 * it takes, the value it gives, the domain errors it gives, and whether it is marked `#[NoThrow]`.
 */
final readonly class NewComponent
{
    public const array KINDS = ['step', 'tee', 'handler'];

    /**
     * @param value-of<self::KINDS> $kind
     * @param list<string> $value
     * @param list<string> $errors
     */
    public function __construct(
        public string $class,
        public string $kind,
        public string $inputType,
        public array $value,
        public array $errors,
        public bool $noThrow,
    ) {
    }

    /** @throws InvalidPlan */
    public static function of(mixed $data): self
    {
        $data = Read::object($data, 'a new component');
        $class = Read::className($data, 'class', 'a new component');
        $where = "the new component $class";
        $kind = Read::text($data, 'kind', $where);
        if (!in_array($kind, self::KINDS, true)) {
            throw new InvalidPlan("$where: a new component is a step, a tee or a handler, not \"$kind\"");
        }
        $types = static fn (string $key): array => array_map(
            static fn (mixed $type): string => Read::type(['type' => $type], 'type', $where),
            Read::list($data, $key, $where, optional: true),
        );

        return new self(
            $class,
            $kind,
            Read::type($data, 'inputType', $where),
            $types('value'),
            $types('errors'),
            ($data['noThrow'] ?? false) === true,
        );
    }
}
