<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Answer;
use Turnout\Viewer\Planner\PlannerServer;
use Turnout\Viewer\Planner\Project;
use Turnout\Viewer\Tests\Given;

use function Safe\file_get_contents;
use function Safe\file_put_contents;
use function Safe\json_decode;
use function Safe\json_encode;
use function Safe\mkdir;
use function Safe\spl_autoload_register;

final class PlannerServerTest extends TestCase
{
    /** A request of the planner's own page, on 127.0.0.1. */
    private const array LOCAL = ['host' => '127.0.0.1:8071'];

    /** A POST of the planner's own page, with a JSON body. */
    private const array POSTED = [
        'host' => '127.0.0.1:8071',
        'origin' => 'http://127.0.0.1:8071',
        'content-type' => 'application/json',
    ];

    private string $root;

    public static function setUpBeforeClass(): void
    {
        Shop::load();
    }

    protected function setUp(): void
    {
        $this->root = Shop::copy();
        mkdir("$this->root/dist/assets", 0777, true);
        file_put_contents("$this->root/dist/index.html", '<!doctype html><title>planner</title>');
        file_put_contents("$this->root/dist/assets/app.js", 'console.log(1);');
    }

    protected function tearDown(): void
    {
        Given::remove($this->root);
    }

    public function testServesTheBuildsFilesAndThePlannerForEveryOtherAddress(): void
    {
        $server = $this->server();

        self::assertEquals(
            new Answer(200, 'text/javascript', 'console.log(1);'),
            $server->answer('/assets/app.js', []),
        );
        self::assertEquals(
            new Answer(200, 'text/html', '<!doctype html><title>planner</title>'),
            $server->answer('/somewhere', []),
        );
        self::assertEquals(
            new Answer(503, 'text/plain', "The planner is not built: npm run build\n"),
            new PlannerServer($this->project(), "$this->root/nowhere")->answer('/', []),
        );
    }

    public function testServesThisPackagesBuildByDefault(): void
    {
        $answer = new PlannerServer($this->project())->answer('/', []);

        self::assertSame(200, $answer->status);
        self::assertStringContainsString('<title>Turnout planner</title>', $answer->body);
    }

    public function testAnswersOnlyItsOwnPageOnThisMachine(): void
    {
        $server = $this->server();

        self::assertEquals(
            Answer::json(403, ['error' => 'the planner answers only on 127.0.0.1 or localhost']),
            $server->answer('/api/project', [], headers: ['host' => 'planner.example.com']),
        );
        self::assertEquals(
            Answer::json(403, ['error' => "the planner answers only the planner's own page"]),
            $server->answer('/api/project', [], headers: [...self::LOCAL, 'origin' => 'http://evil.example.com']),
        );
        self::assertSame(200, $server->answer('/api/project', [], headers: ['host' => 'localhost:8071'])->status);
        self::assertSame(403, $server->answer('/api/project', [], headers: ['host' => 'evil.localhost'])->status);
    }

    public function testAnswersNothingInAProjectInProduction(): void
    {
        file_put_contents("$this->root/.env", "APP_ENV=prod\n");

        self::assertEquals(
            Answer::json(403, ['error' => 'the planner is for development: this project\'s APP_ENV is prod']),
            $this->server()->answer('/api/palette', [], headers: self::LOCAL),
        );
    }

    public function testGivesTheProjectAndItsPalette(): void
    {
        $server = $this->server();

        self::assertSame(
            [
                'root' => $this->root,
                'namespaces' => ['Shop\\' => ['src']],
                'tests' => ['namespace' => null, 'folders' => [], 'behat' => false, 'phpunit' => false],
            ],
            self::json($server->answer('/api/project', [], headers: self::LOCAL)),
        );
        $palette = self::json($server->answer('/api/palette', [], headers: self::LOCAL));
        self::assertIsArray($palette);
        self::assertIsArray($palette['components']);
        self::assertCount(5, $palette['components']);
        self::assertIsArray($palette['classes']);
        self::assertArrayHasKey('Shop\\Domain\\Order', $palette['classes']);
        self::assertSame([], $palette['skipped']);
    }

