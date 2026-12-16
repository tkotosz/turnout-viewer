<?php

declare(strict_types=1);

namespace Shop\Domain;

use Tkotosz\NoThrow\NoThrow;

/** What the customer is given for an order. */
final readonly class Receipt
{
    #[NoThrow]
    public function __construct(public string $text)
    {
    }
}
