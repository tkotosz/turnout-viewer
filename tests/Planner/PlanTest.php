<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Planner\InvalidPlan;
use Turnout\Viewer\Planner\NewComponent;
use Turnout\Viewer\Planner\Plan;
use Turnout\Viewer\Planner\PlanPart;
use Turnout\Viewer\Planner\PlanStage;

final class PlanTest extends TestCase
{
    public function testReadsAPlanAsThePageSendsIt(): void
    {
        $plan = Plan::of([
            'name' => 'Place order',
            'class' => '\\Shop\\PlaceOrder',
            'inputType' => ' list<Shop\\Order> ',
            'stages' => [
                ['id' => 's1', 'kind' => 'step', 'class' => 'Shop\\Check', 'name' => ''],
                [
                    'id' => 's2',
                    'kind' => 'all',
                    'name' => 'Both',
                    'into' => 'Shop\\Both',
                    'parts' => [['name' => 'one', 'inputType' => 'string', 'stages' => [
                        ['id' => 's3', 'kind' => 'pipeline', 'class' => 'Shop\\Make'],
                    ]], ['name' => 'two', 'inputType' => 'int']],
                ],
                ['id' => 's4', 'kind' => 'tee', 'parts' => [['name' => 'log', 'inputType' => 'string']]],
            ],
            'components' => [
                [
                    'class' => 'Shop\\Check',
                    'kind' => 'step',
                    'inputType' => 'Shop\\Order',
                    'value' => ['Shop\\Order'],
                    'errors' => ['Shop\\Lost'],
                    'noThrow' => true,
                ],
                ['class' => 'Shop\\Log', 'kind' => 'tee', 'inputType' => 'string'],
            ],
        ]);

        self::assertEquals(
            new Plan('Place order', 'Shop\\PlaceOrder', 'list<Shop\\Order>', [
                new PlanStage('s1', 'step', 'Shop\\Check', null),
                new PlanStage('s2', 'all', null, 'Both', [
                    new PlanPart('one', 'string', [new PlanStage('s3', 'pipeline', 'Shop\\Make', null)]),
                    new PlanPart('two', 'int', []),
                ], 'Shop\\Both'),
                new PlanStage('s4', 'tee', null, null, [new PlanPart('log', 'string', [])]),
            ], [
                new NewComponent('Shop\\Check', 'step', 'Shop\\Order', ['Shop\\Order'], ['Shop\\Lost'], true),
                new NewComponent('Shop\\Log', 'tee', 'string', [], [], false),
            ]),
            $plan,
        );
        self::assertSame(['Shop\\Check', 'Shop\\Make'], $plan->classesNamed());
    }

    public function testReadsAPlanOfNoNewComponents(): void
    {
        $plan = Plan::of(['name' => 'P', 'class' => 'Shop\\P', 'inputType' => 'string', 'stages' => []]);

        self::assertSame([], $plan->components);
    }

    /** @return iterable<string, array{mixed, string}> */
    public static function wrong(): iterable
    {
        $plan = ['name' => 'P', 'class' => 'Shop\\P', 'inputType' => 'string', 'stages' => []];
        $stage = ['id' => 's1', 'kind' => 'step', 'class' => 'Shop\\S'];
        $part = ['name' => 'p', 'inputType' => 'string', 'stages' => []];
        $component = ['class' => 'Shop\\C', 'kind' => 'step', 'inputType' => 'string'];
        $staged = static fn (array $stage): array => [...$plan, 'stages' => [$stage]];

        yield 'not an object' => [['a', 'b'], 'the plan is not an object'];
        yield 'no name' => [[...$plan, 'name' => ' '], 'the plan: no name'];
        yield 'a class that is no class name' => [
            [...$plan, 'class' => 'Shop\\'],
            'the plan: class is not a class\'s name: "Shop\\"',
        ];
        yield 'a type ending a comment' => [
            [...$plan, 'inputType' => 'int */'],
            'the plan: inputType is not a type: "int */"',
        ];
        yield 'no stages' => [[...$plan, 'stages' => 'none'], 'the plan: no list stages'];
        yield 'stages left out' => [
            ['name' => 'P', 'class' => 'Shop\\P', 'inputType' => 'string'],
            'the plan: no list stages',
        ];
        yield 'a stage of no kind' => [$staged([...$stage, 'kind' => 'pipe']), 'the stage s1: no kind "pipe"'];
        yield 'a step holding pipelines' => [
            $staged([...$stage, 'parts' => [$part]]),
            'the stage s1: a step names a class, or holds pipelines, as it does not',
        ];
        yield 'a choose naming a class' => [
            $staged([...$stage, 'kind' => 'choose', 'parts' => [$part]]),
            'the stage s1: a choose names a class, or holds pipelines, as it does not',
        ];
        yield 'a choose of nothing' => [
            $staged(['id' => 's1', 'kind' => 'choose', 'parts' => []]),
            'the stage s1: a choose names a class, or holds pipelines, as it does not',
        ];
        yield 'a handler holding pipelines' => [
            $staged([...$stage, 'kind' => 'handler', 'parts' => [$part]]),
            'the stage s1: a handler names a class, or holds pipelines, as it does not',
        ];
        yield 'a validateAll naming a class' => [
            $staged([...$stage, 'kind' => 'validateAll', 'parts' => [$part]]),
            'the stage s1: a validateAll names a class, or holds pipelines, as it does not',
        ];
        yield 'a validateEach of two' => [
            $staged(['id' => 's1', 'kind' => 'validateEach', 'parts' => [$part, $part]]),
            'the stage s1: a validateEach names a class, or holds pipelines, as it does not',
        ];
        yield 'an each naming a class' => [
            $staged([...$stage, 'kind' => 'each', 'parts' => [$part]]),
            'the stage s1: a each names a class, or holds pipelines, as it does not',
        ];
        yield 'an each of two' => [
            $staged(['id' => 's1', 'kind' => 'each', 'parts' => [$part, $part]]),
            'the stage s1: a each names a class, or holds pipelines, as it does not',
        ];
        yield 'a tee naming a class and holding a pipeline' => [
            $staged([...$stage, 'kind' => 'tee', 'parts' => [$part]]),
            'the stage s1: a tee names a class, or holds pipelines, as it does not',
        ];
        yield 'into on a choose' => [
            $staged(['id' => 's1', 'kind' => 'choose', 'parts' => [$part], 'into' => 'Shop\\X']),
            'the stage s1: only an all or a validateAll makes its values into a class',
        ];
        yield 'a part of no type' => [
            $staged(['id' => 's1', 'kind' => 'each', 'parts' => [['name' => 'p']]]),
            'the part p: no inputType',
        ];
        yield 'a new component of another kind' => [
            [...$plan, 'components' => [[...$component, 'kind' => 'pipeline']]],
            'the new component Shop\\C: a new component is a step, a tee or a handler, not "pipeline"',
        ];
        yield 'a new component giving no type' => [
            [...$plan, 'components' => [[...$component, 'value' => [7]]]],
            'the new component Shop\\C: no type',
        ];
    }

    #[DataProvider('wrong')]
    public function testSaysWhatIsWrongWithAPlan(mixed $data, string $why): void
    {
        $this->expectExceptionObject(new InvalidPlan($why));

        Plan::of($data);
    }
}
