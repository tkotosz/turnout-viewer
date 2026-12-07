<?php

declare(strict_types=1);

// The documents the unit tests read, written from the demo application with the library: its
// pipeline (pipelines.json, by name) and the runs the tests replay (runs/), values kept (the demo's
// data is made up):
//   php packages/core/test/write-fixtures.php ../demo

use Turnout\Demo\Users\App;
use Turnout\Demo\Users\Request;
use Turnout\Demo\Users\User;
use Turnout\Demo\Users\Users;
use Turnout\Pipeline\Export\PipelineExport;
use Turnout\Pipeline\Trace\Recorder;

require ($argv[1] ?? '../demo') . '/vendor/autoload.php';

$json = static fn (mixed $document): string => json_encode($document, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n";
// each run on the same two users, the log working
$app = static fn () => App::pipeline(new Users(['ada' => new User('ada', 'ada@example.com'), 'alan' => new User('alan', 'alan@example.org')]));

file_put_contents(__DIR__ . '/pipelines.json', $json(['Users' => PipelineExport::of($app()->describe())]));
echo "pipelines.json\n";

$password = ['password' => 'correct horse', 'confirm' => 'correct horse', 'terms' => 'yes'];
$runs = [
    'created' => new Request('POST', '/users', ['name' => 'grace', 'email' => 'grace@example.com', ...$password]),
    'conflict' => new Request('POST', '/users', ['name' => 'ada2', 'email' => 'ada@example.com', ...$password]),
    'import-invalid' => new Request('POST', '/users/import', rows: [['name' => 'linus', 'email' => 'linus@example.com'], ['name' => 'y', 'email' => 'nope']]),
    'list' => new Request('GET', '/users'),
    'compare-missing' => new Request('GET', '/compare/ada/bob'),
    'nowhere' => new Request('GET', '/nowhere'),
];
foreach ($runs as $file => $request) {
    $users = $app();
    $recorder = new Recorder($users, values: true);
    $trace = $recorder->trace($request, $users->run($request, $recorder), "$request->method $request->path");
    file_put_contents(__DIR__ . "/runs/$file.json", $json($trace));
    echo "runs/$file.json\n";
}
