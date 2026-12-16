<?php

declare(strict_types=1);

// The router the end-to-end run starts PHP's built-in server with to try scenarios: the viewer on
// the folders given (TURNOUT_VIEWER_PATHS, and the folders of examples, TURNOUT_VIEWER_EXAMPLES, as
// bin/router.php reads them), given InMemoryTries: a few of the demo's steps, the steps of one of
// its scenarios, and a try that passes keeping the runs in the folder TURNOUT_E2E_TRIED.

use Turnout\Viewer\Folders;
use Turnout\Viewer\InMemoryTries;
use Turnout\Viewer\Placeholder;
use Turnout\Viewer\ScenarioStep;
use Turnout\Viewer\Server;
use Turnout\Viewer\StepArgument;
use Turnout\Viewer\StepDefinition;
use Turnout\Viewer\StepKeyword;

use function Safe\json_decode;

require dirname(__DIR__, 3) . '/vendor/autoload.php';

/** @return list<string> the paths a variable gives, as JSON */
$paths = static function (string $variable): array {
    $paths = json_decode((string) getenv($variable), true);

    return is_array($paths) ? array_values(array_filter($paths, is_string(...))) : [];
};
$name = new Placeholder('name', true);
$email = new Placeholder('email', true);
$password = new Placeholder('password', true);
$hasAccount = new StepDefinition(
    StepKeyword::Given,
    ':name has an account with the email :email and the password :password',
    [$name, ' has an account with the email ', $email, ' and the password ', $password],
    group: 'Users',
);
$signsUp = new StepDefinition(
    StepKeyword::When,
    ':name signs up with the email :email and the password :password',
    [$name, ' signs up with the email ', $email, ' and the password ', $password],
    group: 'Sign up',
);
$hasAccountThen = new StepDefinition(
    StepKeyword::Then,
    ':name has an account with the email :email',
    [$name, ' has an account with the email ', $email],
    group: 'Users',
);
$steps = [
    $hasAccount,
    new StepDefinition(
        StepKeyword::Given,
        'these users have accounts:',
        ['these users have accounts:'],
        StepArgument::Table,
        'Users',
    ),
    $signsUp,
    new StepDefinition(StepKeyword::When, 'someone lists the users', ['someone lists the users'], group: 'List users'),
    $hasAccountThen,
    new StepDefinition(
        StepKeyword::Then,
        '/^they see page (\d+) of (\d+): (.+)$/',
        ['they see page ', new Placeholder('1'), ' of ', new Placeholder('2'), ': ', new Placeholder('3')],
        group: 'List users',
    ),
];
$scenarios = [
    'Sign up › A new user signs up' => [
        new ScenarioStep(
            StepKeyword::Given,
            'ada has an account with the email "ada@example.com" and the password "analytical engine"',
            $hasAccount,
            ['ada', 'ada@example.com', 'analytical engine'],
        ),
        new ScenarioStep(
            StepKeyword::When,
            'grace signs up with the email "grace@example.com" and the password "correct horse"',
            $signsUp,
            ['grace', 'grace@example.com', 'correct horse'],
        ),
        new ScenarioStep(
            StepKeyword::Then,
            'grace has an account with the email "grace@example.com"',
            $hasAccountThen,
            ['grace', 'grace@example.com'],
        ),
        new ScenarioStep(StepKeyword::Then, 'grace can sign in with the password "correct horse"', null),
    ],
];
$tried = (string) getenv('TURNOUT_E2E_TRIED');
new Server(
    new Folders($paths('TURNOUT_VIEWER_PATHS'), $paths('TURNOUT_VIEWER_EXAMPLES')),
    tries: new InMemoryTries(
        $steps,
        $scenarios,
        $tried === '' ? [] : iterator_to_array(new Folders([$tried])->documents(), false),
    ),
)->serve();

return true;
