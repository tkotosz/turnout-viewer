<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Answer;

final class AnswerTest extends TestCase
{
    public function testGivesJsonAsTheDocumentsWereWritten(): void
    {
        self::assertEquals(
            new Answer(200, 'application/json', '{"ms":1.0,"title":"Átírás ✓","file":"src/Step.php"}'),
            Answer::json(200, ['ms' => 1.0, 'title' => 'Átírás ✓', 'file' => 'src/Step.php']),
        );
    }

    public function testSaysWhatCannotBeGivenAsJson(): void
    {
        self::assertEquals(
            new Answer(500, 'application/json', '{"error":"Malformed UTF-8 characters, possibly incorrectly encoded"}'),
            Answer::json(200, ['title' => "\xB1\x31"]),
        );
    }
}