    public function testTellsTheTerminalWhichClassesCouldNotBeRead(): void
    {
        $terminal = "$this->root/terminal.txt";
        file_put_contents($terminal, '');
        // a namespace of its own: the tests load Shop\ from the project itself, not from this copy
        file_put_contents(
            "$this->root/composer.json",
            '{"autoload": {"psr-4": {"Shop\\\\": "src/", "Planner\\\\Told\\\\": "told/"}}}',
        );
        mkdir("$this->root/told");
        file_put_contents(
            "$this->root/told/Orphan.php",
            "<?php namespace Planner\\Told;\nfinal class Orphan extends \\Planner\\Gone {}",
        );
        spl_autoload_register(function (string $class): void {
            if ($class === 'Planner\\Told\\Orphan') {
                require_once "$this->root/told/Orphan.php";
            }
        });

        $server = new PlannerServer($this->project(), "$this->root/dist", $terminal);
        $palette = self::json($server->answer('/api/palette', [], headers: self::LOCAL));

        self::assertIsArray($palette);
        self::assertIsArray($palette['skipped']);
        self::assertCount(1, $palette['skipped']);
        self::assertStringStartsWith('skipped Planner\\Told\\Orphan: ', file_get_contents($terminal));
    }

    public function testKeepsGivesAndRemovesDrafts(): void
    {
        $server = $this->server();
        $draft = ['name' => 'Place an order: café/bar', 'class' => 'Shop\\Application\\PlaceOrder\\PlaceOrder'];

        $saved = self::json(self::post($server, '/api/draft', ['name' => 'place-order', 'draft' => $draft]));
        self::assertIsArray($saved);
        self::assertSame('place-order', self::field($saved[0] ?? null, 'name'));
        self::assertSame($saved, self::json($server->answer('/api/drafts', [], headers: self::LOCAL)));
        self::assertSame(
            $draft,
            self::json($server->answer('/api/draft', ['name' => 'place-order'], headers: self::LOCAL)),
        );
        self::assertStringContainsString(
            "{\n    \"name\": \"Place an order: café/bar\",\n",
            file_get_contents("$this->root/var/planner/place-order.json"),
        );
        self::assertStringEndsWith("\"\n}\n", file_get_contents("$this->root/var/planner/place-order.json"));
        self::assertEquals(
            Answer::json(404, ['error' => 'no draft named "nothing"']),
            $server->answer('/api/draft', ['name' => 'nothing'], headers: self::LOCAL),
        );

        self::assertSame([], self::json(self::post($server, '/api/draft/remove', ['name' => 'place-order'])));
        self::assertFileDoesNotExist("$this->root/var/planner/place-order.json");
    }

    public function testRefusesWhatIsNoDraftOrNoRequestOfItsOwn(): void
    {
        $server = $this->server();

        self::assertEquals(
            Answer::json(422, ['error' => 'no draft to keep: an object']),
            self::post($server, '/api/draft', ['name' => 'a', 'draft' => [1]]),
        );
        self::assertEquals(
            Answer::json(422, [
                'error' => 'a draft\'s name is lower-case letters, digits and "-", starting with a letter or a digit',
            ]),
            self::post($server, '/api/draft', ['name' => '../a', 'draft' => ['a' => 1]]),
        );
        self::assertEquals(
            Answer::json(415, ['error' => 'the planner takes a JSON body (Content-Type: application/json)']),
            $server->answer('/api/draft', [], 'POST', '{}', self::LOCAL),
        );
        self::assertSame(
            200,
            $server->answer(
                '/api/draft/remove',
                [],
                'POST',
                '{"name": "a"}',
                [...self::LOCAL, 'content-type' => 'Application/JSON; charset=utf-8'],
            )->status,
        );
        self::assertEquals(
            Answer::json(400, ['error' => 'the body is not JSON']),
            $server->answer('/api/draft', [], 'POST', '{', self::POSTED),
        );
        self::assertEquals(
            Answer::json(405, ['error' => '/api/generate is asked for with POST']),
            $server->answer('/api/generate', [], headers: self::LOCAL),
        );
        self::assertEquals(
            Answer::json(405, ['error' => '/api/palette is asked for with GET']),
            $server->answer('/api/palette', [], 'POST', '{}', self::POSTED),
        );
        self::assertEquals(
            Answer::json(404, ['error' => 'no /api/nothing']),
            $server->answer('/api/nothing', [], headers: self::LOCAL),
        );
        self::assertEquals(
            Answer::json(422, ['error' => 'the plan: no name']),
            self::post($server, '/api/generate', ['name' => 'p', 'plan' => ['class' => 'Shop\\P']]),
        );
    }

