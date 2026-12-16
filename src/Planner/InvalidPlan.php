<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use InvalidArgumentException;

/** A plan the planner's page sent that cannot be written as code: what is wrong with it. */
final class InvalidPlan extends InvalidArgumentException
{
}
