<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

/**
 * A pipeline a construct holds: a choice of a `choose`, a part of an `all` by its name, the
 * pipeline an `each` runs for every item. Written as `Pipeline::for(<input type>, '<name>')` and
 * its stages.
 */
final readonly class PlanPart
{
    /** @param list<PlanStage> $stages */
    public function __construct(public string $name, public string $inputType, public array $stages)
    {
    }

    /** @throws InvalidPlan */
    public static function of(mixed $data): self
    {
        $data = Read::object($data, 'a part');
        $name = Read::text($data, 'name', 'a part');
        $where = "the part $name";

        return new self(
            $name,
            Read::type($data, 'inputType', $where),
            array_map(PlanStage::of(...), Read::list($data, 'stages', $where, optional: true)),
        );
    }
}
