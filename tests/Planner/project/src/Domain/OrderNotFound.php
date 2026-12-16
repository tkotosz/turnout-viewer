<?php

declare(strict_types=1);

namespace Shop\Domain;

use Turnout\Pipeline\DomainError;

/** No order has the id asked for. */
final readonly class OrderNotFound implements DomainError
{
}
