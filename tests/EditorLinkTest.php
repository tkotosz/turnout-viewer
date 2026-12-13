<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\EditorLink;

final class EditorLinkTest extends TestCase
{
    public function testIsNoneUnlessAnEditorIsGiven(): void
    {
        self::assertNull(EditorLink::template('', '/work/app'));
    }

    public function testKnowsAFewEditorsByNameTheFileMadeWholeWithTheProjectFolder(): void
    {
        self::assertSame('vscode://file/work/app/{file}:{line}', EditorLink::template('vscode', '/work/app/'));
        self::assertSame('zed://file/work/app/{file}:{line}', EditorLink::template('zed', '/work/app'));
        self::assertSame(
            'phpstorm://open?file=/work/app/{file}&line={line}',
            EditorLink::template('phpstorm', '/work/app'),
        );
    }

    public function testTakesAnyAddressWithItsPlaces(): void
    {
        self::assertSame('editor://{file}#{line}', EditorLink::template('editor://{file}#{line}', ''));
        self::assertSame(
            'subl://open?url=file:///work/app/{file}&line={line}',
            EditorLink::template('subl://open?url=file://{path}&line={line}', '/work/app'),
        );
    }

    public function testRefusesOneItCannotFill(): void
    {
        self::assertNull(EditorLink::template('notepad', '/work/app'));
        self::assertNull(EditorLink::template('editor://{file}', '/work/app'), 'no line');
        self::assertNull(EditorLink::template('editor://open#{line}', '/work/app'), 'no file');
        self::assertNull(EditorLink::template('vscode', ''), 'a whole path needs the project folder');
        self::assertNull(EditorLink::template('subl://{path}:{line}', ''), 'a whole path needs the project folder');
    }
}
