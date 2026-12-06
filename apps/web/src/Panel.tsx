import { type Board, BROKEN, type Chip, types } from '@pipeline-viewer/core';

/** What the chip selected is, its types, and where each of its errors goes. */
export function Panel({ board, chip, onOpen }: { board: Board; chip: Chip | null; onOpen: (chip: Chip) => void }) {
  if (chip === null) {
    return (
      <aside className="panel">
        <h2>{board.title}</h2>
        {board.note !== undefined && <p>{board.note}</p>}
        <p className="hint">
          Click a chip to see what it is. Double-click a chip marked <em>⤵ opens</em> to step inside; Esc goes back.
        </p>
        <Legend />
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
        {chip.kind !== 'input' && (
          <>
            <dt>Exceptions</dt>
            <dd className="exceptions">
              <Exceptions chip={chip} />
            </dd>
          </>
        )}
      </dl>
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
        where a chip reads its rail: a step switches errors down, a handler switches what it recovers up
      </li>
    </ul>
  );
}

/** Whether an exception can come from a chip, and what becomes of it. */
function Exceptions({ chip }: { chip: Chip }) {
  const { escapes, errors } = chip.facts;
  if (chip.kind === 'output') {
    return escapes.length === 0 ? (
      <span className="none">none can leave the run ✓</span>
    ) : (
      <>
        <span className="warn">may leave the run from:</span>
        <ul className="routes">
          {escapes.map((title) => (
            <li key={title}>{title}</li>
          ))}
        </ul>
      </>
    );
  }
  if (escapes.length === 1 && escapes[0] === chip.title) {
    return (
      <span className="warn">if it throws, the exception is not caught: it leaves the run, thrown to the caller</span>
    );
  }
  if (escapes.length > 0) {
    return <span className="warn">may leave the run from inside it: {escapes.join(', ')}</span>;
  }
  if (errors.some(({ name }) => name === BROKEN)) {
    return <span className="none">if it throws: a ⚡ BrokenPipe (above)</span>;
  }

  return <span className="none">none: it throws nothing (NoThrow, checked by PHPStan)</span>;
}
