<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Planner\Project;
use Turnout\Viewer\Tests\Given;

use function Safe\file_put_contents;
use function Safe\putenv;

final class ProjectTest extends TestCase
{
    private string $root;

    protected function setUp(): void
    {
        $this->root = Shop::copy();
        putenv('APP_ENV');
    }

    protected function tearDown(): void
    {
        Given::remove($this->root);
        putenv('APP_ENV');
    }

    public function testIsAComposerProjectWithNamespacesOfItsOwn(): void
    {
        $project = Project::of("$this->root/");

        self::assertInstanceOf(Project::class, $project);
        self::assertSame($this->root, $project->root);
        self::assertSame(['Shop\\' => ['src']], $project->namespaces);
    }

    public function testSaysWhyAFolderIsNoProjectToPlanIn(): void
    {
        self::assertSame(
            "no composer.json in $this->root/src: a project to plan in is a Composer project",
            Project::of("$this->root/src"),
        );
        file_put_contents("$this->root/composer.json", '{');
        self::assertSame("$this->root/composer.json is not JSON", Project::of($this->root));
        file_put_contents("$this->root/composer.json", '{"autoload": {"psr-4": {"": "src/", "App\\\\": []}}}');
        self::assertSame(
            "$this->root/composer.json names no namespaces of its own (autoload.psr-4): there is nothing to plan with",
            Project::of($this->root),
        );
    }

    public function testFindsTheFileOfAClassByTheLongestNamespaceHavingIt(): void
    {
        file_put_contents(
            "$this->root/composer.json",
            '{"autoload": {"psr-4": {"Shop\\\\": ["src/", "more/"], "Shop\\\\Legacy\\\\": "lib", "Top\\\\": "./"}}}',
        );
        $project = Project::of($this->root);
        self::assertInstanceOf(Project::class, $project);

        self::assertSame(
            'src/Application/PlaceOrder/PlaceOrder.php',
            $project->fileOf('Shop\\Application\\PlaceOrder\\PlaceOrder'),
        );
        self::assertSame('lib/Old/Thing.php', $project->fileOf('Shop\\Legacy\\Old\\Thing'));
        self::assertSame('Thing.php', $project->fileOf('Top\\Thing'));
        self::assertNull($project->fileOf('Elsewhere\\Thing'));
    }

    public function testReadsAppEnvFromTheEnvironmentThenTheEnvFiles(): void
    {
        $project = Project::of($this->root);
        self::assertInstanceOf(Project::class, $project);

        self::assertSame('dev', $project->environment());
        self::assertFalse($project->inProduction());

        file_put_contents("$this->root/.env.local", "# here\nexport APP_ENV=\"prod\" # the server\n");
        self::assertSame('prod', $project->environment());
        self::assertTrue($project->inProduction());

        putenv('APP_ENV=test');
        self::assertSame('test', $project->environment());
    }

    public function testIsInProductionWithAnEnvFileNamingNoEnvironment(): void
    {
        file_put_contents("$this->root/.env", "DATABASE=x\n");
        $project = Project::of($this->root);
        self::assertInstanceOf(Project::class, $project);

        self::assertSame('prod', $project->environment());
        file_put_contents("$this->root/.env", "APP_ENV=\n");
        self::assertSame('prod', $project->environment());
    }

    public function testHasNoEnvironmentWithoutAnEnvFile(): void
    {
        Given::remove("$this->root/.env");
        $project = Project::of($this->root);
        self::assertInstanceOf(Project::class, $project);

        self::assertNull($project->environment());
        self::assertFalse($project->inProduction());
    }

    public function testKnowsItsTestsNamespacesAndTheFilesOfTheirClasses(): void
    {
        file_put_contents(
            "$this->root/composer.json",
            '{"autoload": {"psr-4": {"Shop\\\\": "src/"}}, '
                . '"autoload-dev": {"psr-4": {"Shop\\\\Tests\\\\": "tests/", "Shop\\\\Bench\\\\": "bench"}}}',
        );
        $project = Project::of($this->root);
        $none = Project::of(Shop::ROOT);

        self::assertInstanceOf(Project::class, $project);
        self::assertSame('Shop\\Tests\\', $project->testsNamespace());
        self::assertSame(['Shop\\Tests\\' => ['tests'], 'Shop\\Bench\\' => ['bench']], $project->testNamespaces);
        self::assertSame('tests/Unit/OrderTest.php', $project->testFileOf('Shop\\Tests\\Unit\\OrderTest'));
        self::assertNull($project->testFileOf('Shop\\Domain\\Order'));
        self::assertSame('src/Domain/Order.php', $project->fileOf('Shop\\Domain\\Order'));
        self::assertInstanceOf(Project::class, $none);
        self::assertNull($none->testsNamespace());
    }
}
