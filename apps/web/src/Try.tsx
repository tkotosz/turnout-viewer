import {
  cellsOf,
  type Expectation,
  expectationOf,
  gherkinOf,
  groupOf,
  moved,
  movedTo,
  newStep,
  scenarioOf,
  type ScenarioStep,
  scenarioTitleOf,
  type StepDefinition,
  type StepKeyword,
  type StepOutcome,
  tableOf,
  type Trace,
  tryFrom,
  type TryResult,
  type TryStep,
} from '@turnout-viewer/core';
import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import { openInAddress, setOpenInAddress } from './address.ts';
import { answerOf } from './answer.ts';
import { KeptRuns } from './KeptRuns.tsx';

const KEYWORDS: StepKeyword[] = ['Given', 'When', 'Then'];

/** What a try keeps in this browser tab while it is open: a reload finds the panel as it was. */
interface Kept {
  steps: TryStep[];
  title: string;
  note: string | null;
  result: TryResult | null;
  /** the steps the result is of: each step's outcome is shown while the try's are the same */
  ran: TryStep[] | null;
}

const KEY = 'turnout-viewer.try';

function keptAtFirst(): Kept {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as Kept | null;
    if (kept !== null && Array.isArray(kept.steps)) {
      return { ...kept, ran: kept.ran ?? null };
    }
  } catch {
    // nothing kept, or not readable: an empty try
  }

  return { steps: [], title: '', note: null, result: null, ran: null };
}

/**
 * Trying a scenario, when the server offers it (started with `Tries`): the steps the tests define,
 * the try being put together, and how its last run went.
 */
export function useTries() {
  /** whether the server offers tries: unknown until it answers */
  const [offered, setOffered] = useState<boolean | null>(null);
  const [definitions, setDefinitions] = useState<StepDefinition[] | null>(null);
  const [definitionsError, setDefinitionsError] = useState<string | null>(null);
  const [open, setOpen] = useState<boolean>(() => openInAddress('try'));
  const [kept, setKept] = useState<Kept>(keptAtFirst);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const keep = useCallback((change: Partial<Kept>): void => {
    setKept((before) => {
      const next = { ...before, ...change };
      try {
        window.sessionStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // too big to keep: kept until the tab is reloaded
      }

      return next;
    });
  }, []);

  // the steps defined: asked again each time the panel opens (a step added to the tests comes in)
  const loadDefinitions = useCallback((): void => {
    fetch('/api/try/steps')
      .then((response) => answerOf<StepDefinition[]>(response))
      .then(
        (answer) => {
          if (answer.ok) {
            setOffered(true);
            setDefinitions(answer.data);
            setDefinitionsError(null);
          } else if (answer.status === 404) {
            setOffered(false);
          } else {
            // offered, but the steps can't be listed: said in the panel
            setOffered(true);
            setDefinitionsError(answer.error);
          }
        },
        () => setOffered(false),
      );
  }, []);
  useEffect(loadDefinitions, [loadDefinitions]);

  const show = (shown: boolean): void => {
    setOpenInAddress('try', shown);
    setOpen(shown);
    if (shown) {
      loadDefinitions();
    }
  };

  /** Runs the try: its result, or null when it could not be run (the panel says why). */
  const run = async (): Promise<TryResult | null> => {
    setRunning(true);
    setError(null);
    try {
      const answer = await answerOf<TryResult>(
        await fetch('/api/try', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: gherkinOf(kept.steps),
        }),
      );
      if (!answer.ok) {
        setError(answer.error);

        return null;
      }
      keep({ result: answer.data, ran: kept.steps });

      return answer.data;
    } catch (failure) {
      setError(String(failure));

      return null;
    } finally {
      setRunning(false);
    }
  };

  /** The panel filled from an example's scenario, found by the example's label. */
  const fromExample = async (label: string): Promise<void> => {
    show(true);
    setError(null);
    const answer = await answerOf<ScenarioStep[]>(
      await fetch(`/api/try/scenario?title=${encodeURIComponent(label)}`),
    ).catch((failure: unknown) => ({ ok: false as const, status: 0, error: String(failure) }));
    if (!answer.ok) {
      keep({ note: `Not filled from “${label}”: ${answer.error}.` });

      return;
    }
    const { steps, leftOut } = tryFrom(answer.data);
    keep({
      steps,
      title: scenarioTitleOf(label),
      result: null,
      ran: null,
      note:
        leftOut.length > 0
          ? `Left out, as no step defines them: ${leftOut.map((line) => `${line.keyword} ${line.text}`).join('; ')}.`
          : null,
    });
  };

  return {
    offered,
    definitions,
    definitionsError,
    open,
    show,
    ...kept,
    running,
    error,
    setSteps: (steps: TryStep[]) => keep({ steps }),
    setTitle: (title: string) => keep({ title }),
    clear: () => keep({ steps: [], title: '', note: null, result: null, ran: null }),
    run,
    fromExample,
  };
}

