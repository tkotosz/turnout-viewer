<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Document;
use Turnout\Viewer\InMemoryTries;
use Turnout\Viewer\Placeholder;
use Turnout\Viewer\ScenarioStep;
use Turnout\Viewer\StepArgument;
use Turnout\Viewer\StepDefinition;
use Turnout\Viewer\StepKeyword;
use Turnout\Viewer\StepOutcome;
use Turnout\Viewer\TryResult;

final class InMemoryTriesTest extends TestCase
{
    public function testGivesTheStepsAndTheScenariosGiven(): void
    {
        $steps = self::steps();
        $scenario = [new ScenarioStep(StepKeyword::When, 'ada visits', $steps[1], ['ada'])];
        $tries = new InMemoryTries($steps, ['Visit › A visit is counted' => $scenario]);

        self::assertSame($steps, $tries->steps());
        self::assertSame($scenario, $tries->scenario('Visit › A visit is counted'));
        self::assertNull($tries->scenario('Visit › Nothing'));
    }

    public function testATryWhoseEveryLineIsDefinedPassesAndKeepsTheDocumentsGiven(): void
    {
        $kept = [new Document('/r/1.json', 0, Given::trace('20261208-000001-000000-aaaa', 'Visit', 'v1'))];
        $tries = new InMemoryTries(self::steps(), [], $kept);
        // a text block's lines are not steps, even when they read like one
        $steps = "Given \"ada lovelace\" has visited 2 times\nAnd bob has visited -1 times\nWhen 'ada' visits\n"
            . "Then the visits are:\n  | name | visits |\n  | ada  | 3      |\n"
            . "When someone writes:\n  \"\"\"\nGiven nothing\n  \"\"\"";

        self::assertEquals(
            new TryResult(
                true,
                "1 scenario (1 passed)\n5 steps (5 passed)\n",
                $kept,
                array_fill(0, 5, StepOutcome::Passed),
            ),
            $tries->run($steps),
        );
        self::assertSame([$steps], $tries->tried());
    }

    public function testATryWithALineNoStepDefinesFailsKeepingNothing(): void
    {
        $kept = [new Document('/r/1.json', 0, Given::trace('20261208-000001-000000-aaaa', 'Visit', 'v1'))];
        $tries = new InMemoryTries(self::steps(), [], $kept);

        self::assertEquals(
            new TryResult(
                false,
                "1 scenario (1 undefined)\n4 steps (2 undefined)\n\n"
                    . "undefined: Given ada has visited 2 or 3 times\nundefined: When ada leaves\n",
                steps: [StepOutcome::Undefined, StepOutcome::Skipped, StepOutcome::Undefined, StepOutcome::Skipped],
            ),
            $tries->run(
                "Given ada has visited 2 or 3 times\nGiven ada has visited 1 times\nWhen ada leaves\nWhen ada visits",
            ),
        );
        self::assertFalse($tries->run("When ada visits twice")->passed);
        self::assertFalse($tries->run("When someone ada visits")->passed);
    }

    public function testATryWithNoStepsFails(): void
    {
        $tries = new InMemoryTries(self::steps());

        self::assertEquals(new TryResult(false, "No steps.\n"), $tries->run("\n  | a |\nGiven\nVisit"));
        self::assertSame(["\n  | a |\nGiven\nVisit"], $tries->tried());
    }

    /** @return list<StepDefinition> */
    private static function steps(): array
    {
        return [
            new StepDefinition(
                StepKeyword::Given,
                ':name has visited :times times',
                [new Placeholder('name', true), ' has visited ', new Placeholder('times', true), ' times'],
            ),
            new StepDefinition(StepKeyword::When, ':name visits', [new Placeholder('name', true), ' visits']),
            new StepDefinition(StepKeyword::Then, 'the visits are:', ['the visits are:'], StepArgument::Table),
            new StepDefinition(
                StepKeyword::When,
                '/^someone (writes):$/',
                ['someone ', new Placeholder('1'), ':'],
                StepArgument::Text,
            ),
        ];
    }
}
