<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/** What a step takes on the lines under it: a table (`| name | email |`) or a text block (`"""`). */
enum StepArgument: string
{
    case Table = 'table';
    case Text = 'text';
}