export type Tries = ReturnType<typeof useTries>;

/** How a step definition reads in the picker: its text, its placeholders as `:name`. */
function readable(definition: StepDefinition): string {
  const line = definition.parts
    .map((part) => ('text' in part ? part.text : part.turnip ? `:${part.placeholder}` : `‹${part.placeholder}›`))
    .join('');

  return definition.argument === null ? line : `${line} (${definition.argument === 'table' ? 'a table' : 'a text'})`;
}

/** The step definitions by their group (the part of the tests defining them), in the order first met. */
function grouped(definitions: StepDefinition[]): [string, { definition: StepDefinition; index: number }[]][] {
  const groups = new Map<string, { definition: StepDefinition; index: number }[]>();
  definitions.forEach((definition, index) => {
    const group = groupOf(definition);
    groups.set(group, [...(groups.get(group) ?? []), { definition, index }]);
  });

  return [...groups].map(([group, members]) => [
    group,
    KEYWORDS.flatMap((keyword) => members.filter((member) => member.definition.keyword === keyword)),
  ]);
}

/** What a run gave: its value's type, its error, or what it threw. */
function outputOf(run: Trace): string {
  if (run.outcome === 'error') {
    return `${run.result.type} error`;
  }
  if (run.outcome === 'thrown') {
    return `threw ${run.result.type}`;
  }

  return run.result.type;
}

const OUTCOME_WORDS: Record<StepOutcome, string> = {
  passed: 'passed',
  failed: 'failed',
  skipped: 'not run',
  undefined: 'no step defines it',
  pending: 'not written yet',
};

/** The expectation line: what the Thens said, apart from how the runs ended. */
function expectationLine(expectation: Expectation, steps: TryStep[]): { text: string; className: string } {
  const named = (index: number): string => {
    const step = steps[index];

    return step === undefined ? `step ${index + 1}` : `${step.definition.keyword} (step ${index + 1})`;
  };
  switch (expectation.kind) {
    case 'none':
      return { text: 'none, no Then to check', className: 'none' };
    case 'match':
      return { text: '✓ match', className: 'match' };
    case 'not-match':
      return { text: `✖ not match, at the ${named(expectation.step)}`, className: 'not-match' };
    case 'broke':
      return {
        text: `not checked: the ${named(expectation.step)} ${OUTCOME_WORDS[expectation.outcome]}`,
        className: 'not-match',
      };
    case 'unknown':
      return { text: "✖ failed (see Behat's output)", className: 'not-match' };
  }
}

/**
 * The Try panel: a scenario put together from the steps the tests define (never typed as free
 * text), each placeholder a field, a table a grid, run by the application's tests; what its runs
 * gave and what its Thens said, apart; its runs replayed on their boards, Behat's output folded.
 */
