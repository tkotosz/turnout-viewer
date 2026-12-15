<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use PHPUnit\Framework\TestCase;
use RuntimeException;
use stdClass;
use Turnout\Viewer\Answer;
use Turnout\Viewer\Document;
use Turnout\Viewer\Documents;
use Turnout\Viewer\InMemoryScratchpad;
use Turnout\Viewer\InMemoryTries;
use Turnout\Viewer\Placeholder;
use Turnout\Viewer\ScenarioStep;
use Turnout\Viewer\Scratchpad;
use Turnout\Viewer\ScratchResult;
use Turnout\Viewer\Server;
use Turnout\Viewer\StepArgument;
use Turnout\Viewer\StepDefinition;
use Turnout\Viewer\StepKeyword;
use Turnout\Viewer\Thrown;
use Turnout\Viewer\Tries;
use Turnout\Viewer\TryResult;

use function Safe\file_get_contents;
use function Safe\file_put_contents;
use function Safe\json_decode;
use function Safe\json_encode;
use function Safe\mkdir;
use function Safe\tempnam;
use function Safe\unlink;

final class ServerTest extends TestCase
{
    private const string USERS = '0123456789ab';

    /** A request of the viewer's own page, on 127.0.0.1. */
    private const array LOCAL = ['host' => '127.0.0.1:8070'];

    /** A POST of the viewer's own page, with a JSON body. */
    private const array POSTED = [
        'host' => '127.0.0.1:8070',
        'origin' => 'http://127.0.0.1:8070',
        'content-type' => 'application/json',
    ];

    private string $dist;

    private string $terminal;

    protected function setUp(): void
    {
        $this->dist = tempnam(sys_get_temp_dir(), 'turnout-viewer-dist-');
        unlink($this->dist);
        mkdir("$this->dist/assets", recursive: true);
        file_put_contents("$this->dist/index.html", '<!doctype html><title>viewer</title>');
        file_put_contents("$this->dist/assets/app.js", 'console.log(1);');
        file_put_contents("$this->dist/assets/app.css", 'body {}');
        file_put_contents("$this->dist/assets/app.map", '{}');
        file_put_contents("$this->dist-secret.txt", 'outside');
        $this->terminal = "$this->dist-terminal.txt";
        file_put_contents($this->terminal, '');
    }

    protected function tearDown(): void
    {
        Given::remove($this->dist);
        Given::remove("$this->dist-secret.txt");
        Given::remove($this->terminal);
    }

    public function testServesTheBuildsFilesAndTheViewerForEveryOtherAddress(): void
    {
        $server = new Server(new Given([]), dist: $this->dist);

        self::assertEquals(
            new Answer(200, 'text/javascript', 'console.log(1);'),
            $server->answer('/assets/app.js', []),
        );
        self::assertEquals(new Answer(200, 'text/css', 'body {}'), $server->answer('/assets/app.css', []));
        self::assertEquals(new Answer(200, 'application/octet-stream', '{}'), $server->answer('/assets/app.map', []));
        $viewer = new Answer(200, 'text/html', '<!doctype html><title>viewer</title>');
        self::assertEquals($viewer, $server->answer('/', []));
        self::assertEquals($viewer, $server->answer('/Users API/choose-the-endpoint', []));
        self::assertEquals($viewer, $server->answer('/assets', []));
        self::assertEquals($viewer, $server->answer('/../' . basename($this->dist) . '-secret.txt', []));
        self::assertEquals($viewer, $server->answer("/assets/app.js\0.png", []));
    }

    public function testServesThisPackagesBuildByDefault(): void
    {
        $answer = new Server(new Given([]))->answer('/', []);
        $slashed = new Server(new Given([]), dist: "$this->dist/")->answer('/assets/app.js', []);

        self::assertSame('console.log(1);', $slashed->body);

        self::assertSame(200, $answer->status);
        self::assertStringContainsString('<div id="root">', $answer->body);
    }

