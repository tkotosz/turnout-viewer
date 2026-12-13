<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use PHPUnit\Framework\TestCase;
use RuntimeException;
use stdClass;
use Turnout\Viewer\Answer;
use Turnout\Viewer\Document;
use Turnout\Viewer\Documents;
use Turnout\Viewer\Server;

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
