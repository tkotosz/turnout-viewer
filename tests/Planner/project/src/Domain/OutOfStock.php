<?php

declare(strict_types=1);

namespace Shop\Domain;

/** Fewer items are in stock than ordered. */
final readonly class OutOfStock extends StockProblem
{
}
