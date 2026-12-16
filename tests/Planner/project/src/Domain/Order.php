<?php

declare(strict_types=1);

namespace Shop\Domain;

/** An order placed: its items reserved. */
final readonly class Order
{
    public function __construct(public string $id, public int $items)
    {
    }
}
