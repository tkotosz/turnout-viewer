<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/**
 * Trying a scenario from the viewer: the steps the application's tests define, a scenario's steps
 * found by its title, and a try run as the tests run (Behat, on the tests' in-memory adapters),
 * giving the runs it kept. A tool that can run the application's tests implements it (the
 * framework's `turnout view`) and gives it to the `Server`; a viewer given none has no Try panel,
 * and only reads files.
 */
interface Tries
{
    /**
     * The step definitions of the application's tests (`behat -dl`), in the order Behat lists
     * them: only these can be picked in a try.
     *
     * @return list<StepDefinition>
     */
    public function steps(): array;

    /**
     * The steps of the scenario of a title, as an example run's label gives it
     * (`<Feature> › <Scenario>`; for a row of a scenario outline, its values added:
     * `Visit › A name is 1 to 50 letters (name: "")`), its Background's first, the row's values in
     * an outline's; each line matched to its definition, with its values. Null when no scenario
     * has the title.
     *
     * @return ?list<ScenarioStep>
     */
    public function scenario(string $title): ?array;

    /**
     * Runs a try: the steps of one scenario, as Gherkin (a step to a line, starting with its
     * keyword; a step's table or text block on the lines under it), without the `Feature:` and
     * `Scenario:` lines, which the implementation writes.
     */
    public function run(string $steps): TryResult;
}