    public function testSaysWhenTheViewerIsNotBuilt(): void
    {
        self::assertEquals(
            new Answer(503, 'text/plain', "The viewer is not built: npm run build\n"),
            new Server(new Given([]), dist: "$this->dist/nowhere")->answer('/', []),
        );
    }

    public function testGivesTheEditorsAddress(): void
    {
        self::assertSame(['link' => null], self::json(new Server(new Given([]))->answer('/api/editor', [])));
        self::assertSame(
            ['link' => 'zed://file/work/app/{file}:{line}'],
            self::json(new Server(new Given([]), 'zed://file/work/app/{file}:{line}')->answer('/api/editor', [])),
        );
    }

    public function testGivesThePipelinesTheirVersionsAndTheirRuns(): void
    {
        $server = self::server();

        self::assertSame(['Users API'], self::json($server->answer('/api/pipelines', [])));
        $newest = $server->answer('/api/pipeline', ['name' => 'Users API']);
        self::assertSame(self::USERS, self::field($newest, 'version'));
        $earlier = $server->answer('/api/pipeline', ['name' => 'Users API', 'version' => 'aaaaaaaaaaaa']);
        self::assertSame('aaaaaaaaaaaa', self::field($earlier, 'version'));
        $runs = self::json($server->answer('/api/runs', ['name' => 'Users API']));
        self::assertIsArray($runs);
        self::assertCount(1, $runs);
        $run = $server->answer('/api/run', ['name' => 'Users API', 'id' => '20261208-000001-000000-aaaa']);
        self::assertSame(200, $run->status);
        self::assertSame('20261208-000001-000000-aaaa', self::field($run, 'id'));
        self::assertSame([], self::json($server->answer('/api/runs', ['name' => 'Nothing'])));
    }

    public function testGivesADocumentAsItWasWritten(): void
    {
        $pipeline = Given::fixture('pipelines.json')->{'Users API'};
        self::assertIsObject($pipeline);
        $server = new Server(new Given([new Document('/p.json', 0, $pipeline)]));

        self::assertJsonStringEqualsJsonString(
            json_encode($pipeline),
            $server->answer('/api/pipeline', ['name' => 'Users API'])->body,
        );
        self::assertStringNotContainsString('\/', $server->answer('/api/pipeline', ['name' => 'Users API'])->body);
    }

    public function testSaysWhatItDoesNotHave(): void
    {
        $server = self::server();

        self::assertEquals(
            Answer::json(404, ['error' => 'no pipeline Orders']),
            $server->answer('/api/pipeline', ['name' => 'Orders']),
        );
        self::assertEquals(
            Answer::json(404, ['error' => 'no version ffffffffffff of Users API']),
            $server->answer('/api/pipeline', ['name' => 'Users API', 'version' => 'ffffffffffff']),
        );
        self::assertEquals(
            Answer::json(404, ['error' => 'no such run']),
            $server->answer('/api/run', ['name' => 'Users API', 'id' => 'nope']),
        );
        self::assertEquals(Answer::json(404, ['error' => 'no /api/teams']), $server->answer('/api/teams', []));
        self::assertEquals(
            Answer::json(404, ['error' => 'no pipeline ']),
            $server->answer('/api/pipeline', ['name' => ['Users API']]),
        );
    }

    public function testRefusesADocumentItsSchemaDoesNotAccept(): void
    {
        $run = Given::fixture('runs/created.json');
        $run->outcome = 'maybe';
        $server = new Server(new Given([new Document('/r.json', 0, $run)]), terminal: $this->terminal);
        $name = is_string($run->pipeline) ? $run->pipeline : '';
        $id = is_string($run->id) ? $run->id : '';

        self::assertCount(1, (array) self::json($server->answer('/api/runs', ['name' => $name])));
        self::assertEquals(
            Answer::json(422, [
                'error' => 'not a valid turnout.trace/1 document: /outcome The data should match one item from enum',
            ]),
            $server->answer('/api/run', ['name' => $name, 'id' => $id]),
        );
        self::assertSame(
            "not a valid turnout.trace/1 document: /outcome The data should match one item from enum\n",
            file_get_contents($this->terminal),
        );
    }

