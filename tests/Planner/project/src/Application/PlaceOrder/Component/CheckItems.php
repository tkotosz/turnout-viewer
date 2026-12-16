<?php

declare(strict_types=1);

namespace Shop\Application\PlaceOrder\Component;

use Shop\Application\PlaceOrder\Data\NewOrder;
use Shop\Domain\EmptyOrder;
use Tkotosz\NoThrow\NoThrow;

/** An order of at least one item. */
final readonly class CheckItems
{
    #[NoThrow]
    public function __invoke(NewOrder $order): NewOrder|EmptyOrder
    {
        return $order->items > 0 ? $order : new EmptyOrder();
    }
}
