/**
 * The scratchpad: a piece of PHP code run in the application by the tool the viewer was started
 * from, its result given as HTML (Symfony var-dumper's), shown in a frame of its own.
 */
import type { Pipeline } from './format.ts';
import type { Trace } from './run.ts';

/** What a piece of code threw: the exception's class, its message, and where. */
export interface Thrown {
  class: string;
  message: string;
  file: string;
  line: number;
}

/** How a piece of code went (`POST /api/scratch`). */
export interface ScratchResult {
  /** its result as HTML (var-dumper's, with its own style and script); null: none (it threw) */
  html: string | null;
  /** what it printed */
  output: string;
  thrown: Thrown | null;
  /** the runs it kept, in the order they ran */
  runs: Trace[];
  /** the pipelines they ran on (the versions they ran on) */
  pipelines: Pipeline[];
}

/** A piece of code kept (`/api/scratch/pieces`): its name, when it was saved last (a Unix time). */
export interface ScratchPiece {
  name: string;
  saved: number;
}

/** What the result's frame says to the viewer: the height of what it shows. */
export interface ResultHeight {
  scratchHeight: number;
}

export function isResultHeight(data: unknown): data is ResultHeight {
  return (
    typeof data === 'object' &&
    data !== null &&
    'scratchHeight' in data &&
    typeof data.scratchHeight === 'number' &&
    Number.isFinite(data.scratchHeight)
  );
}

/**
 * The page a result's HTML is shown in, in a frame sandboxed to run scripts only (no access to the
 * viewer's page, its storage or the server's addresses: an origin of its own): var-dumper folds and
 * unfolds values with its own script. Its policy lets nothing load (no requests, images or fonts)
 * but the inline style and scripts; it tells the viewer its height, so the frame is as tall as
 * what it shows.
 */
export function resultPage(html: string): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<style>html, body { margin: 0; background: #18171b; } body { display: flow-root; } body > pre.sf-dump { margin: 0; }</style>
</head>
<body>
${html}
<script>
(function () {
  var tell = function () {
    var scrollbar = document.documentElement.scrollWidth > window.innerWidth ? 16 : 0;
    parent.postMessage({ scratchHeight: Math.ceil(document.body.getBoundingClientRect().height) + scrollbar }, '*');
  };
  // every change of size (var-dumper's script laying the dump out, a value folded or unfolded)
  var observer = new ResizeObserver(tell);
  observer.observe(document.body);
  observer.observe(document.documentElement);
  window.addEventListener('load', tell);
  tell();
})();
</script>
</body>
</html>
`;
}
