<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/**
 * A document the viewer was given: where it comes from, when it last changed, and what it holds.
 */
final readonly class Document
{
    /**
     * @param string $file where it comes from: a file's path, or what made it (for one made on the spot)
     * @param int $modified when it last changed (a Unix time): of two versions of a pipeline, the
     *     one changed last is shown
     * @param mixed $data the JSON it holds, decoded with objects as `stdClass`; null when it could
     *     not be read
     */
    public function __construct(
        public string $file,
        public int $modified,
        public mixed $data,
    ) {
    }
}