    public function testTellsTheTerminalWhatItSkippedWhenThePipelinesAreListed(): void
    {
        $server = new Server(
            new Given([
                new Document('/x/settings.json', 0, Given::object(['hello' => 1])),
                new Document('/p.json', 0, Given::pipeline('Words', 'v1')),
            ]),
            terminal: $this->terminal,
        );

        $server->answer('/api/runs', ['name' => 'Words']);
        self::assertSame('', file_get_contents($this->terminal));
        self::assertSame(['Words'], self::json($server->answer('/api/pipelines', [])));
        self::assertSame(
            "skipped /x/settings.json: not a Turnout document (no format)\n",
            file_get_contents($this->terminal),
        );
    }

    public function testSaysWhatWentWrongReadingTheDocuments(): void
    {
        $failing = new class implements Documents {
            public function documents(): iterable
            {
                throw new RuntimeException('the disk is gone');
            }
        };

        self::assertEquals(
            Answer::json(500, ['error' => 'the disk is gone']),
            new Server($failing)->answer('/api/pipelines', []),
        );
    }

    public function testHasNoTriesWhenStartedWithout(): void
    {
        $server = new Server(new Given([]));
        $none = Answer::json(404, ['error' => 'no tries: this viewer was started without them']);

        self::assertEquals($none, $server->answer('/api/try/steps', []));
        self::assertEquals($none, $server->answer('/api/try/scenario', ['title' => 'Visit › Counted']));
        self::assertEquals($none, $server->answer('/api/try', [], 'POST', 'When ada visits'));
    }

    public function testGivesTheStepsATryPicksFrom(): void
    {
        $server = new Server(new Given([]), tries: new InMemoryTries(self::steps()));

        self::assertSame(
            [
                [
                    'keyword' => 'Given',
                    'pattern' => ':name has visited :times times',
                    'parts' => [
                        ['placeholder' => 'name', 'turnip' => true],
                        ['text' => ' has visited '],
                        ['placeholder' => 'times', 'turnip' => true],
                        ['text' => ' times'],
                    ],
                    'argument' => null,
                ],
                [
                    'keyword' => 'Then',
                    'pattern' => '/^the visits of (\w+) are:$/',
                    'parts' => [
                        ['text' => 'the visits of '],
                        ['placeholder' => '1', 'turnip' => false],
                        ['text' => ' are:'],
                    ],
                    'argument' => 'table',
                ],
            ],
            self::json($server->answer('/api/try/steps', [])),
        );
    }

    public function testGivesTheStepsOfAScenarioByItsTitle(): void
    {
        [$visited, $visits] = self::steps();
        $server = new Server(new Given([]), tries: new InMemoryTries(self::steps(), [
            'Visit › Counted (name: "ada")' => [
                new ScenarioStep(StepKeyword::Given, 'ada has visited 2 times', $visited, ['ada', '2']),
                new ScenarioStep(StepKeyword::When, 'ada leaves', null),
                new ScenarioStep(StepKeyword::Then, 'the visits of ada are:', $visits, ['ada'], "| 3 |\n| 4 |"),
            ],
        ]));

        $definitions = self::json($server->answer('/api/try/steps', []));
        self::assertIsArray($definitions);
        self::assertSame(
            [
                [
                    'keyword' => 'Given',
                    'text' => 'ada has visited 2 times',
                    'definition' => $definitions[0],
                    'values' => ['ada', '2'],
                    'argument' => null,
                ],
                ['keyword' => 'When', 'text' => 'ada leaves', 'definition' => null, 'values' => [], 'argument' => null],
                [
                    'keyword' => 'Then',
                    'text' => 'the visits of ada are:',
                    'definition' => $definitions[1],
                    'values' => ['ada'],
                    'argument' => "| 3 |\n| 4 |",
                ],
            ],
            self::json($server->answer('/api/try/scenario', ['title' => 'Visit › Counted (name: "ada")'])),
        );
        self::assertEquals(
            Answer::json(404, ['error' => 'no scenario titled "Visit › Nothing"']),
            $server->answer('/api/try/scenario', ['title' => 'Visit › Nothing']),
        );
        self::assertEquals(
            Answer::json(404, ['error' => 'no scenario titled ""']),
            $server->answer('/api/try/scenario', ['title' => ['Visit › Counted (name: "ada")']]),
        );
    }

