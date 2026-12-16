<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

/**
 * A plan as the planner's page sends it to be written as code: the pipeline's name, the class it
 * goes in, the type it takes, its stages, and the new components it places (classes to write).
 * Types are as written in PHP, classes by their full names.
 */
final readonly class Plan
{
    /**
     * @param list<PlanStage> $stages
     * @param list<NewComponent> $components
     */
    public function __construct(
        public string $name,
        public string $class,
        public string $inputType,
        public array $stages,
        public array $components,
    ) {
    }

    /** @throws InvalidPlan */
    public static function of(mixed $data): self
    {
        $data = Read::object($data, 'the plan');
        $class = Read::className($data, 'class', 'the plan');

        return new self(
            Read::text($data, 'name', 'the plan'),
            $class,
            Read::type($data, 'inputType', 'the plan'),
            array_map(PlanStage::of(...), Read::list($data, 'stages', 'the plan')),
            array_map(NewComponent::of(...), Read::list($data, 'components', 'the plan', optional: true)),
        );
    }

    /**
     * The classes its stages name, nested ones too, each once.
     *
     * @return list<string>
     */
    public function classesNamed(): array
    {
        $named = [];
        $walk = static function (array $stages) use (&$walk, &$named): void {
            /** @var list<PlanStage> $stages */
            foreach ($stages as $stage) {
                if ($stage->class !== null) {
                    $named[] = $stage->class;
                }
                foreach ($stage->parts as $part) {
                    $walk($part->stages);
                }
            }
        };
        $walk($this->stages);

        /** @var list<string> $named */
        return array_values(array_unique($named));
    }
}
