<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/** What a step is for: setting the state (Given), acting (When), or checking (Then). */
enum StepKeyword: string
{
    case Given = 'Given';
    case When = 'When';
    case Then = 'Then';
}
