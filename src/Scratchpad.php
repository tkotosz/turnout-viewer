<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/**
 * A scratchpad in the viewer: a piece of PHP code run in the application (its container booted,
 * with a services file laid over it, or none), giving its result as HTML, what it printed, what it
 * threw, and the runs it kept, replayed on their boards; and the pieces of code kept, to pick up
 * again. A tool that can run code in the application implements it (the framework's `turnout
 * view`, in development) and gives it to the `Server`; a viewer given none shows no scratchpad,
 * and runs nothing.
 *
 * The server checks what it hands over: a services file is one of `servicesFiles()`, a piece's
 * name is a few letters, digits, `.`, `_` and `-` (see Server::PIECE_NAME), and only requests made
 * on 127.0.0.1 (or localhost) by the viewer's own page reach it.
 */
interface Scratchpad
{
    /**
     * The services files that can be laid over the application's container, as the project names
     * them (`tests/services.php`); the viewer offers them, and none.
     *
     * @return list<string>
     */
    public function servicesFiles(): array;

    /**
     * Runs a piece of code, as typed at the shell's prompt (no `<?php`): in a new process, so a
     * change to the application's code is in the next run.
     *
     * @param ?string $services the services file laid over the container, one of
     *     `servicesFiles()`; null: none, the container as the application boots it
     */
    public function run(string $code, ?string $services): ScratchResult;

    /**
     * The pieces of code kept, the one saved last first.
     *
     * @return list<ScratchPiece>
     */
    public function saved(): array;

    /** The code of the piece kept under a name; null when there is none. */
    public function load(string $name): ?string;

    /** Keeps a piece of code under a name, replacing the one kept under it before. */
    public function save(string $name, string $code): void;
}
