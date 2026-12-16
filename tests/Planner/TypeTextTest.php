<?php

declare(strict_types=1);

namespace Turnout\Viewer\Tests\Planner;

use PHPUnit\Framework\TestCase;
use Turnout\Viewer\Planner\TypeText;

final class TypeTextTest extends TestCase
{
    public static function setUpBeforeClass(): void
    {
        Shop::load();
    }

    public function testSplitsAUnionAtItsTopLevel(): void
    {
        self::assertSame(
            ['Invalid<A|B>', 'array{a: int|string}', 'C', 'null', 'D'],
            TypeText::parts(' Invalid<A|B> | array{a: int|string} |?\\C|\\D|D|'),
        );
        self::assertSame('Invalid', TypeText::base('Invalid<A>'));
        self::assertSame('array', TypeText::base('array{a: int}'));
        self::assertSame('Order', TypeText::base('Order'));
    }

    public function testSplitsWhatAComponentGivesIntoItsValueAndItsDomainErrors(): void
    {
        $gives = 'Shop\\Domain\\Order|never|Shop\\Domain\\OutOfStock|'
            . 'Turnout\\Pipeline\\Invalid<Shop\\Domain\\EmptyOrder>|Shop\\Domain\\StockProblem|'
            . 'Turnout\\Pipeline\\DomainError|list<Shop\\Domain\\OutOfStock>|Shop\\Nothing';

        self::assertSame(
            ['Shop\\Domain\\Order', 'list<Shop\\Domain\\OutOfStock>', 'Shop\\Nothing'],
            TypeText::values($gives),
        );
        self::assertSame(
            [
                'Shop\\Domain\\OutOfStock',
                'Turnout\\Pipeline\\Invalid<Shop\\Domain\\EmptyOrder>',
                'Shop\\Domain\\StockProblem',
                'Turnout\\Pipeline\\DomainError',
            ],
            TypeText::errors($gives),
        );
    }

    public function testFindsTheClassesATypeNamesEachOnce(): void
    {
        self::assertSame(
            ['Shop\\Domain\\Order', 'Turnout\\Pipeline\\DomainError', 'DateTimeImmutable', 'Shop\\Domain\\EmptyOrder'],
            TypeText::classes(
                'list<\\Shop\\Domain\\Order>|Turnout\\Pipeline\\DomainError|array{at: DateTimeImmutable, '
                    . 'order: Shop\\Domain\\Order}|string|Shop\\Nothing|Shop\\Domain\\EmptyOrder',
            ),
        );
    }

    public function testGivesAClassesShortNameAndNamespace(): void
    {
        self::assertSame('Order', TypeText::short('Shop\\Domain\\Order'));
        self::assertSame('Order', TypeText::short('Order'));
        self::assertSame('Shop\\Domain', TypeText::namespaceOf('Shop\\Domain\\Order'));
        self::assertSame('', TypeText::namespaceOf('Order'));
    }
}
