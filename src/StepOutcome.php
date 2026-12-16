<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/** How one step of a try went, as Behat says it. */
enum StepOutcome: string
{
    case Passed = 'passed';
    case Failed = 'failed';
    /** not run: a step before it failed */
    case Skipped = 'skipped';
    /** no step definition matches it */
    case Undefined = 'undefined';
    /** its definition is not written yet */
    case Pending = 'pending';
}
