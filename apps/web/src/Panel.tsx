import {
  type Board,
  BROKEN,
  type Chip,
  endOn,
  pretty,
  type Run,
  shown,
  stagesOf,
  startOn,
  type Trace,
  types,
  type Value,
} from '@pipeline-viewer/core';
import { when } from './time.ts';

/** What the chip selected is, its types, and where each of its errors goes. */
export function Panel({
  board,
  chip,
  onOpen,
  runs,
  trace,
  other,
  fresh,
  onReplay,
  onCompare,
}: {
  board: Board;
  chip: Chip | null;
  onOpen: (chip: Chip) => void;
  /** the runs kept of the pipeline, newest first */
  runs: Run[];
  /** the run replayed */
  trace: Trace | null;
  /** a second run, compared with it */
  other: Trace | null;
  /** runs that came in while the viewer was open */
  fresh: Set<string>;
  onReplay: (id: string) => void;
  onCompare: (id: string) => void;
}) {
  if (chip === null) {
    return (
      <aside className="panel">
        <h2>{board.title}</h2>
        {board.note !== undefined && <p>{board.note}</p>}
        <p className="hint">
          Click a chip to see what it is. Double-click a chip marked <em>⤵ opens</em> to step inside; Esc goes back.
        </p>
        <Legend />
        <Runs runs={runs} trace={trace} other={other} fresh={fresh} onReplay={onReplay} onCompare={onCompare} />
      </aside>
    );
  }
  const { takes, gives, errors } = chip.facts;

  return (
    <aside className="panel">
      <h2>{chip.title}</h2>
      <p className="kind">{chip.subtitle}</p>
      {chip.detail !== undefined && chip.detail !== chip.title && (
        <p>
          <code className="detail">{chip.detail}</code>
        </p>
      )}
      <dl>
        {takes.length > 0 && (
          <>
            <dt>Takes</dt>
            <dd>
              {takes.map((type) => (
                <code key={type} className={chip.kind === 'handler' ? 'error' : undefined}>
                  {type}
                </code>
              ))}
            </dd>
          </>
        )}
        {gives.length > 0 && (
          <>
            <dt>{chip.kind === 'tee' ? 'Passes on' : chip.kind === 'handler' ? 'Recovers with' : 'Gives'}</dt>
            <dd>
              <code>{types(gives)}</code>
            </dd>
          </>
        )}
        {chip.kind !== 'input' && (
          <>
            <dt>{chip.kind === 'output' ? 'Errors leaving' : 'Errors'}</dt>
            <dd>
              {errors.length === 0 && (
                <span className="none">{chip.kind === 'output' ? 'none: every error is handled ✓' : 'none'}</span>
              )}
              <ul className="routes">
                {errors.map(({ name, to }) => (
                  <li key={name}>
                    <code className="error">{name}</code>
                    {name === BROKEN && chip.kind !== 'output' && <span className="none"> if it throws</span>}
                    {chip.kind !== 'output' && <> → {to}</>}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        {chip.kind !== 'input' && chip.kind !== 'output' && (
          <>
            <dt>Exceptions</dt>
            <dd className="exceptions">
              <Exceptions chip={chip} />
            </dd>
          </>
        )}
      </dl>
      {trace !== null && (
        <ThisRun
          chip={chip}
          board={board}
          trace={trace}
          title={other === null ? 'In this run' : `In this run (${trace.label ?? 'replayed'})`}
        />
      )}
      {other !== null && (
        <ThisRun chip={chip} board={board} trace={other} title={`In the other run (${other.label ?? 'compared'})`} />
      )}
      {chip.inside && (
        <button className="open" onClick={() => onOpen(chip)}>
          Step inside ⤵
        </button>
      )}
    </aside>
  );
}

function Legend() {
  return (
    <ul className="legend">
      <li>
        <svg width="34" height="10">
          <line x1="0" y1="5" x2="34" y2="5" className="legend-value" />
        </svg>
        the value rail, with the value's type
      </li>
      <li>
        <svg width="34" height="10">
          <line x1="0" y1="5" x2="34" y2="5" className="legend-error" />
        </svg>
        the error rail, with the errors so far
      </li>
      <li>
        <svg width="34" height="10">
          <line x1="0" y1="5" x2="34" y2="5" className="legend-declined" />
        </svg>
        inside a choose: the input not accepted yet
      </li>
      <li>
        <svg width="34" height="10">
          <circle cx="17" cy="5" r="4" className="legend-hub" />
        </svg>
        where a chip switches rails: a step's errors down, a handler's recovered value up
      </li>
    </ul>
  );
}

/** Whether an exception can come from a chip, and what becomes of it. */
function Exceptions({ chip }: { chip: Chip }) {
  if (chip.facts.errors.some(({ name }) => name === BROKEN)) {
    return <span className="none">if it throws: a ⚡ BrokenPipe (above)</span>;
  }

  return <span className="none">none: it throws nothing (NoThrow, checked by PHPStan)</span>;
}

/**
 * The runs kept of the pipeline, newest first (new ones come in while the viewer is open): pick
 * one to replay; while one is replayed, compare it with another.
 */
function Runs({
  runs,
  trace,
  other,
  fresh,
  onReplay,
  onCompare,
}: {
  runs: Run[];
  trace: Trace | null;
  other: Trace | null;
  fresh: Set<string>;
  onReplay: (id: string) => void;
  onCompare: (id: string) => void;
}) {
  if (runs.length === 0) {
    return (
      <p className="hint runs-none">
        No runs kept. Record them with <code>Pipeline\Trace\Traces</code> and start the viewer with{' '}
        <code>--traces</code> to replay them here.
      </p>
    );
  }

  return (
    <section className="runs">
      <h3>Runs</h3>
      <ul>
        {runs.map((run) => (
          <li key={run.id} className={fresh.has(run.id) ? 'fresh' : ''}>
            <button
              className={`run ${run.id === trace?.id ? 'picked' : ''} ${run.id === other?.id ? 'compared' : ''} ${run.failed ? 'failed' : ''}`}
              onClick={() => onReplay(run.id)}
            >
              <span className="run-when">{when(run.at)}</span>
              <span className="run-outcome">
                {run.failed ? '✖ failed' : run.outcome === 'value' ? '✓' : run.outcome}
              </span>
              <span className="run-result" title={shown(run.result)}>
                {run.label ?? <code>{run.result.type}</code>}
              </span>
              <span className="run-ms">{run.ms} ms</span>
            </button>
            {trace !== null && run.id !== trace.id && (
              <button
                className={`compare ${run.id === other?.id ? 'compared' : ''}`}
                onClick={() => onCompare(run.id)}
                title="Compare the run replayed with this one"
              >
                ⇄
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the chip selected did in the run replayed (the board's Input and Output: what came in, what went out). */
function ThisRun({ chip, board, trace, title }: { chip: Chip; board: Board; trace: Trace; title: string }) {
  if (chip.kind === 'input' || chip.kind === 'output') {
    const value = chip.kind === 'input' ? startOn(board, trace) : endOn(board, trace);

    return (
      <section className="this-run">
        <h3>{title}</h3>
        {value === undefined ? (
          <p className="none">{chip.kind === 'input' ? 'The run did not come here.' : 'Nothing came out yet.'}</p>
        ) : (
          <ValueLine label={chip.kind === 'input' ? 'came in' : 'went out'} value={value} />
        )}
      </section>
    );
  }
  const ids = new Set(stagesOf(chip, board));
  const events = trace.events.filter((event) => ids.has(event.stage));

  return (
    <section className="this-run">
      <h3>{title}</h3>
      {events.length === 0 && <p className="none">It did not run.</p>}
      <ul>
        {events.slice(0, 40).map((event, index) => (
          <li key={index} className={event.event === 'failed' || event.value.error ? 'went-wrong' : ''}>
            <ValueLine
              label={`${event.ms.toFixed(2)} ms ${event.event === 'in' ? 'took' : event.event === 'out' ? 'gave' : 'threw'}`}
              value={event.value}
            />
          </li>
        ))}
      </ul>
      {events.length > 40 && <p className="none">and {events.length - 40} more</p>}
    </section>
  );
}

/** A value of a run: short, and, when the run kept it whole, opening to all of it. */
function ValueLine({ label, value }: { label: string; value: Value }) {
  const wrong = value.error === true || value.broken === true;
  const line = (
    <>
      <span className="event-ms">{label}</span> <code className={wrong ? 'error' : ''}>{shown(value)}</code>
    </>
  );
  if (value.full === undefined || (typeof value.full !== 'object' && shown(value) === String(value.full))) {
    return <p className="value-line">{line}</p>;
  }

  return (
    <details className="value-line">
      <summary>{line}</summary>
      <pre className={wrong ? 'error' : ''}>{pretty(value.full)}</pre>
    </details>
  );
}