    public function testGeneratesAPlanAndRemovesItsDraft(): void
    {
        $server = $this->server();
        $plan = [
            'name' => 'Place order',
            'class' => 'Shop\\Application\\PlaceOrder\\PlaceOrder',
            'inputType' => 'Shop\\Application\\PlaceOrder\\Data\\NewOrder',
            'stages' => [
                ['id' => 's1', 'kind' => 'step', 'class' => 'Shop\\Application\\PlaceOrder\\Component\\CheckItems'],
            ],
            'components' => [],
        ];
        self::post($server, '/api/draft', ['name' => 'place-order', 'draft' => $plan]);

        $generated = self::post($server, '/api/generate', [
            'name' => 'place-order',
            'plan' => $plan,
            'value' => ['Shop\\Application\\PlaceOrder\\Data\\NewOrder', 'int */'],
            'errors' => ['Shop\\Domain\\EmptyOrder'],
        ]);

        self::assertSame(
            [
                'files' => [
                    [
                        'class' => 'Shop\\Application\\PlaceOrder\\PlaceOrder',
                        'file' => 'src/Application/PlaceOrder/PlaceOrder.php',
                    ],
                ],
                'tools' => [],
                'problems' => [],
                'lines' => ['s1' => 18],
                'tests' => [],
                'notes' => [],
            ],
            self::json($generated),
        );
        self::assertStringContainsString(
            '@return Pipeline<NewOrder, NewOrder, EmptyOrder>',
            file_get_contents("$this->root/src/Application/PlaceOrder/PlaceOrder.php"),
        );
        self::assertFileDoesNotExist("$this->root/var/planner/place-order.json");

        self::assertEquals(
            Answer::json(409, [
                'error' => 'Shop\\Application\\PlaceOrder\\PlaceOrder is there already '
                    . '(src/Application/PlaceOrder/PlaceOrder.php): '
                    . 'the planner never overwrites code, so nothing was written',
            ]),
            self::post($server, '/api/generate', ['name' => 'place-order', 'plan' => $plan]),
        );
    }

    public function testGivesPhpstansErrorsAndNoLinesForAPlanOfNoStages(): void
    {
        mkdir("$this->root/vendor/bin", 0777, true);
        file_put_contents("$this->root/vendor/bin/phpstan", '<?php echo json_encode(["files" => ["'
            . $this->root . '/src/Application/Empty.php" => ["messages" => [["message" => "odd", "line" => 3]]]]]);');
        $plan = ['name' => 'Empty', 'class' => 'Shop\\Application\\Empty', 'inputType' => 'string', 'stages' => []];

        $answer = self::post($this->server(), '/api/generate', ['name' => 'empty', 'plan' => $plan]);

        self::assertStringContainsString('"lines":{}', $answer->body);
        self::assertSame(
            [
                'files' => [['class' => 'Shop\\Application\\Empty', 'file' => 'src/Application/Empty.php']],
                'tools' => ['phpstan'],
                'problems' => [['file' => 'src/Application/Empty.php', 'line' => 3, 'message' => 'odd']],
                'lines' => [],
                'tests' => [],
                'notes' => [],
            ],
            self::json($answer),
        );
    }

    public function testSaysWhatWentWrongAnswering(): void
    {
        mkdir("$this->root/var");
        file_put_contents("$this->root/var/planner", 'a file, not a folder');

        self::assertEquals(
            Answer::json(500, ['error' => "$this->root/var/planner is not a folder: the drafts cannot be kept"]),
            self::post($this->server(), '/api/draft', ['name' => 'a', 'draft' => ['a' => 1]]),
        );
    }

    private function server(): PlannerServer
    {
        return new PlannerServer($this->project(), "$this->root/dist", "$this->root/terminal.txt");
    }

    private function project(): Project
    {
        $project = Project::of($this->root);
        self::assertInstanceOf(Project::class, $project);

        return $project;
    }

    /** @param array<string, mixed> $data a POST of the planner's own page, its body the data as JSON */
    private static function post(PlannerServer $server, string $path, array $data): Answer
    {
        return $server->answer($path, [], 'POST', json_encode($data), self::POSTED);
    }

    private static function json(Answer $answer, int $status = 200): mixed
    {
        self::assertSame($status, $answer->status);
        self::assertSame('application/json', $answer->contentType);

        return json_decode($answer->body, true);
    }

    private static function field(mixed $data, string $key): mixed
    {
        self::assertIsArray($data);

        return $data[$key] ?? null;
    }
}