    public function testRunsATryGivingItsRunsInTheOrderTheyRanAndThePipelinesTheyRanOn(): void
    {
        $pipeline = Given::fixture('pipelines.json')->{'Users API'};
        self::assertInstanceOf(stdClass::class, $pipeline);
        $created = Given::fixture('runs/created.json');
        $conflict = Given::fixture('runs/conflict.json');
        $broken = Given::fixture('runs/list.json');
        $broken->outcome = 'maybe';
        // a run of a pipeline the try did not give
        $elsewhere = clone $created;
        $elsewhere->id = '20261211-231909-000000-ffff';
        $elsewhere->pipeline = 'Orders';
        $tries = new InMemoryTries(self::steps(), [], [
            new Document('/t/conflict.json', 0, $conflict),
            new Document('/t/_pipelines/users.json', 0, $pipeline),
            new Document('/t/created.json', 0, $created),
            new Document('/t/list.json', 0, $broken),
            new Document('/t/orders.json', 0, $elsewhere),
            new Document('/t/notes.json', 0, Given::object(['hello' => 1])),
        ]);
        $server = new Server(new Given([]), terminal: $this->terminal, tries: $tries);

        $answer = $server->answer('/api/try', [], 'POST', 'Given ada has visited 2 times');

        self::assertSame(['Given ada has visited 2 times'], $tries->tried());
        self::assertSame(200, $answer->status);
        self::assertJsonStringEqualsJsonString(
            json_encode([
                'passed' => true,
                'output' => "1 scenario (1 passed)\n1 steps (1 passed)\n",
                'runs' => [$created, $conflict, $elsewhere],
                'pipelines' => [$pipeline],
            ]),
            $answer->body,
        );
        self::assertSame(
            "skipped /t/notes.json: not a Turnout document (no format)\n"
                . "not a valid turnout.trace/1 document: /outcome The data should match one item from enum\n",
            file_get_contents($this->terminal),
        );
    }

    public function testLeavesOutAPipelineOfATryItsSchemaDoesNotAccept(): void
    {
        $pipeline = Given::fixture('pipelines.json')->{'Users API'};
        self::assertInstanceOf(stdClass::class, $pipeline);
        $pipeline->broken = 'sometimes';
        $tries = new InMemoryTries(self::steps(), [], [
            new Document('/t/_pipelines/users.json', 0, $pipeline),
            new Document('/t/created.json', 0, Given::fixture('runs/created.json')),
        ]);
        $server = new Server(new Given([]), terminal: $this->terminal, tries: $tries);

        $answer = self::json($server->answer('/api/try', [], 'POST', 'Given ada has visited 2 times'));

        self::assertIsArray($answer);
        self::assertIsArray($answer['runs']);
        self::assertCount(1, $answer['runs']);
        self::assertSame([], $answer['pipelines']);
        self::assertStringStartsWith(
            'not a valid turnout.pipeline/1 document: /broken',
            file_get_contents($this->terminal),
        );
    }

    public function testATryThatFailsSaysSo(): void
    {
        $server = new Server(new Given([]), tries: new InMemoryTries(self::steps()));

        self::assertSame(
            [
                'passed' => false,
                'output' => "1 scenario (1 undefined)\n1 steps (1 undefined)\n\nundefined: When ada leaves\n",
                'runs' => [],
                'pipelines' => [],
            ],
            self::json($server->answer('/api/try', [], 'POST', 'When ada leaves')),
        );
    }

