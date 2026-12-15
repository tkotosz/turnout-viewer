<?php

declare(strict_types=1);

// The router the end-to-end run starts PHP's built-in server with to use the scratchpad: the
// viewer on the folders given (TURNOUT_VIEWER_PATHS, as bin/router.php reads them), given
// InMemoryScratchpad: two services files, a piece of code giving a value (dumped as the framework
// dumps it, with var-dumper's HtmlDumper), what it printed and the runs in the folder
// TURNOUT_E2E_KEPT, one throwing; and the pieces saved in the file TURNOUT_E2E_PIECES (PHP's
// built-in server keeps nothing from one request to the next).

use Symfony\Component\VarDumper\Cloner\VarCloner;
use Symfony\Component\VarDumper\Dumper\HtmlDumper;
use Turnout\Viewer\Folders;
use Turnout\Viewer\InMemoryScratchpad;
use Turnout\Viewer\Scratchpad;
use Turnout\Viewer\ScratchResult;
use Turnout\Viewer\Server;
use Turnout\Viewer\Thrown;

use function Safe\file_get_contents;
use function Safe\file_put_contents;
use function Safe\json_decode;
use function Safe\json_encode;

require dirname(__DIR__, 3) . '/vendor/autoload.php';

/** @return list<string> the paths a variable gives, as JSON */
$paths = static function (string $variable): array {
    $paths = json_decode((string) getenv($variable), true);

    return is_array($paths) ? array_values(array_filter($paths, is_string(...))) : [];
};
$kept = (string) getenv('TURNOUT_E2E_KEPT');
$grace = (object) [
    'id' => '0b9c5f1e-7a52-4d0c-9a51-2f4d1c3e8b77',
    'name' => 'grace',
    'email' => 'grace@example.com',
    'roles' => ['member', ['since' => '2026-12-16', 'by' => 'ada']],
];
$pieces = (string) getenv('TURNOUT_E2E_PIECES');
$saved = is_file($pieces) ? json_decode(file_get_contents($pieces), true) : [];
$fake = new InMemoryScratchpad(
    ['tests/services.php', 'config/services.demo-data.php'],
    [
        '$pipelines->run(SignUpCommand::class, $grace)' => new ScratchResult(
            new HtmlDumper()->dump(new VarCloner()->cloneVar($grace), true),
            "signed up grace\n",
            null,
            $kept === '' ? [] : iterator_to_array(new Folders([$kept])->documents(), false),
        ),
        'nope()' => new ScratchResult(null, '', new Thrown('Error', 'Call to undefined function nope()', 'scratch', 1)),
    ],
    is_array($saved) ? array_filter($saved, is_string(...)) : [],
);
// the fake, its pieces written to the file when one is saved
$scratchpad = new class ($fake, $pieces) implements Scratchpad {
    public function __construct(private InMemoryScratchpad $fake, private string $file)
    {
    }

    public function servicesFiles(): array
    {
        return $this->fake->servicesFiles();
    }

    public function run(string $code, ?string $services): ScratchResult
    {
        return $this->fake->run($code, $services);
    }

    public function saved(): array
    {
        return $this->fake->saved();
    }

    public function load(string $name): ?string
    {
        return $this->fake->load($name);
    }

    public function save(string $name, string $code): void
    {
        $this->fake->save($name, $code);
        $pieces = [];
        foreach ($this->fake->saved() as $piece) {
            $pieces[$piece->name] = $this->fake->load($piece->name);
        }
        file_put_contents($this->file, json_encode($pieces));
    }
};
new Server(new Folders($paths('TURNOUT_VIEWER_PATHS')), scratchpad: $scratchpad)->serve();

return true;
