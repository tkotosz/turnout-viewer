<?php

declare(strict_types=1);

namespace Shop\Application\Shared;

use DateTimeImmutable;
use Generator;
use Shop\Domain\Order;
use Turnout\Pipeline\Effects;
use Turnout\Pipeline\Progress;

/** When the order was placed, the progress reported. */
final readonly class StampOrder
{
    /** @return Generator<int, Progress, mixed, DateTimeImmutable> */
    #[Effects]
    public function __invoke(Order $order): Generator
    {
        yield new Progress(1, 1, "Stamping $order->id");

        return new DateTimeImmutable();
    }
}