    public function testATryIsRunWithPostOnly(): void
    {
        $tries = new InMemoryTries(self::steps());
        $server = new Server(new Given([]), tries: $tries);

        self::assertEquals(
            Answer::json(405, ['error' => 'a try is run with POST, its steps the body']),
            $server->answer('/api/try', [], 'GET', 'Given ada has visited 2 times'),
        );
        self::assertSame([], $tries->tried());
    }

    public function testSaysWhatWentWrongTrying(): void
    {
        $failing = new class implements Tries {
            public function steps(): array
            {
                throw new RuntimeException('no behat');
            }

            public function scenario(string $title): ?array
            {
                throw new RuntimeException('no features');
            }

            public function run(string $steps): TryResult
            {
                throw new RuntimeException('no process');
            }
        };
        $server = new Server(new Given([]), tries: $failing);

        self::assertEquals(Answer::json(500, ['error' => 'no behat']), $server->answer('/api/try/steps', []));
        self::assertEquals(Answer::json(500, ['error' => 'no features']), $server->answer('/api/try/scenario', []));
        self::assertEquals(Answer::json(500, ['error' => 'no process']), $server->answer('/api/try', [], 'POST'));
    }

    public function testHasNoScratchpadWhenStartedWithout(): void
    {
        $server = new Server(new Given([]));
        $none = Answer::json(404, ['error' => 'no scratchpad: this viewer was started without one']);

        self::assertEquals($none, self::get($server, '/api/scratch/services'));
        self::assertEquals($none, self::post($server, '/api/scratch', '{"code": "1 + 1"}'));
        self::assertEquals($none, self::get($server, '/api/scratch/pieces'));
        self::assertEquals($none, self::get($server, '/api/scratch/piece', ['name' => 'a']));
        self::assertEquals(
            $none,
            self::post($server, '/api/scratch/piece', '{"name": "a", "code": "1"}'),
        );
    }

    public function testGivesTheServicesFilesToPickFrom(): void
    {
        $server = new Server(new Given([]), scratchpad: new InMemoryScratchpad(['tests/services.php']));

        self::assertSame(['tests/services.php'], self::json(self::get($server, '/api/scratch/services')));
    }

    public function testRunsAPieceOfCodeGivingItsResultAndTheRunsItKeptInTheOrderTheyRan(): void
    {
        $pipeline = Given::fixture('pipelines.json')->{'Users API'};
        self::assertInstanceOf(stdClass::class, $pipeline);
        $created = Given::fixture('runs/created.json');
        $conflict = Given::fixture('runs/conflict.json');
        $broken = Given::fixture('runs/list.json');
        $broken->outcome = 'maybe';
        $scratchpad = new InMemoryScratchpad(['tests/services.php'], [
            'run(SignUp::class, $ada)' => new ScratchResult('<pre class=sf-dump>…</pre>', "signed up\n", null, [
                new Document('/s/conflict.json', 0, $conflict),
                new Document('/s/_pipelines/users.json', 0, $pipeline),
                new Document('/s/created.json', 0, $created),
                new Document('/s/list.json', 0, $broken),
                new Document('/s/notes.json', 0, Given::object(['hello' => 1])),
            ]),
        ]);
        $server = new Server(new Given([]), terminal: $this->terminal, scratchpad: $scratchpad);

        $answer = $server->answer(
            '/api/scratch',
            [],
            'POST',
            json_encode(['code' => 'run(SignUp::class, $ada)', 'services' => 'tests/services.php']),
            self::POSTED,
        );

        self::assertSame(
            [['code' => 'run(SignUp::class, $ada)', 'services' => 'tests/services.php']],
            $scratchpad->ran(),
        );
        self::assertSame(200, $answer->status);
        self::assertJsonStringEqualsJsonString(
            json_encode([
                'html' => '<pre class=sf-dump>…</pre>',
                'output' => "signed up\n",
                'thrown' => null,
                'runs' => [$created, $conflict],
                'pipelines' => [$pipeline],
            ]),
            $answer->body,
        );
        self::assertSame(
            "skipped /s/notes.json: not a Turnout document (no format)\n"
                . "not a valid turnout.trace/1 document: /outcome The data should match one item from enum\n",
            file_get_contents($this->terminal),
        );
    }

