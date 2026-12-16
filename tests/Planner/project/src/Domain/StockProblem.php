<?php

declare(strict_types=1);

namespace Shop\Domain;

use Turnout\Pipeline\DomainError;

/** Something wrong with the stock. */
abstract readonly class StockProblem implements DomainError
{
}
