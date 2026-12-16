<?php

declare(strict_types=1);

namespace Shop\Application\Shared;

use Shop\Domain\EmptyOrder;
use Shop\Domain\OutOfStock;
use Shop\Domain\Receipt;
use Tkotosz\NoThrow\NoThrow;

/** A receipt saying what was wrong with the order. */
final readonly class AnswerProblem
{
    #[NoThrow]
    public function __invoke(EmptyOrder|OutOfStock $problem): Receipt
    {
        return new Receipt($problem instanceof EmptyOrder ? 'Nothing ordered' : 'Not in stock');
    }
}