export function TryPanel({
  tries,
  width,
  replaying,
  onRun,
  onReplay,
}: {
  tries: Tries;
  /** the panel's width, dragged on its edge */
  width: number;
  /** the run replayed, if it is one of the try's */
  replaying: string | null;
  onRun: () => void;
  onReplay: (run: Trace) => void;
}) {
  const { steps, setSteps, definitions, result } = tries;
  const [copied, setCopied] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [dragged, setDragged] = useState<number | null>(null);
  // each step's outcome, while the steps are those the result is of
  const outcomes =
    result !== null && tries.ran !== null && gherkinOf(tries.ran) === gherkinOf(steps) ? (result.steps ?? []) : [];

  const change = (index: number, step: TryStep): void => setSteps(steps.map((s, i) => (i === index ? step : s)));
  const add = (key: string): void => {
    const definition = definitions?.[Number(key)];
    if (definition !== undefined) {
      setSteps([...steps, newStep(definition)]);
    }
  };
  const copy = (): void => {
    const text = scenarioOf(tries.title, steps);
    setCopied(text);
    navigator.clipboard.writeText(text).then(
      () => setCopyFailed(false),
      () => setCopyFailed(true),
    );
  };
  const last = result?.runs[result.runs.length - 1];
  const expectation =
    result === null || tries.ran === null ? null : expectationLine(expectationOf(tries.ran, result), tries.ran);

  return (
    <aside className="try" aria-label="Try a scenario" style={{ '--try-width': `${width}px` } as CSSProperties}>
      <header className="try-head">
        <h2>Try a scenario</h2>
        <button className="close" onClick={() => tries.show(false)} aria-label="Close the Try panel" title="Close">
          ✕
        </button>
      </header>
      <p className="hint">Givens set the state, a When acts, Thens check: run as the tests run.</p>
      <label className="try-title">
        Title
        <input
          value={tries.title}
          placeholder="what the scenario shows"
          onChange={(event) => tries.setTitle(event.target.value)}
        />
      </label>
      {tries.note !== null && <p className="try-note">{tries.note}</p>}
      {tries.definitionsError !== null && (
        <p className="problem">The steps can't be listed: {tries.definitionsError}</p>
      )}
      {steps.length === 0 ? (
        <p className="none">No steps yet: add one below, or use “Try from here” on an example.</p>
      ) : (
        <ol className="try-steps">
          {steps.map((step, index) => (
            <TryStepRow
              key={index}
              step={step}
              outcome={outcomes[index] ?? null}
              dropping={dragged !== null && dragged !== index}
              onChange={(changed) => change(index, changed)}
              onMove={(by) => setSteps(moved(steps, index, by))}
              onDrag={() => setDragged(index)}
              onDragEnd={() => setDragged(null)}
              onDrop={() => {
                if (dragged !== null) {
                  setSteps(movedTo(steps, dragged, index));
                }
                setDragged(null);
              }}
              onRemove={() => setSteps(steps.filter((_, i) => i !== index))}
            />
          ))}
        </ol>
      )}
      <select
        className="try-add"
        aria-label="Add a step"
        value=""
        onChange={(event) => add(event.target.value)}
        disabled={definitions === null || definitions.length === 0}
      >
        <option value="">{definitions === null ? 'Loading the steps…' : '+ Add a step…'}</option>
        {definitions !== null &&
          grouped(definitions).map(([group, members]) => (
            <optgroup key={group} label={group}>
              {members.map(({ definition, index }) => (
                <option key={index} value={index} title={definition.pattern}>
                  {definition.keyword} {readable(definition)}
                </option>
              ))}
            </optgroup>
          ))}
      </select>
      <div className="try-actions">
        <button className="try-run primary" onClick={onRun} disabled={steps.length === 0 || tries.running}>
          {tries.running ? 'Running…' : 'Run'}
        </button>
        <button className="try-copy" onClick={copy} disabled={steps.length === 0}>
          Copy as scenario
        </button>
        <button onClick={tries.clear} disabled={steps.length === 0 && result === null}>
          Clear
        </button>
      </div>
      {copied !== null && (
        <div className="try-copied">
          <p className="hint">
            {copyFailed
              ? 'Not copied (the browser did not allow it): select it here, and paste it into the feature file.'
              : 'Copied: paste it into the feature file.'}
          </p>
          {copyFailed && <textarea readOnly value={copied} rows={copied.split('\n').length} />}
        </div>
      )}
      {tries.error !== null && <p className="problem">The try was not run: {tries.error}</p>}
      {result !== null && expectation !== null && (
        <section className="try-result">
          <dl className="try-verdict">
            <dt>Pipeline output</dt>
            <dd className={last === undefined ? 'none' : last.outcome === 'value' && !last.failed ? 'value' : 'error'}>
              {last === undefined ? 'no run kept' : `${outputOf(last)} (${last.pipeline})`}
            </dd>
            <dt>Scenario expectation</dt>
            <dd className={expectation.className}>{expectation.text}</dd>
          </dl>
          <KeptRuns runs={result.runs} replaying={replaying} onReplay={onReplay} outputOf={outputOf} />
          <details className="try-behat">
            <summary>Behat's output</summary>
            <pre className="try-output">{result.output}</pre>
          </details>
        </section>
      )}
    </aside>
  );
}

/**
 * A step of the try: a handle to drag it by (arrow keys move it too), its keyword, its text with a
 * field for each placeholder, its table as a grid or its text, and how it went in the last run.
 */
