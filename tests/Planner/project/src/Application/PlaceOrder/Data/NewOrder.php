<?php

declare(strict_types=1);

namespace Shop\Application\PlaceOrder\Data;

/** An order as the customer gives it. */
final readonly class NewOrder
{
    public function __construct(public int $items)
    {
    }
}
