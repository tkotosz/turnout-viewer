<?php

declare(strict_types=1);

namespace Shop\Domain;

use Turnout\Pipeline\DomainError;

/** Fewer items are in stock than ordered. */
final readonly class OutOfStock implements DomainError
{
}
