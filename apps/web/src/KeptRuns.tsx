import type { Trace } from '@turnout-viewer/core';

/** The runs a try or a piece of code kept, in the order they ran: each replayed on its board when clicked. */
export function KeptRuns({
  runs,
  replaying,
  onReplay,
  outputOf,
}: {
  runs: Trace[];
  /** what a run gave, as the list says it */
  outputOf: (run: Trace) => string;
  /** the run replayed, if it is one of these */
  replaying: string | null;
  onReplay: (run: Trace) => void;
}) {
  if (runs.length === 0) {
    return <p className="none">It kept no runs.</p>;
  }

  return (
    <ul className="kept-runs">
      {runs.map((run) => (
        <li key={`${run.pipeline}/${run.id}`}>
          <button
            className={`run ${run.id === replaying ? 'picked' : ''} ${run.failed ? 'failed' : ''}`}
            onClick={() => onReplay(run)}
            title="Replay it on its board"
          >
            <span className="run-when">{run.pipeline}</span>
            <span className={`run-outcome ${run.outcome}`}>{run.failed ? '✖ broke' : outputOf(run)}</span>
            <span className="run-result">{run.label ?? ''}</span>
            <span className="run-ms">{run.ms} ms</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
