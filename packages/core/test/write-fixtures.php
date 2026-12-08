<?php

declare(strict_types=1);

// The documents the unit tests read, written from the demo application with the library: its
// pipeline (pipelines.json, by name) and the runs the tests replay (runs/), values kept (the demo's
// data is made up):
//   php packages/core/test/write-fixtures.php ../demo

use Nyholm\Psr7\Factory\Psr17Factory;
use Psr\Http\Message\ServerRequestInterface;
use Turnout\Demo\Api;
use Turnout\Demo\Users\User;
use Turnout\Demo\Users\Users;
use Turnout\Http\Respond;
use Turnout\Pipeline\Export\PipelineExport;
use Turnout\Pipeline\Trace\Recorder;

require ($argv[1] ?? '../demo') . '/vendor/autoload.php';

$json = static fn (mixed $document): string => json_encode($document, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n";
$factory = new Psr17Factory();
// each run on the same two users, the log working
$app = static fn () => Api::pipeline(new Users(['ada' => new User('ada', 'ada@example.com'), 'alan' => new User('alan', 'alan@example.org')]), new Respond($factory, $factory));

file_put_contents(__DIR__ . '/pipelines.json', $json(['Users API' => PipelineExport::of($app()->describe())]));
echo "pipelines.json\n";

$form = static fn (string $path, array $fields): ServerRequestInterface => $factory->createServerRequest('POST', $path)->withParsedBody($fields);
$importing = static fn (array $rows): ServerRequestInterface => $factory->createServerRequest('POST', '/users/import')
    ->withHeader('Content-Type', 'application/json')
    ->withBody($factory->createStream(json_encode(['rows' => $rows], JSON_THROW_ON_ERROR)));
$password = ['password' => 'correct horse', 'confirm' => 'correct horse', 'terms' => 'yes'];
$runs = [
    'created' => $form('/users', ['name' => 'grace', 'email' => 'grace@example.com', ...$password]),
    'conflict' => $form('/users', ['name' => 'ada2', 'email' => 'ada@example.com', ...$password]),
    'import-invalid' => $importing([['name' => 'linus', 'email' => 'linus@example.com'], ['name' => 'y', 'email' => 'nope']]),
    'list' => $factory->createServerRequest('GET', '/users'),
    'compare-missing' => $factory->createServerRequest('GET', '/compare/ada/bob'),
    'nowhere' => $factory->createServerRequest('GET', '/nowhere'),
];
foreach ($runs as $file => $request) {
    $users = $app();
    $recorder = new Recorder($users, values: true);
    $trace = $recorder->trace($request, $users->run($request, $recorder), $request->getMethod() . ' ' . $request->getUri()->getPath());
    file_put_contents(__DIR__ . "/runs/$file.json", $json($trace));
    echo "runs/$file.json\n";
}
