<?php

declare(strict_types=1);

namespace Turnout\Viewer;

use Safe\Exceptions\ExecException;

use function Safe\pcntl_signal;
use function Safe\proc_close;

/**
 * A program run in the foreground (PHP's built-in server), on the
 * terminal's input and output, and stopped with this process: Ctrl+C, a SIGTERM or a SIGHUP sent
 * here is sent on to it, so it never keeps running on its own. Without the pcntl extension only
 * Ctrl+C in the terminal stops both (it reaches the whole process group).
 */
final class Foreground
{
    private function __construct()
    {
    }

    /**
     * @param non-empty-list<string> $command the program and its arguments (no shell)
     * @return int its exit code; 128 + the signal when a signal ended it
     */
    public static function run(array $command): int
    {
        // PHP's own: Safe's version takes the command as a string only (run by a shell)
        $process = proc_open($command, [STDIN, STDOUT, STDERR], $pipes);
        if ($process === false) {
            return 1;
        }
        $signals = function_exists('pcntl_signal') ? [\SIGINT, \SIGTERM, \SIGHUP] : [];
        $before = [];
        $async = $signals === [] ? false : pcntl_async_signals(true);
        foreach ($signals as $signal) {
            $before[$signal] = pcntl_signal_get_handler($signal);
            pcntl_signal($signal, static fn (int $signal): bool => proc_terminate($process, $signal));
        }
        try {
            // the status of an ended process is given once: the call that sees it end keeps it
            $status = proc_get_status($process);
            while ($status['running']) {
                usleep(50_000);
                $status = proc_get_status($process);
            }
        } finally {
            foreach ($before as $signal => $handler) {
                pcntl_signal($signal, $handler);
            }
            if ($signals !== []) {
                pcntl_async_signals($async);
            }
        }
        try {
            proc_close($process);
        } catch (ExecException) {
            // ended already: its status is known
        }

        return $status['signaled'] ? 128 + $status['termsig'] : $status['exitcode'];
    }
}
