import {
  gherkinOf,
  moved,
  newStep,
  scenarioOf,
  type ScenarioStep,
  scenarioTitleOf,
  type StepDefinition,
  type StepKeyword,
  type Trace,
  tryFrom,
  type TryResult,
  type TryStep,
} from '@turnout-viewer/core';
import { useCallback, useEffect, useState } from 'react';

const KEYWORDS: StepKeyword[] = ['Given', 'When', 'Then'];

/** What the server answered: its JSON, or its status and what it said was wrong. */
async function answerOf<T>(
  response: Response,
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error =
      typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : response.statusText;

    return { ok: false, status: response.status, error };
  }

  return { ok: true, data: body as T };
}

/** What a try keeps in this browser tab while it is open: a reload finds the panel as it was. */
interface Kept {
  steps: TryStep[];
  title: string;
  note: string | null;
  result: TryResult | null;
}

const KEY = 'turnout-viewer.try';

function keptAtFirst(): Kept {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as Kept | null;
    if (kept !== null && Array.isArray(kept.steps)) {
      return kept;
    }
  } catch {
    // nothing kept, or not readable: an empty try
  }

  return { steps: [], title: '', note: null, result: null };
}

/** Whether the address says the panel is open (`?try`), and saying so. */
function openInAddress(): boolean {
  return new URLSearchParams(window.location.search).has('try');
}

function setOpenInAddress(open: boolean): void {
  const query = new URLSearchParams(window.location.search);
  if (open) {
    query.set('try', '');
  } else {
    query.delete('try');
  }
  const search = query.toString().replace(/=(&|$)/g, '$1');
  window.history.replaceState(null, '', `${window.location.pathname}${search === '' ? '' : `?${search}`}`);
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
  const [open, setOpen] = useState<boolean>(openInAddress);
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
    setOpenInAddress(shown);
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
      keep({ result: answer.data });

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
      note:
        `From “${label}”, its Thens left out.` +
        (leftOut.length > 0
          ? ` Left out too, as no step defines them: ${leftOut.map((line) => `${line.keyword} ${line.text}`).join('; ')}.`
          : ''),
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
    clear: () => keep({ steps: [], title: '', note: null, result: null }),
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

/**
 * The Try panel: a scenario put together from the steps the tests define (never typed as free
 * text), each placeholder a field, run by the application's tests; its runs replayed on their
 * boards, Behat's output under the steps.
 */
export function TryPanel({
  tries,
  replaying,
  onRun,
  onReplay,
}: {
  tries: Tries;
  /** the run replayed, if it is one of the try's */
  replaying: string | null;
  onRun: () => void;
  onReplay: (run: Trace) => void;
}) {
  const { steps, setSteps, definitions, result } = tries;
  const [copied, setCopied] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const gherkin = gherkinOf(steps);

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

  return (
    <aside className="try" aria-label="Try a scenario">
      <header className="try-head">
        <h2>Try a scenario</h2>
        <button className="close" onClick={() => tries.show(false)} aria-label="Close the Try panel" title="Close">
          ✕
        </button>
      </header>
      <p className="hint">
        Steps the tests define, run as the tests run (Behat, on the tests' in-memory adapters): the Givens set the
        state, a When acts, the Thens (if any) check. The runs it keeps are replayed on their boards.
      </p>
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
              first={index === 0}
              last={index === steps.length - 1}
              onChange={(changed) => change(index, changed)}
              onMove={(by) => setSteps(moved(steps, index, by))}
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
          KEYWORDS.map((keyword) => (
            <optgroup key={keyword} label={keyword}>
              {definitions.map((definition, index) =>
                definition.keyword === keyword ? (
                  <option key={index} value={index} title={definition.pattern}>
                    {keyword} {readable(definition)}
                  </option>
                ) : null,
              )}
            </optgroup>
          ))}
      </select>
      <h3>Gherkin</h3>
      <pre className="try-gherkin" aria-label="The try as Gherkin">
        {gherkin === '' ? ' ' : gherkin}
      </pre>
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
      <label className="try-title">
        Title, for “Copy as scenario”
        <input
          value={tries.title}
          placeholder="what the scenario shows"
          onChange={(event) => tries.setTitle(event.target.value)}
        />
      </label>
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
      {result !== null && (
        <section className={`try-result ${result.passed ? 'passed' : 'failed'}`}>
          <h3>{result.passed ? '✓ Passed' : '✖ Failed'}</h3>
          {result.runs.length === 0 ? (
            <p className="none">It kept no runs.</p>
          ) : (
            <ul className="try-runs">
              {result.runs.map((run) => (
                <li key={`${run.pipeline}/${run.id}`}>
                  <button
                    className={`run ${run.id === replaying ? 'picked' : ''} ${run.failed ? 'failed' : ''}`}
                    onClick={() => onReplay(run)}
                    title="Replay it on its board"
                  >
                    <span className="run-when">{run.pipeline}</span>
                    <span className="run-outcome">
                      {run.failed ? '✖ failed' : run.outcome === 'value' ? '✓' : run.outcome}
                    </span>
                    <span className="run-result">{run.label ?? <code>{run.result.type}</code>}</span>
                    <span className="run-ms">{run.ms} ms</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <h3>Behat's output</h3>
          <pre className="try-output">{result.output}</pre>
        </section>
      )}
    </aside>
  );
}

/** A step of the try: its keyword, its text with a field for each placeholder, its table or text. */
function TryStepRow({
  step,
  first,
  last,
  onChange,
  onMove,
  onRemove,
}: {
  step: TryStep;
  first: boolean;
  last: boolean;
  onChange: (step: TryStep) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { definition } = step;
  let field = 0;

  return (
    <li className="try-step">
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
      </div>
      {definition.argument !== null && (
        <textarea
          className="try-argument"
          aria-label={definition.argument === 'table' ? 'Its table' : 'Its text'}
          placeholder={definition.argument === 'table' ? '| name | email |\n| ada  | ada@example.com |' : 'its text'}
          rows={Math.max(3, step.argument.split('\n').length)}
          value={step.argument}
          onChange={(event) => onChange({ ...step, argument: event.target.value })}
        />
      )}
      <span className="try-step-actions">
        <button onClick={() => onMove(-1)} disabled={first} aria-label="Move up" title="Move up">
          ↑
        </button>
        <button onClick={() => onMove(1)} disabled={last} aria-label="Move down" title="Move down">
          ↓
        </button>
        <button onClick={onRemove} aria-label="Remove" title="Remove">
          ✕
        </button>
      </span>
    </li>
  );
}
