import { type Board, type Chip, types } from '@pipeline-viewer/core';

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
  const titleOf = (id: string): string => board.chips.find((c) => c.id === id)?.title ?? id;
  const value = chip.outputs.filter((pin) => pin.track === 'value').map((pin) => pin.label);
  const errors = chip.outputs.filter((pin) => pin.track === 'error');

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
        {chip.inputs.length > 0 && (
          <>
            <dt>Takes</dt>
            <dd>
              {chip.inputs.map((pin) => (
                <code key={pin.id}>{pin.label}</code>
              ))}
            </dd>
          </>
        )}
        {value.length > 0 && (
          <>
            <dt>{chip.kind === 'tee' ? 'Passes on' : chip.kind === 'handler' ? 'Recovers with' : 'Gives'}</dt>
            <dd>
              <code>{types(value)}</code>
            </dd>
          </>
        )}
        {errors.length > 0 && (
          <>
            <dt>Errors</dt>
            <dd>
              <ul className="routes">
                {errors.map((pin) => {
                  const wire = board.wires.find((w) => w.from.chip === chip.id && w.from.pin === pin.id);
                  const to =
                    wire === undefined
                      ? '—'
                      : wire.to.chip === 'errors'
                        ? 'leaves the pipeline'
                        : wire.track === 'declined'
                          ? `not accepted: on to ${titleOf(wire.to.chip)}`
                          : titleOf(wire.to.chip);

                  return (
                    <li key={pin.id}>
                      <code className="error">{pin.label}</code> → {to}
                    </li>
                  );
                })}
              </ul>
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
        the value track
      </li>
      <li>
        <svg width="34" height="10">
          <line x1="0" y1="5" x2="34" y2="5" className="legend-error" />
        </svg>
        an error, to the handler that takes it
      </li>
      <li>
        <svg width="34" height="10">
          <line x1="0" y1="5" x2="34" y2="5" className="legend-declined" />
        </svg>
        not accepted: on to the next choice
      </li>
    </ul>
  );
}