    public function testAPieceOfCodeThatThrowsSaysWhatAndWhere(): void
    {
        $server = new Server(new Given([]), scratchpad: new InMemoryScratchpad([], [
            'nope()' => new ScratchResult(
                null,
                'before',
                new Thrown('Error', 'Call to undefined function nope()', 'scratch', 3),
            ),
        ]));

        self::assertSame(
            [
                'html' => null,
                'output' => 'before',
                'thrown' => [
                    'class' => 'Error',
                    'message' => 'Call to undefined function nope()',
                    'file' => 'scratch',
                    'line' => 3,
                ],
                'runs' => [],
                'pipelines' => [],
            ],
            self::json(self::post($server, '/api/scratch', '{"code": "nope()"}')),
        );
    }

    public function testRunsAPieceOfCodeOnlyWithAServicesFileItOffers(): void
    {
        $scratchpad = new InMemoryScratchpad(['tests/services.php'], ['1 + 1' => new ScratchResult('2')]);
        $server = new Server(new Given([]), scratchpad: $scratchpad);
        $run = static fn (mixed $services): Answer => $server->answer(
            '/api/scratch',
            [],
            'POST',
            json_encode(['code' => '1 + 1', 'services' => $services]),
            self::POSTED,
        );

        self::assertEquals(
            Answer::json(422, ['error' => 'not a services file the scratchpad offers: "../secrets.php"']),
            $run('../secrets.php'),
        );
        self::assertEquals(
            Answer::json(422, ['error' => 'not a services file the scratchpad offers: ["tests/services.php"]']),
            $run(['tests/services.php']),
        );
        self::assertEquals(
            Answer::json(422, ['error' => 'not a services file the scratchpad offers: "tests/szolgáltatások.php"']),
            $run('tests/szolgáltatások.php'),
        );
        self::assertSame([], $scratchpad->ran());
        self::assertSame(200, $run(null)->status);
        self::assertSame(200, $run('tests/services.php')->status);
        self::assertEquals(
            Answer::json(422, ['error' => 'no code to run']),
            self::post($server, '/api/scratch', '{"code": 1}'),
        );
        self::assertEquals(
            Answer::json(422, ['error' => 'no code to run']),
            self::post($server, '/api/scratch', '"1"'),
        );
    }

    public function testKeepsAndGivesPiecesOfCode(): void
    {
        $now = 1000;
        $clock = static function () use (&$now): int {
            return $now++;
        };
        $scratchpad = new InMemoryScratchpad(pieces: ['visits' => 'run(Visit::class)'], clock: $clock);
        $server = new Server(new Given([]), scratchpad: $scratchpad);
        $save = static fn (mixed $name, mixed $code): Answer => $server->answer(
            '/api/scratch/piece',
            [],
            'POST',
            json_encode(['name' => $name, 'code' => $code]),
            self::POSTED,
        );

        self::assertSame([['name' => 'visits', 'saved' => 0]], self::json(self::get($server, '/api/scratch/pieces')));
        self::assertSame(
            [['name' => 'users.v2_all-of-them', 'saved' => 1000], ['name' => 'visits', 'saved' => 0]],
            self::json($save('users.v2_all-of-them', '$users->all()')),
        );
        self::assertSame(
            ['name' => 'users.v2_all-of-them', 'code' => '$users->all()'],
            self::json(self::get($server, '/api/scratch/piece', ['name' => 'users.v2_all-of-them'])),
        );
        self::assertEquals(
            Answer::json(404, ['error' => 'no piece of code named "nothing"']),
            self::get($server, '/api/scratch/piece', ['name' => 'nothing']),
        );
        self::assertEquals(
            Answer::json(404, ['error' => 'no piece of code named ""']),
            $server->answer('/api/scratch/piece', ['name' => ['visits']], 'GET', '', self::LOCAL),
        );
        $badName = Answer::json(422, [
            'error' => 'a name is letters, digits, ".", "_", "-", starting with a letter or a digit, 64 at most',
        ]);
        foreach (['../escape', '.hidden', 'a/b', '', str_repeat('a', 65), "visits\n", 7] as $name) {
            self::assertEquals($badName, $save($name, '1'), json_encode($name));
        }
        self::assertSame(200, $save(str_repeat('a', 64), '1')->status);
        self::assertEquals(Answer::json(422, ['error' => 'no code to keep']), $save('visits', null));
        self::assertEquals(
            Answer::json(404, ['error' => 'no piece of code named "../escape"']),
            self::get($server, '/api/scratch/piece', ['name' => '../escape']),
        );
    }

