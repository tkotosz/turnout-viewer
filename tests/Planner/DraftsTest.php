<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use PHPUnit\Framework\TestCase;
use Safe\Exceptions\FilesystemException;
use Turnout\Viewer\Planner\Drafts;
use Turnout\Viewer\Tests\Given;

use function Safe\file_put_contents;
use function Safe\tempnam;
use function Safe\touch;
use function Safe\unlink;

final class DraftsTest extends TestCase
{
    private string $folder;

    protected function setUp(): void
    {
        $this->folder = tempnam(sys_get_temp_dir(), 'turnout-planner-drafts-');
        unlink($this->folder);
        $this->folder .= '/var/planner';
    }

    protected function tearDown(): void
    {
        Given::remove(dirname($this->folder, 2));
    }

    public function testKeepsDraftsInAFolderOfItsOwnTheOneSavedLastFirst(): void
    {
        $drafts = new Drafts($this->folder);
        self::assertSame([], $drafts->saved());

        $drafts->save('place-order', '{"name": "Place order"}');
        $drafts->save('show-order', '{"name": "Show order"}');
        touch("$this->folder/place-order.json", 1_800_000_000);
        touch("$this->folder/show-order.json", 1_700_000_000);
        file_put_contents("$this->folder/Not A Draft.json", '{}');

        self::assertSame(
            [['name' => 'place-order', 'saved' => 1_800_000_000], ['name' => 'show-order', 'saved' => 1_700_000_000]],
            $drafts->saved(),
        );
        self::assertSame('{"name": "Place order"}', $drafts->load('place-order'));
        self::assertNull($drafts->load('nothing'));
        self::assertNull($drafts->load('../planner/place-order'));

        $drafts->remove('place-order');
        $drafts->remove('nothing');
        self::assertSame([['name' => 'show-order', 'saved' => 1_700_000_000]], $drafts->saved());
    }

    public function testSortsDraftsSavedTogetherByName(): void
    {
        $drafts = new Drafts($this->folder);
        foreach (['c', 'b', 'a', 'z'] as $name) {
            $drafts->save($name, '{}');
            touch("$this->folder/$name.json", 1_800_000_000);
        }
        touch("$this->folder/z.json", 1_900_000_000);
        touch("$this->folder/a.json", 1_700_000_000);

        self::assertSame(['z', 'b', 'c', 'a'], array_column($drafts->saved(), 'name'));
    }

    public function testKeepsNoDraftOfAnotherName(): void
    {
        $this->expectExceptionObject(new FilesystemException('not a draft\'s name: "../x"'));

        new Drafts($this->folder)->save('../x', '{}');
    }
}
