<?php

declare(strict_types=1);

namespace Shop\Application\PlaceOrder\Component;

use Shop\Application\PlaceOrder\Data\NewOrder;
use Shop\Domain\Order;
use Shop\Domain\OutOfStock;

/** The items reserved in the stock, the order made. */
final readonly class ReserveStock
{
    public function __invoke(NewOrder $order): Order|OutOfStock
    {
        return $order->items > 10 ? new OutOfStock() : new Order(uniqid(), $order->items);
    }
}