function TryStepRow({
  step,
  outcome,
  dropping,
  onChange,
  onMove,
  onDrag,
  onDragEnd,
  onDrop,
  onRemove,
}: {
  step: TryStep;
  outcome: StepOutcome | null;
  /** another step is being dragged: this one takes it when dropped on */
  dropping: boolean;
  onChange: (step: TryStep) => void;
  onMove: (by: -1 | 1) => void;
  onDrag: () => void;
  onDragEnd: () => void;
  onDrop: () => void;
  onRemove: () => void;
}) {
  const { definition } = step;
  const [over, setOver] = useState(false);
  let field = 0;

  return (
    <li
      className={`try-step ${over ? 'drop-here' : ''} ${outcome === null ? '' : `outcome-${outcome}`}`}
      onDragOver={(event) => {
        if (dropping) {
          event.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onDrop();
      }}
    >
      <button
        className="try-handle"
        draggable
        aria-label="Drag to move the step; or the up and down arrow keys"
        title="Drag to move the step (or ↑ ↓)"
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move';
          const row = event.currentTarget.parentElement;
          if (row !== null) {
            event.dataTransfer.setDragImage(row, 12, 12);
          }
          onDrag();
        }}
        onDragEnd={onDragEnd}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            onMove(event.key === 'ArrowUp' ? -1 : 1);
          }
        }}
      >
        ≡
      </button>
      <div className="try-line" title={definition.pattern}>
        <b className={`try-keyword ${definition.keyword.toLowerCase()}`}>{definition.keyword}</b>{' '}
        {definition.parts.map((part, index) => {
          if ('text' in part) {
            return <span key={index}>{part.text}</span>;
          }
          const at = field++;
          const value = step.values[at] ?? '';

          return (
            <input
              key={index}
              className="try-value"
              aria-label={part.placeholder}
              placeholder={part.placeholder}
              value={value}
              size={Math.max(4, value.length + 1)}
              onChange={(event) =>
                onChange({ ...step, values: step.values.map((v, i) => (i === at ? event.target.value : v)) })
              }
            />
          );
        })}
        {outcome !== null && outcome !== 'passed' && (
          <span className={`try-outcome ${outcome}`}> {OUTCOME_WORDS[outcome]}</span>
        )}
      </div>
      <span className="try-step-actions">
        {outcome === 'passed' && (
          <span className="try-outcome passed" title="passed">
            ✓
          </span>
        )}
        <button onClick={onRemove} aria-label="Remove the step" title="Remove the step">
          ✕
        </button>
      </span>
      {definition.argument === 'table' && (
        <TableGrid table={step.argument} onChange={(argument) => onChange({ ...step, argument })} />
      )}
      {definition.argument === 'text' && (
        <textarea
          className="try-argument"
          aria-label="Its text"
          placeholder="its text"
          rows={Math.max(3, step.argument.split('\n').length)}
          value={step.argument}
          onChange={(event) => onChange({ ...step, argument: event.target.value })}
        />
      )}
    </li>
  );
}

/**
 * A step's table as a grid: a field per cell, the first row its header; rows and columns added
 * and removed. Kept as the table's rows (`| … |`), written back on each change.
 */
function TableGrid({ table, onChange }: { table: string; onChange: (table: string) => void }) {
  // the cells as typed (a space at a cell's end kept while typing), read again when the table changes from outside
  const [source, setSource] = useState(table);
  const [cells, setCells] = useState<string[][]>(() => gridOf(table));
  if (table !== source) {
    setSource(table);
    setCells(gridOf(table));
  }
  const columns = Math.max(1, ...cells.map((row) => row.length));
  const write = (next: string[][]): void => {
    const written = tableOf(next);
    setCells(next);
    setSource(written);
    onChange(written);
  };
  const set = (row: number, column: number, value: string): void =>
    write(
      cells.map((cellsOfRow, r) =>
        r !== row
          ? cellsOfRow
          : Array.from({ length: columns }, (_, c) => (c === column ? value : (cellsOfRow[c] ?? ''))),
      ),
    );

  return (
    <div className="try-table">
      <table>
        <tbody>
          {cells.map((row, r) => (
            <tr key={r} className={r === 0 ? 'header' : ''}>
              {Array.from({ length: columns }, (_, c) => (
                <td key={c}>
                  <input
                    aria-label={r === 0 ? `Column ${c + 1}'s name` : `Row ${r}, ${cells[0]?.[c] ?? `column ${c + 1}`}`}
                    placeholder={r === 0 ? 'column' : ''}
                    value={row[c] ?? ''}
                    size={Math.max(4, ...cells.map((each) => (each[c] ?? '').length + 1))}
                    onChange={(event) => set(r, c, event.target.value)}
                  />
                </td>
              ))}
              <td className="try-table-remove">
                {cells.length > 1 && (
                  <button
                    onClick={() => write(cells.filter((_, i) => i !== r))}
                    aria-label={r === 0 ? 'Remove the header row' : `Remove row ${r}`}
                    title="Remove the row"
                  >
                    ✕
                  </button>
                )}
              </td>
            </tr>
          ))}
          {columns > 1 && (
            <tr className="try-table-columns">
              {Array.from({ length: columns }, (_, c) => (
                <td key={c}>
                  <button
                    onClick={() => write(cells.map((row) => row.filter((_, i) => i !== c)))}
                    aria-label={`Remove column ${c + 1}`}
                    title="Remove the column"
                  >
                    ✕
                  </button>
                </td>
              ))}
              <td />
            </tr>
          )}
        </tbody>
      </table>
      <span className="try-table-add">
        <button onClick={() => write([...cells, Array.from({ length: columns }, () => '')])}>+ Row</button>
        <button
          onClick={() => write(cells.map((row) => [...Array.from({ length: columns }, (_, c) => row[c] ?? ''), '']))}
        >
          + Column
        </button>
      </span>
    </div>
  );
}

/** A table's cells for the grid: a header row and a row to fill when it has none. */
function gridOf(table: string): string[][] {
  const cells = cellsOf(table);

  return cells.length === 0 ? [[''], ['']] : cells;
}
