<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use function Safe\preg_match;

/**
 * What a request PHP's built-in server is handling says about where it comes from: the tools that
 * run code or write files (the scratchpad, the planner) answer only their own page, on this
 * machine. Any page open in the browser could otherwise make them run code or write files.
 */
final class LocalPage
{
    private function __construct()
    {
    }

    /**
     * Why a request is not answered, if it is not: one not made on 127.0.0.1 or localhost (the Host
     * it names: not another name a page could point at this machine), or not from the tool's own
     * page (an Origin, when sent, of another address).
     *
     * @param array<string, string> $headers the request's headers, by their names in lower case
     * @param string $tool what answers, as the reason names it (`the scratchpad`)
     * @param string $page its page, as the reason names it (`the viewer's own page`)
     */
    public static function refused(array $headers, string $tool, string $page): ?string
    {
        $host = $headers['host'] ?? '';
        if (preg_match('/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/', $host) !== 1) {
            return "$tool answers only on 127.0.0.1 or localhost";
        }
        $origin = $headers['origin'] ?? null;
        if ($origin !== null && $origin !== "http://$host") {
            return "$tool answers only $page";
        }

        return null;
    }

    /**
     * The headers of the request PHP's built-in server is handling, by their names in lower case.
     *
     * @return array<string, string>
     */
    public static function headers(): array
    {
        $headers = [];
        foreach ($_SERVER as $key => $value) {
            if (is_string($key) && is_string($value) && str_starts_with($key, 'HTTP_')) {
                $headers[strtolower(str_replace('_', '-', substr($key, 5)))] = $value;
            }
        }
        if (is_string($_SERVER['CONTENT_TYPE'] ?? null)) {
            $headers['content-type'] = $_SERVER['CONTENT_TYPE'];
        }

        return $headers;
    }
}