    public function testTheScratchpadAnswersOnlyTheViewersOwnPageOn127001(): void
    {
        $server = new Server(new Given([]), scratchpad: new InMemoryScratchpad(['tests/services.php']));
        $elsewhere = Answer::json(403, ['error' => 'the scratchpad answers only on 127.0.0.1 or localhost']);
        $notOurs = Answer::json(403, ['error' => "the scratchpad answers only the viewer's own page"]);
        $services = '/api/scratch/services';

        foreach (['127.0.0.1', '127.0.0.1:8070', 'localhost:8070', '[::1]:8070'] as $host) {
            self::assertSame(200, self::get($server, $services, [], ['host' => $host])->status, $host);
            $origin = ['host' => $host, 'origin' => "http://$host"];
            self::assertSame(200, self::get($server, $services, [], $origin)->status, $host);
        }
        foreach (['', 'evil.example:8070', '127.0.0.1.evil.example', '192.168.1.5:8070', 'localhost:80x'] as $host) {
            self::assertEquals($elsewhere, self::get($server, $services, [], ['host' => $host]), $host);
        }
        self::assertEquals($elsewhere, self::get($server, $services, [], []));
        foreach (['http://evil.example', 'null', 'https://127.0.0.1:8070', 'http://127.0.0.1:8071'] as $origin) {
            self::assertEquals(
                $notOurs,
                self::get($server, $services, [], ['host' => '127.0.0.1:8070', 'origin' => $origin]),
                $origin,
            );
        }
        self::assertEquals(
            $notOurs,
            $server->answer(
                '/api/scratch',
                [],
                'POST',
                '{"code": "1 + 1"}',
                ['origin' => 'http://evil.example'] + self::POSTED,
            ),
        );
    }

    public function testTheScratchpadTakesJsonBodiesOnly(): void
    {
        $scratchpad = new InMemoryScratchpad([], ['1 + 1' => new ScratchResult('2')]);
        $server = new Server(new Given([]), scratchpad: $scratchpad);
        $notJson = Answer::json(415, ['error' => 'the scratchpad takes a JSON body (Content-Type: application/json)']);

        self::assertEquals($notJson, $server->answer('/api/scratch', [], 'POST', '{"code": "1 + 1"}', self::LOCAL));
        self::assertEquals(
            $notJson,
            $server->answer(
                '/api/scratch',
                [],
                'POST',
                '{"code": "1 + 1"}',
                ['content-type' => 'text/plain'] + self::POSTED,
            ),
        );
        self::assertEquals(
            $notJson,
            $server->answer('/api/scratch/piece', [], 'POST', '{"name": "a", "code": "1"}', self::LOCAL),
        );
        self::assertSame([], $scratchpad->ran());
        self::assertSame(
            200,
            $server->answer(
                '/api/scratch',
                [],
                'POST',
                '{"code": "1 + 1"}',
                ['content-type' => 'Application/JSON; charset=utf-8'] + self::POSTED,
            )->status,
        );
        self::assertEquals(
            Answer::json(400, ['error' => 'not JSON: Syntax error']),
            self::post($server, '/api/scratch', 'code=1'),
        );
    }

