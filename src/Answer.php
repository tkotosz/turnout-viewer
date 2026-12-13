<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use Safe\Exceptions\JsonException;

use function Safe\json_encode;

/** What the server answers a request with. */
final readonly class Answer
{
    public function __construct(
        public int $status,
        public string $contentType,
        public string $body,
    ) {
    }

    /** JSON, as the documents were written (slashes and Unicode as they are). */
    public static function json(int $status, mixed $data): self
    {
        try {
            $body = json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
        } catch (JsonException $exception) {
            return new self(500, 'application/json', '{"error":"' . addslashes($exception->getMessage()) . '"}');
        }

        return new self($status, 'application/json', $body);
    }
}
