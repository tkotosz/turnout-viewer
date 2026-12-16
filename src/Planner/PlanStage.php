<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

/**
 * A stage of a plan: a class named (a step, a tee, a handler, a nested pipeline), or a construct
 * holding pipelines of its own (`choose`, `all`, `validateAll`, `each`, `validateEach`, and a
 * `tee` given a pipeline), each a `PlanPart`.
 */
final readonly class PlanStage
{
    public const array KINDS = [
        'step',
        'tee',
        'handler',
        'pipeline',
        'choose',
        'all',
        'validateAll',
        'each',
        'validateEach',
    ];

    /**
     * @param string $id the board's id for it (PHPStan's errors are shown on its chip)
     * @param value-of<self::KINDS> $kind
     * @param ?string $class the class it names (a step, a tee, a handler, a nested pipeline)
     * @param ?string $name the name it is given (`pipe($step, 'Name')`), or null
     * @param list<PlanPart> $parts a construct's pipelines
     * @param ?string $into an `all` or a `validateAll`: the class their values are made into
     */
    public function __construct(
        public string $id,
        public string $kind,
        public ?string $class,
        public ?string $name,
        public array $parts = [],
        public ?string $into = null,
    ) {
    }

    /** @throws InvalidPlan */
    public static function of(mixed $data): self
    {
        $data = Read::object($data, 'a stage');
        $id = Read::text($data, 'id', 'a stage');
        $where = "the stage $id";
        $kind = Read::text($data, 'kind', $where);
        if (!in_array($kind, self::KINDS, true)) {
            throw new InvalidPlan("$where: no kind \"$kind\"");
        }
        $class = isset($data['class']) ? Read::className($data, 'class', $where) : null;
        $parts = array_map(PlanPart::of(...), Read::list($data, 'parts', $where, optional: true));
        $into = isset($data['into']) ? Read::className($data, 'into', $where) : null;
        $name = isset($data['name']) && $data['name'] !== '' ? Read::text($data, 'name', $where) : null;
        $holds = match ($kind) {
            'step', 'handler', 'pipeline' => $class !== null && $parts === [],
            'tee' => ($class !== null) !== (count($parts) === 1),
            'choose', 'all', 'validateAll' => $class === null && $parts !== [],
            'each', 'validateEach' => $class === null && count($parts) === 1,
        };
        if (!$holds) {
            throw new InvalidPlan("$where: a $kind names a class, or holds pipelines, as it does not");
        }
        if ($into !== null && !in_array($kind, ['all', 'validateAll'], true)) {
            throw new InvalidPlan("$where: only an all or a validateAll makes its values into a class");
        }

        return new self($id, $kind, $class, $name, $parts, $into);
    }
}