    public function testTheScratchpadIsAskedWithItsMethods(): void
    {
        $scratchpad = new InMemoryScratchpad([], ['1 + 1' => new ScratchResult('2')]);
        $server = new Server(new Given([]), scratchpad: $scratchpad);

        self::assertEquals(
            Answer::json(405, ['error' => '/api/scratch is asked for with POST']),
            self::get($server, '/api/scratch'),
        );
        self::assertEquals(
            Answer::json(405, ['error' => '/api/scratch/services is asked for with GET']),
            self::post($server, '/api/scratch/services', '{}'),
        );
        self::assertEquals(
            Answer::json(405, ['error' => '/api/scratch/pieces is asked for with GET']),
            self::post($server, '/api/scratch/pieces', '{}'),
        );
        self::assertSame([], $scratchpad->ran());
    }

    public function testSaysWhatWentWrongInTheScratchpad(): void
    {
        $failing = new class implements Scratchpad {
            public function servicesFiles(): array
            {
                throw new RuntimeException('no project');
            }

            public function run(string $code, ?string $services): ScratchResult
            {
                throw new RuntimeException('no process');
            }

            public function saved(): array
            {
                throw new RuntimeException('no folder');
            }

            public function load(string $name): ?string
            {
                throw new RuntimeException('not readable');
            }

            public function save(string $name, string $code): void
            {
                throw new RuntimeException('not writable');
            }
        };
        $server = new Server(new Given([]), scratchpad: $failing);

        self::assertEquals(
            Answer::json(500, ['error' => 'no project']),
            self::get($server, '/api/scratch/services'),
        );
        self::assertEquals(
            Answer::json(500, ['error' => 'no project']),
            self::post($server, '/api/scratch', '{"code": "1 + 1", "services": "tests/services.php"}'),
        );
        self::assertEquals(
            Answer::json(500, ['error' => 'no process']),
            self::post($server, '/api/scratch', '{"code": "1 + 1", "services": null}'),
        );
        self::assertEquals(
            Answer::json(500, ['error' => 'no folder']),
            self::get($server, '/api/scratch/pieces'),
        );
        self::assertEquals(
            Answer::json(500, ['error' => 'not readable']),
            self::get($server, '/api/scratch/piece', ['name' => 'a']),
        );
        self::assertEquals(
            Answer::json(500, ['error' => 'not writable']),
            self::post($server, '/api/scratch/piece', '{"name": "a", "code": "1"}'),
        );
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
            new StepDefinition(
                StepKeyword::Then,
                '/^the visits of (\w+) are:$/',
                ['the visits of ', new Placeholder('1'), ' are:'],
                StepArgument::Table,
            ),
        ];
    }

    private static function server(): Server
    {
        $users = Given::fixture('pipelines.json')->{'Users API'};
        self::assertInstanceOf(stdClass::class, $users);
        $users->version = self::USERS;
        $earlier = clone $users;
        $earlier->version = 'aaaaaaaaaaaa';

        return new Server(new Given([
            new Document('/p/users.json', 2000, $users),
            new Document('/p/users-earlier.json', 1000, $earlier),
            new Document('/r/1.json', 0, Given::trace('20261208-000001-000000-aaaa', 'Users API', self::USERS)),
        ]));
    }

    /**
     * A GET of the viewer's own page, on 127.0.0.1 (or with the headers given).
     *
     * @param array<string, mixed> $query
     * @param array<string, string> $headers
     */
    private static function get(Server $server, string $path, array $query = [], array $headers = self::LOCAL): Answer
    {
        return $server->answer($path, $query, 'GET', '', $headers);
    }

    /** A POST of the viewer's own page, its body JSON. */
    private static function post(Server $server, string $path, string $body): Answer
    {
        return $server->answer($path, [], 'POST', $body, self::POSTED);
    }

    /** What a successful answer gives. */
    private static function json(Answer $answer): mixed
    {
        self::assertSame(200, $answer->status);
        self::assertSame('application/json', $answer->contentType);

        return json_decode($answer->body, true);
    }

    private static function field(Answer $answer, string $field): mixed
    {
        $data = self::json($answer);
        self::assertIsArray($data);

        return $data[$field] ?? null;
    }
}
