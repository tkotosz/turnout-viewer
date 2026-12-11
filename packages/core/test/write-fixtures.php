<?php

declare(strict_types=1);

// The documents the unit tests read, written from the demo application with the library: its
// pipeline (pipelines.json, by name; files relative to the demo) and the runs the tests replay
// (runs/), values kept as the framework keeps them (requests and responses as data, secrets
// masked; the demo's data is made up):
//   php packages/core/test/write-fixtures.php ../demo

use Nyholm\Psr7\Factory\Psr17Factory;
use Psr\Http\Message\ServerRequestInterface;
use Turnout\Application;
use Turnout\Console\NoInput;
use Turnout\Demo\Infrastructure\Sqlite\Database;
use Turnout\Demo\Infrastructure\Sqlite\Migrations;
use Turnout\Demo\Infrastructure\Sqlite\SqlitePasswords;
use Turnout\Demo\Infrastructure\Sqlite\SqliteUsers;
use Turnout\Demo\Presentation\Cli\Database\AddSampleUsers;
use Turnout\Http\AnswersQuestions;
use Turnout\Kernel;
use Turnout\Pipeline\AnswersBy;
use Turnout\Pipeline\Export\PipelineExport;
use Turnout\Pipeline\Trace\Recorder;
use Turnout\Trace\HttpMessages;
use Turnout\Trace\Traces;

$demo = (string) realpath($argv[1] ?? '../demo');
require "$demo/vendor/autoload.php";

$json = static fn (mixed $document): string => json_encode($document, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n";
$factory = new Psr17Factory();
// each run on the project booted afresh, as its services have it (the log working), on a database
// of its own in memory, its tables made and the sample users added (ada and alan known; the demo's
// own database is never touched), keeping no runs of its own: the recorder here records them
$boot = static function () use ($demo): Kernel {
    $pdo = Database::open(':memory:');
    new Migrations($pdo, "$demo/migrations")->run();
    new AddSampleUsers(new SqliteUsers($pdo), new SqlitePasswords($pdo))(new NoInput());

    return Kernel::boot($demo, [Traces::class => null, PDO::class => $pdo]);
};
$app = static fn () => $boot()->app();

file_put_contents(__DIR__ . '/pipelines.json', $json(['Users API' => PipelineExport::of($app()->describe(), $demo)]));
echo "pipelines.json\n";

$form = static fn (string $path, array $fields): ServerRequestInterface => $factory->createServerRequest('POST', $path)
    ->withHeader('Content-Type', 'application/x-www-form-urlencoded')
    ->withParsedBody($fields);
$importing = static fn (array $rows): ServerRequestInterface => $factory->createServerRequest('POST', '/users/import')
    ->withHeader('Authorization', 'Bearer demo-token-alan')
    ->withHeader('Content-Type', 'application/json')
    ->withBody($factory->createStream(json_encode(['rows' => $rows], JSON_THROW_ON_ERROR)));
$deleting = static fn (array $body): ServerRequestInterface => $factory->createServerRequest('POST', '/users/delete-matching')
    ->withHeader('Authorization', 'Bearer demo-token-alan')
    ->withHeader('Content-Type', 'application/json')
    ->withBody($factory->createStream(json_encode($body, JSON_THROW_ON_ERROR)));
$password = ['password' => 'correct horse', 'confirmPassword' => 'correct horse', 'terms' => 'yes'];
$runs = [
    'created' => $form('/users', ['name' => 'grace', 'email' => 'grace@example.com', ...$password]),
    'conflict' => $form('/users', ['name' => 'ada2', 'email' => 'ada@example.com', ...$password]),
    'import-invalid' => $importing([['name' => 'linus', 'email' => 'linus@example.com'], ['name' => 'y', 'email' => 'nope']]),
    'list' => $factory->createServerRequest('GET', '/users'),
    'compare-missing' => $factory->createServerRequest('GET', '/compare/ada/bob'),
    'nowhere' => $factory->createServerRequest('GET', '/nowhere'),
    // a deletion asked about (its question unanswered: 428), then confirmed by the request (200)
    'delete-asked' => $deleting(['prefix' => 'a']),
    'delete-confirmed' => $deleting(['prefix' => 'a', 'confirm' => ['ada', 'alan']]),
];
foreach ($runs as $file => $request) {
    $kernel = $boot();
    $pipeline = $kernel->app();
    // the questions its steps ask, answered from the request as the application answers them
    $application = $kernel->container()->get(Application::class);
    $answers = $application instanceof AnswersQuestions ? new AnswersBy(...$application->answers($request)) : null;
    $recorder = new Recorder($pipeline, values: true, describers: [new HttpMessages()]);
    $trace = $recorder->trace($request, $pipeline->run($request, $recorder, $answers), $request->getMethod() . ' ' . $request->getUri()->getPath());
    file_put_contents(__DIR__ . "/runs/$file.json", $json($trace));
    echo "runs/$file.json\n";
}
