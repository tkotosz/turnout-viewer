<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/**
 * Where the documents shown come from: read again on every request, so documents written while
 * the viewer is open come in.
 */
interface Documents
{
    /** @return iterable<Document> */
    public function documents(): iterable;
}
