<?php

declare(strict_types=1);

namespace Turnout\Viewer;

/** How a piece of code run in the scratchpad went: its result, what it printed and threw, the runs it kept. */
final readonly class ScratchResult
{
    /**
     * @param ?string $html its result, as HTML (Symfony var-dumper's `HtmlDumper`: a page of its
     *     own, with the dumper's style and script); null when it gave none (it threw)
     * @param string $output what it printed
     * @param ?Thrown $thrown what it threw, if it threw
     * @param list<Document> $documents the runs it kept (`turnout.trace/1`), and the documents of
     *     the pipelines they ran on (`turnout.pipeline/1`)
     */
    public function __construct(
        public ?string $html,
        public string $output = '',
        public ?Thrown $thrown = null,
        public array $documents = [],
    ) {
    }
}
