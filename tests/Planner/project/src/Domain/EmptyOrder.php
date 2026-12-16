<?php

declare(strict_types=1);

namespace Shop\Domain;

use Turnout\Pipeline\DomainError;

/** An order of no items. */
final readonly class EmptyOrder implements DomainError
{
}
