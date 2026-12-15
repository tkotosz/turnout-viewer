<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Options;

final class OptionsTest extends TestCase
{
    public function testServesOnPort8070WithNoEditorByDefault(): void
    {
        $options = Options::parse(['var/traces'], '', '/work/app');

        self::assertInstanceOf(Options::class, $options);
        self::assertSame(8070, $options->port);
        self::assertSame(['/work/app/var/traces'], $options->paths);
        self::assertNull($options->editorLink);
        self::assertSame([], $options->examples);
    }

    public function testTakesFoldersOfExamplesAsManyAsGiven(): void
    {
        $options = Options::parse(
            ['var/traces', '--examples', 'var/examples', '--examples', '/tmp/tries/'],
            '',
            '/work/app',
        );

        self::assertInstanceOf(Options::class, $options);
        self::assertSame(['/work/app/var/traces'], $options->paths);
        self::assertSame(['/work/app/var/examples', '/tmp/tries'], $options->examples);
        self::assertSame('--examples takes a value', Options::parse(['var', '--examples'], '', '/'));
    }

    public function testTakesAPortAnEditorTheProjectAndSeveralPathsWholeOrRelative(): void
    {
        $options = Options::parse(
            ['--port', '8071', 'pipelines/', '--editor', 'vscode', '--root', '../app', '/tmp/runs', 'one.json'],
            '',
            '/work/tools/',
        );

        self::assertInstanceOf(Options::class, $options);
        self::assertSame(8071, $options->port);
        self::assertSame(['/work/tools/pipelines', '/tmp/runs', '/work/tools/one.json'], $options->paths);
        self::assertSame('vscode://file/work/app/{file}:{line}', $options->editorLink);
    }

    public function testTakesTheEditorFromTheEnvironmentUnlessOneIsGiven(): void
    {
        $fromEnvironment = Options::parse(['--root', '/work/app', 'var'], 'zed', '/');
        $given = Options::parse(['--root', '/work/app', '--editor', 'vscode', 'var'], 'zed', '/');

        self::assertInstanceOf(Options::class, $fromEnvironment);
        self::assertSame('zed://file/work/app/{file}:{line}', $fromEnvironment->editorLink);
        self::assertInstanceOf(Options::class, $given);
        self::assertSame('vscode://file/work/app/{file}:{line}', $given->editorLink);
        self::assertSame(['/var'], $given->paths);
    }

    public function testSaysWhatIsWrongWithTheArguments(): void
    {
        self::assertSame('--port takes a number: "web"', Options::parse(['--port', 'web'], '', '/'));
        self::assertSame('--port takes a number: "0"', Options::parse(['--port', '0'], '', '/'));
        self::assertSame('--port takes a number: "65536"', Options::parse(['--port', '65536'], '', '/'));
        self::assertInstanceOf(Options::class, Options::parse(['--port', '65535'], '', '/'));
        self::assertInstanceOf(Options::class, Options::parse(['--port', '1'], '', '/'));
        self::assertSame('--root takes a value', Options::parse(['var', '--root'], '', '/'));
        self::assertSame('no option --verbose', Options::parse(['--verbose', 'var'], '', '/'));
        self::assertSame(
            '--editor is vscode, zed, phpstorm, or an address with {file} and {line}; '
            . 'one with {path}, or a known editor, needs --root <project>',
            Options::parse(['--editor', 'vscode', 'var'], '', '/'),
        );
        self::assertIsString(Options::parse(['var'], 'notepad', '/'));
    }

    public function testResolvesDotsInThePathsAsTheyAreWritten(): void
    {
        self::assertSame(['/'], self::paths(Options::parse(['/'], '', '/work')));
        self::assertSame(['/work'], self::paths(Options::parse(['.'], '', '/work')));
        self::assertSame(['/'], self::paths(Options::parse(['../../..'], '', '/work/app')));
        self::assertSame(['/work/app/var/traces'], self::paths(Options::parse(['./var//traces/'], '', '/work/app/')));
        self::assertSame(['/work/demo/var'], self::paths(Options::parse(['/work/app/../demo/./var'], '', '/')));
    }

    /** @return list<string> */
    private static function paths(Options|string $options): array
    {
        self::assertInstanceOf(Options::class, $options);

        return $options->paths;
    }
}
