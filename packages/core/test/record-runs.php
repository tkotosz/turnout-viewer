<?php

declare(strict_types=1);

// The runs the unit tests replay, recorded by the library from its example application, values
// kept (the example's data is made up):
//   php packages/core/test/record-runs.php ../pipeline

use Pipeline\Examples\Users\App;
use Pipeline\Examples\Users\Request;
use Pipeline\Examples\Users\User;
use Pipeline\Examples\Users\Users;
use Pipeline\Trace\Keep;
use Pipeline\Trace\Traces;

require ($argv[1] ?? '../pipeline') . '/vendor/autoload.php';

$folder = sys_get_temp_dir() . '/viewer-fixture-runs-' . getmypid();
$traces = new Traces($folder, Keep::Every, values: true);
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
    // each run on the same two users, the log working
    $app = App::pipeline(new Users(['ada' => new User('ada', 'ada@example.com'), 'alan' => new User('alan', 'alan@example.org')]));
    $traces->run('Users', $app, $request, "$request->method $request->path");
    $id = $traces->runs('Users')[0]['id'];
    copy("$folder/users/$id.json", __DIR__ . "/runs/$file.json");
    echo "runs/$file.json\n";
}
array_map(unlink(...), glob("$folder/users/*.json") ?: []);
rmdir("$folder/users");
rmdir($folder);
