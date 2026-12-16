<?php

declare(strict_types=1);

namespace Shop\Application\ShowOrder;

use Shop\Domain\Order;
use Shop\Domain\OrderNotFound;
use Tkotosz\Types\Type;
use Turnout\Pipeline\BrokenPipe;
use Turnout\Pipeline\Pipeline;

/** An order, by its id. */
final readonly class ShowOrder
{
    /** @return Pipeline<string, Order, OrderNotFound|BrokenPipe> */
    public function __invoke(): Pipeline
    {
        return Pipeline::for(Type::string(), 'Show order')
            ->pipe(static fn (string $id): Order|OrderNotFound => $id === '' ? new OrderNotFound() : new Order($id, 1));
    }
}
