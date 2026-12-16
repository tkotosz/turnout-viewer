<?php

declare(strict_types=1);

namespace Turnout\Viewer\Planner;

use Turnout\Viewer\Foreground;

use function Safe\fwrite;
use function Safe\putenv;
use function Safe\realpath;

/**
 * The planner started on a project, served by PHP's built-in server on 127.0.0.1 until Ctrl+C:
 * what `vendor/bin/turnout-planner` runs, and a tool starting it on its project (the framework's
 * `turnout plan`) calls `Planner::start($root, $port, $autoload)`. Refused in a project whose
 * `APP_ENV` is `prod`.
 */
final class Planner
{
    public const int PORT = 8071;

    public const string USAGE = <<<'TEXT'
        Usage: turnout-planner [--port 8071] [<project folder>]

        Serves the planner on http://127.0.0.1:<port>, on the project in the folder given (the
        current one by default): its components found in its own namespaces (autoload.psr-4), the
        drafts kept in var/planner/, the code written into its folders. For development only:
        refused when the project's APP_ENV is prod.
        TEXT;

    private function __construct()
    {
    }

    /**
     * @param string $root the project's folder
     * @param string $autoload the Composer autoloader the planner's server loads (the project's,
     *     with this package in it); the project's own `vendor/autoload.php` is loaded too
     * @return int the exit code: the server's, or 1 when it was not started
     */
    public static function start(string $root, int $port, string $autoload): int
    {
        $project = Project::of(is_dir($root) ? realpath($root) : $root);
        if (is_string($project)) {
            fwrite(STDERR, "turnout-planner: $project\n");

            return 1;
        }
        if ($project->inProduction()) {
            fwrite(STDERR, "turnout-planner: the planner is for development, and this project's APP_ENV is prod\n");

            return 1;
        }
        // what the router (bin/planner-router.php) serves, in its environment
        putenv("TURNOUT_PLANNER_AUTOLOAD=$autoload");
        putenv("TURNOUT_PLANNER_ROOT=$project->root");
        echo "The planner, on http://127.0.0.1:$port, planning in $project->root (Ctrl+C to stop)\n";

        $router = dirname(__DIR__, 2) . '/bin/planner-router.php';

        return Foreground::run([PHP_BINARY, '-q', '-S', "127.0.0.1:$port", $router]);
    }

    /**
     * What `turnout-planner` was started with: the port and the project's folder.
     *
     * @param list<string> $arguments
     * @return array{port: int, root: string}|string the options, or what is wrong with the arguments
     */
    public static function options(array $arguments, string $folder): array|string
    {
        $port = self::PORT;
        $root = null;
        for ($index = 0; $index < count($arguments); $index++) {
            $argument = $arguments[$index];
            if ($argument === '--port') {
                $value = $arguments[++$index] ?? '';
                $port = (int) $value;
                if (!ctype_digit($value) || $port < 1 || $port > 65535) {
                    return "--port takes a number: \"$value\"";
                }
            } elseif (str_starts_with($argument, '--')) {
                return "no option $argument";
            } elseif ($root !== null) {
                return 'one project folder only';
            } else {
                $root = str_starts_with($argument, '/') ? $argument : "$folder/$argument";
            }
        }

        return ['port' => $port, 'root' => $root ?? $folder];
    }
}
