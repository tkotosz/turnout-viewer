import {
  type Chip,
  chipOf,
  boardsAlong,
  chipByKey,
  chipKey,
  keysTo,
  type Pipeline,
  pipelineBoard,
  progressOf,
  type Run,
  runOn,
  sameVersion,
  shown,
  type Trace,
  upTo,
  type Wire,
  wiresOn,
  withoutBroken,
} from '@turnout-viewer/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BoardView } from './BoardView.tsx';
import { Panel } from './Panel.tsx';
import { ScratchPane, useScratchpad } from './Scratch.tsx';
import { TryPanel, useTries } from './Try.tsx';
import { when } from './time.ts';

type Loaded<T> = { state: 'loading' } | { state: 'failed'; error: string } | { state: 'ready'; data: T };

/** What the server answered instead: its status, and what it said. */
class Refused extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const body: unknown = await response.json();
  if (!response.ok) {
    const error =
      typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : response.statusText;
    throw new Refused(error, response.status);
  }

  return body as T;
}

/**
 * Where someone is, as the address keeps it (reloading or sharing it lands in the same place):
 * `/<pipeline>/<chip key>/<chip key>?chip=<key>&run=<id>&step=<n>&broken=hidden`.
 */
interface Place {
  pipeline: string | null;
  /** the chips opened from the top board, by key (see chipKey) */
  path: string[];
  /** the chip selected on the board shown */
  chip: string | null;
  /** the rail segment picked on the board shown (its label clicked): by its id */
  wire: string | null;
  /** the run replayed */
  run: string | null;
  /** the step of the run looked at (0 for the first), or null for the whole run */
  step: number | null;
}

function placeOf(location: Location): Place {
  const [pipeline = null, ...path] = location.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const query = new URLSearchParams(location.search);
  const step = Number(query.get('step'));

  return {
    pipeline,
    path,
    chip: query.get('chip'),
    wire: query.get('wire'),
    run: query.get('run'),
    step: Number.isInteger(step) && step > 0 ? step - 1 : null,
  };
}

function addressOf(place: Place, brokenShown: boolean): string {
  const path = place.pipeline === null ? [] : [place.pipeline, ...place.path];
  // what else the address says (`fit`, say) stays
  const query = new URLSearchParams(window.location.search);
  const set = (name: string, value: string | null): void =>
    value === null ? query.delete(name) : query.set(name, value);
  set('chip', place.chip);
  set('wire', place.wire);
  set('run', place.run);
  set('step', place.step === null ? null : String(place.step + 1));
  set('broken', brokenShown ? null : 'hidden');
  const search = query.toString().replace(/=(&|$)/g, '$1');

  return `/${path.map(encodeURIComponent).join('/')}${search === '' ? '' : `?${search}`}`;
}

/** BrokenPipe drawn or not: the address says, else what was picked last in this browser (shown at first). */
function brokenShownAtFirst(): boolean {
  const said = new URLSearchParams(window.location.search).get('broken');
  if (said !== null) {
    return said !== 'hidden';
  }

  return window.localStorage.getItem('turnout-viewer.broken') !== 'hidden';
}

/** The panel's width: what it was dragged to last in this browser, or the usual. */
const PANEL_WIDTH = 300;
function panelWidthAtFirst(): number {
  const kept = Number(window.localStorage.getItem('turnout-viewer.panel'));

  return Number.isFinite(kept) && kept >= 240 ? kept : PANEL_WIDTH;
}

/**
 * The panel's left edge: dragged, the panel wider or narrower (kept in this browser);
 * double-clicked, back to the usual width.
 */
function PanelEdge({ width, onWidth }: { width: number; onWidth: (width: number) => void }) {
  const set = (to: number): void => {
    const next = Math.round(Math.max(240, Math.min(window.innerWidth - 320, to)));
    window.localStorage.setItem('turnout-viewer.panel', String(next));
    onWidth(next);
  };

  return (
    <div
      className="panel-edge"
      role="separator"
      aria-orientation="vertical"
      aria-label="Drag to resize the panel; double-click for its usual width"
      title="Drag to resize the panel; double-click for its usual width"
      onPointerDown={(event) => {
        const start = { x: event.clientX, width };
        event.currentTarget.setPointerCapture(event.pointerId);
        const move = (e: globalThis.PointerEvent): void => set(start.width + (start.x - e.clientX));
        const up = (): void => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
      onDoubleClick={() => set(PANEL_WIDTH)}
    />
  );
}

/** Whether something broke in a run: an exception, which travels the BrokenPipe rail. */
function broke(trace: Trace): boolean {
  return trace.events.some((event) => event.event === 'failed' || event.value.broken === true);
}

/**
 * The viewer: the application's pipelines, the one picked drawn as a board, and the boards
 * stepped into on top of it (a breadcrumb back; Esc goes back one). The runs kept of the pipeline
 * can be replayed on its boards. Where one is lives in the address.
 */
export function App() {
  const [names, setNames] = useState<Loaded<string[]>>({ state: 'loading' });
  const [place, setPlace] = useState<Place>(() => placeOf(window.location));
  const [brokenShown, setBrokenShown] = useState<boolean>(brokenShownAtFirst);
  /** the pipeline picked, as exported, with the name it was loaded for */
  const [exported, setExported] = useState<Loaded<Pipeline> & { name?: string }>({ state: 'loading' });
  const [runs, setRuns] = useState<Run[]>([]);
  /**
   * the run in the address, loaded (null: it is not kept here, or its document can't be read: why),
   * with the address it was loaded for
   */
  const [loadedRun, setLoadedRun] = useState<{ of: string; trace: Trace | null; unreadable?: string } | null>(null);
  /** the pipeline of the version a run ran on, when not the newest (null: not among the documents), with the address it was loaded for */
  const [runBoard, setRunBoard] = useState<{ of: string; pipeline: Pipeline | null } | null>(null);
  /** runs that came in while the viewer was open, shown as new for a moment */
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  /** trying a scenario, when the server offers it */
  const tries = useTries();
  /** running a piece of code, when the server offers it */
  const scratch = useScratchpad();

  /** Goes somewhere: a new entry in the history, or (for a chip picked, a step) the same one. */
  const go = useCallback(
    (next: Place, how: 'push' | 'replace' = 'push'): void => {
      const address = addressOf(next, brokenShown);
      if (address !== window.location.pathname + window.location.search) {
        window.history[how === 'push' ? 'pushState' : 'replaceState'](null, '', address);
      }
      setPlace(next);
    },
    [brokenShown],
  );

  useEffect(() => {
    const onPop = (): void => {
      setPlace(placeOf(window.location));
      setBrokenShown(brokenShownAtFirst());
    };
    window.addEventListener('popstate', onPop);

    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // the address opening a file in the editor, when the server was started with one
  const [editor, setEditor] = useState<string | null>(null);
  useEffect(() => {
    fetchJson<{ link: string | null }>('/api/editor').then(
      (answer) => setEditor(answer.link),
      // a server that does not say: no links
      () => setEditor(null),
    );
  }, []);

  useEffect(() => {
    fetchJson<string[]>('/api/pipelines').then(
      (list) => {
        setNames({ state: 'ready', data: list });
        // no pipeline in the address, or one that is not there: the first one
        const now = placeOf(window.location);
        if (list.length > 0 && (now.pipeline === null || !list.includes(now.pipeline))) {
          const first: Place = { pipeline: list[0] ?? null, path: [], chip: null, wire: null, run: null, step: null };
          window.history.replaceState(null, '', addressOf(first, brokenShownAtFirst()));
          setPlace(first);
        }
      },
      (error: unknown) => setNames({ state: 'failed', error: String(error) }),
    );
  }, []);

  const known = names.state === 'ready' ? names.data : null;
  const picked = known !== null && place.pipeline !== null && known.includes(place.pipeline) ? place.pipeline : null;
  useEffect(() => {
    if (picked === null) {
      return;
    }
    let current = true;
    fetchJson<Pipeline>(`/api/pipeline?name=${encodeURIComponent(picked)}`).then(
      (pipeline) => current && setExported({ state: 'ready', data: pipeline, name: picked }),
      (error: unknown) => current && setExported({ state: 'failed', error: String(error), name: picked }),
    );
    // the runs, and new ones as the application records them: asked for every 2 seconds while
    // the tab is shown (PHP's built-in server answers one request at a time: no held connection)
    let known: Set<string> | null = null;
    const load = (): void => {
      if (document.visibilityState === 'hidden') {
        return;
      }
      fetchJson<Run[]>(`/api/runs?name=${encodeURIComponent(picked)}`).then(
        (list) => {
          if (!current) {
            return;
          }
          const ids = new Set(list.map((run) => run.id));
          if (known !== null) {
            const added = list.filter((run) => !known?.has(run.id)).map((run) => run.id);
            if (added.length > 0) {
              setFresh(new Set(added));
            }
          }
          known = ids;
          setRuns((before) =>
            before.length === list.length && before.every((run, index) => run.id === list[index]?.id) ? before : list,
          );
        },
        () => current && setRuns([]),
      );
    };
    load();
    const timer = window.setInterval(load, 2000);

    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [picked]);

  // the run in the address
  const runAddress = picked === null || place.run === null ? null : `${picked}/${place.run}`;
  // a run the last try or the last piece of code kept: they gave it, it is not among the documents
  const keptOf = (result: { runs: Trace[] } | null): Trace | null =>
    result?.runs.find((run) => run.pipeline === picked && run.id === place.run && place.run !== null) ?? null;
  const triedTrace = keptOf(tries.result) ?? keptOf(scratch.result);
  const tried = triedTrace !== null;
  /** what gave the run replayed, when it is not among the documents */
  const keptBy = keptOf(tries.result) !== null ? 'try' : keptOf(scratch.result) !== null ? 'scratch' : null;
  useEffect(() => {
    if (picked === null || place.run === null || runAddress === null || tried) {
      return;
    }
    let current = true;
    fetchJson<Trace>(`/api/run?name=${encodeURIComponent(picked)}&id=${encodeURIComponent(place.run)}`).then(
      (loaded) => current && setLoadedRun({ of: runAddress, trace: loaded }),
      (error: unknown) =>
        current &&
        setLoadedRun({
          of: runAddress,
          trace: null,
          // kept, but its document is not one its schema accepts
          ...(error instanceof Refused && error.status === 422 ? { unreadable: error.message } : {}),
        }),
    );

    return () => {
      current = false;
    };
  }, [picked, place.run, runAddress, tried]);
  const loadedTrace = triedTrace ?? (loadedRun !== null && loadedRun.of === runAddress ? loadedRun.trace : null);
  // a link from someone else's machine, or a run pruned since
  const runMissing = !tried && loadedRun !== null && loadedRun.of === runAddress && loadedRun.trace === null;
  const loaded = exported.name === picked ? exported : ({ state: 'loading' } as const);
  const newest = loaded.state === 'ready' ? loaded.data : null;
  // a run recorded on another version of the pipeline names stages that may no longer be where
  // they were: it is replayed on the board of the version it ran on, when that is among the
  // documents; not at all otherwise
  const runOtherVersion = loadedTrace !== null && newest !== null && !sameVersion(loadedTrace, newest);
  const otherVersion = runOtherVersion ? loadedTrace.version : undefined;
  // the version a try's run (or a piece of code's) ran on, when the try gave it
  const triedBoard =
    otherVersion === undefined || keptBy === null
      ? null
      : ((keptBy === 'try' ? tries.result : scratch.result)?.pipelines.find(
          (its) => its.name === picked && its.version === otherVersion,
        ) ?? null);
  useEffect(() => {
    if (picked === null || runAddress === null || otherVersion === undefined || triedBoard !== null) {
      return;
    }
    let current = true;
    fetchJson<Pipeline>(
      `/api/pipeline?name=${encodeURIComponent(picked)}&version=${encodeURIComponent(otherVersion)}`,
    ).then(
      // a server that does not know versions gives the newest: not the run's board
      (its) => current && setRunBoard({ of: runAddress, pipeline: its.version === otherVersion ? its : null }),
      () => current && setRunBoard({ of: runAddress, pipeline: null }),
    );

    return () => {
      current = false;
    };
  }, [picked, runAddress, otherVersion, triedBoard]);
  const itsVersion =
    triedBoard !== null
      ? { of: runAddress, pipeline: triedBoard }
      : runOtherVersion && runBoard !== null && runBoard.of === runAddress
        ? runBoard
        : null;
  const runVersionMissing = itsVersion !== null && itsVersion.pipeline === null;
  const pipeline = itsVersion?.pipeline ?? newest;
  const trace = runOtherVersion && itsVersion?.pipeline == null ? null : loadedTrace;

  // the boards: the pipeline's, with or without BrokenPipe (always with it for a run where something broke)
  const runBroke = trace !== null && broke(trace);
  // an example (a run the tests kept), as the list of runs says
  const replayingExample = trace !== null && runs.some((run) => run.id === trace.id && run.example === true);
  const withBroken = brokenShown || runBroke;
  const top = useMemo(
    () => (pipeline === null ? null : pipelineBoard(withBroken ? pipeline : withoutBroken(pipeline))),
    [pipeline, withBroken],
  );
  const along = useMemo(() => (top === null ? null : boardsAlong(top, place.path)), [top, place.path]);
  const boards = along?.boards ?? [];
  const board = boards[boards.length - 1];
  const selected = board !== undefined && place.chip !== null ? (chipByKey(board, place.chip) ?? null) : null;
  const pickedWire = board?.wires.find((wire) => wire.id === place.wire) ?? null;
  const cursor = trace !== null && place.step !== null ? Math.min(place.step, trace.events.length - 1) : null;

  const toggleBroken = (): void => {
    const shown = !brokenShown;
    window.localStorage.setItem('turnout-viewer.broken', shown ? 'shown' : 'hidden');
    window.history.replaceState(null, '', addressOf(place, shown));
    setBrokenShown(shown);
  };

  const pick = (name: string): void => {
    // the pipeline shown: back to its top board, the run kept
    go(
      name === picked
        ? { ...place, path: [], chip: null, wire: null, step: null }
        : { pipeline: name, path: [], chip: null, wire: null, run: null, step: null },
    );
  };
  const select = (chip: Chip | null): void => {
    if (board !== undefined) {
      go({ ...place, chip: chip === null ? null : chipKey(board, chip), wire: null }, 'replace');
    }
  };
  const pickWire = (wire: Wire): void => go({ ...place, chip: null, wire: wire.id }, 'replace');
  const stepInto = (chip: Chip): void => {
    if (chip.inside !== undefined && board !== undefined && along !== null) {
      go({ ...place, path: [...along.keys, chipKey(board, chip)], chip: null, wire: null });
    }
  };
  const back = (to: number): void => {
    go({ ...place, path: (along?.keys ?? []).slice(0, to), chip: null, wire: null });
  };
  const replay = (id: string): void => go({ ...place, run: id, step: null }, 'replace');
  // a try's run: on the top board of its pipeline
  const replayTried = (run: Trace): void =>
    go({ pipeline: run.pipeline, path: [], chip: null, wire: null, run: run.id, step: null });
  // when a try ends, its last run is replayed: the When's, as a try's Givens set the state and its
  // Thens are usually left out
  const runTry = (): void => {
    void tries.run().then((result) => {
      const last = result?.runs[result.runs.length - 1];
      if (last !== undefined) {
        replayTried(last);
      }
    });
  };
  // when a piece of code ends, its last run is replayed
  const runScratch = (): void => {
    void scratch.run().then((result) => {
      const last = result?.runs[result.runs.length - 1];
      if (last !== undefined) {
        replayTried(last);
      }
    });
  };
  const stopReplay = (): void => go({ ...place, run: null, step: null }, 'replace');
  const wholeRun = (): void => go({ ...place, step: null }, 'replace');

  // stepping opens the boards the step is on: the breadcrumb follows the run
  const step = (to: number): void => {
    if (trace === null || top === null) {
      return;
    }
    const at = Math.max(0, Math.min(trace.events.length - 1, to));
    const target = trace.events[at];
    const keys = target === undefined ? null : keysTo(top, target.stage);
    go({ ...place, path: keys ?? along?.keys ?? [], chip: null, wire: null, step: at }, 'replace');
  };

  const [panelWidth, setPanelWidth] = useState<number>(panelWidthAtFirst);
  const depth = boards.length;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // Esc in a field (the Try panel's, the scratchpad's code) is the field's
      if (
        event.key !== 'Escape' ||
        (event.target instanceof Element && event.target.closest('input, textarea, select, .cm-editor'))
      ) {
        return;
      }
      if (selected !== null || pickedWire !== null) {
        select(null);
      } else if (depth > 1) {
        back(depth - 2);
      } else if (trace !== null) {
        stopReplay();
      }
    };
    window.addEventListener('keydown', onKey);

    return () => window.removeEventListener('keydown', onKey);
  });

  // the run as far as it is looked at: all of it, or up to the step
  const shownRun = useMemo(
    () => (trace === null ? null : cursor === null ? trace : upTo(trace, cursor)),
    [trace, cursor],
  );
  const ran = useMemo(
    () => (board !== undefined && shownRun !== null ? runOn(board, shownRun) : null),
    [board, shownRun],
  );
  const carried = useMemo(
    () => (board !== undefined && shownRun !== null ? wiresOn(board, shownRun) : null),
    [board, shownRun],
  );
  const event = trace !== null && cursor !== null ? trace.events[cursor] : undefined;
  const current = board !== undefined && event !== undefined ? chipOf(board, event) : undefined;

  return (
    <div className="app">
      <header className="bar">
        <b className="brand">Turnout</b>
        <nav className="pipelines">
          {names.state === 'ready' &&
            names.data.map((name) => (
              <button key={name} className={name === picked ? 'picked' : ''} onClick={() => pick(name)}>
                {name}
              </button>
            ))}
          {names.state === 'failed' && <span className="problem">{names.error}</span>}
        </nav>
        <label
          className={`toggle ${runBroke ? 'forced' : ''}`}
          title={
            runBroke
              ? 'Something broke in the run replayed: its path goes along the BrokenPipe rail, so it is drawn'
              : 'Draw where exceptions go: the ⚡ BrokenPipe rail and its handlers'
          }
        >
          <input type="checkbox" checked={withBroken} disabled={runBroke} onChange={toggleBroken} />⚡ BrokenPipe
        </label>
        {tries.offered === true && (
          <button
            className={`try-toggle ${tries.open ? 'picked' : ''}`}
            onClick={() => tries.show(!tries.open)}
            title="Try a scenario: steps the tests define, run as the tests run, its runs replayed here"
          >
            Try
          </button>
        )}
        {scratch.offered === true && (
          <button
            className={`scratch-toggle ${scratch.open ? 'picked' : ''}`}
            onClick={() => scratch.show(!scratch.open)}
            title="Scratchpad: a piece of PHP run in the application, its runs replayed here"
          >
            Scratchpad
          </button>
        )}
      </header>
      {board !== undefined && (
        <nav className="crumbs" aria-label="Where you are">
          {boards.map((b, index) => (
            <span key={index}>
              {index > 0 && <i>›</i>}
              {index < boards.length - 1 ? <button onClick={() => back(index)}>{b.title}</button> : <b>{b.title}</b>}
            </span>
          ))}
          {board.note !== undefined && <em className="note">{board.note}</em>}
        </nav>
      )}
      {(runMissing || runVersionMissing) && (
        <nav className="replay missing" aria-label="The run replayed">
          <span className="cursor">
            {runMissing
              ? loadedRun.unreadable !== undefined
                ? `The run in this address can't be read: ${loadedRun.unreadable}.`
                : 'The run in this address is not kept here (it was recorded elsewhere, or pruned).'
              : 'This run was recorded on another version of the pipeline, whose document is not among the files: it is not replayed on this one.'}
          </span>
          <button className="close" onClick={stopReplay}>
            Stop replaying
          </button>
        </nav>
      )}
      {trace !== null && (
        <nav className="replay" aria-label="The run replayed">
          <b>
            {keptBy === 'try' ? (
              <>
                <span className="replaying try">Replaying a try</span> {trace.label ?? 'a run'} ·{' '}
              </>
            ) : keptBy === 'scratch' ? (
              <>
                <span className="replaying scratch">Replaying from the scratchpad</span> {trace.label ?? 'a run'} ·{' '}
              </>
            ) : replayingExample ? (
              <>
                <span className="replaying example">Replaying an example</span> {trace.label ?? 'a run'} ·{' '}
              </>
            ) : (
              <>
                <span className="replaying">Replaying</span> {trace.label ?? 'a run'} · {when(trace.at)} ·{' '}
              </>
            )}
            {trace.failed ? 'failed' : trace.outcome} · {trace.ms} ms
          </b>
          {itsVersion?.pipeline != null && (
            <em
              className="its-version"
              title="The board of the version of the pipeline the run ran on; the newest version is shown again when it stops"
            >
              on its version, {trace.version}
            </em>
          )}
          {replayingExample && tries.offered === true && trace.label != null && (
            <button
              className="try-from-here"
              onClick={() => void tries.fromExample(trace.label ?? '')}
              title="The Try panel filled from this example's scenario, its Thens left out: change a value, a step, and run"
            >
              Try from here
            </button>
          )}
          <button onClick={() => step(cursor === null ? 0 : cursor - 1)} aria-label="Previous step">
            ◀
          </button>
          <button onClick={() => step(cursor === null ? 0 : cursor + 1)} aria-label="Next step">
            ▶
          </button>
          <button onClick={wholeRun} disabled={cursor === null} title="Show the whole run again">
            Whole run
          </button>
          <span className="cursor">
            {cursor === null ? (
              `the whole run: ${trace.events.length} steps; ▶ to go through them, or pick another run`
            ) : (
              <>
                step {cursor + 1} of {trace.events.length} · <b>{current?.title ?? '?'}</b>{' '}
                {event?.event === 'in'
                  ? 'takes'
                  : event?.event === 'out'
                    ? 'gives'
                    : event?.event === 'asked'
                      ? 'asks'
                      : event?.event === 'progress'
                        ? 'reaches'
                        : 'throws'}{' '}
                <code>
                  {event === undefined ? '' : event.event === 'progress' ? progressOf(event) : shown(event.value)}
                </code>
                {event?.event === 'asked' && event.answer !== undefined && (
                  <>
                    {' '}
                    → <code>{shown(event.answer)}</code>
                  </>
                )}
              </>
            )}
          </span>
          <button
            className="close"
            onClick={stopReplay}
            title="Back to the pipeline without a run (Esc on the top board)"
          >
            Stop replaying
          </button>
        </nav>
      )}
      <main className="work">
        {tries.offered === true && tries.open && (
          <TryPanel
            tries={tries}
            replaying={keptBy === 'try' ? (trace?.id ?? null) : null}
            onRun={runTry}
            onReplay={replayTried}
          />
        )}
        {scratch.offered === true && scratch.open && (
          <ScratchPane
            scratch={scratch}
            replaying={keptBy === 'scratch' ? (trace?.id ?? null) : null}
            onRun={runScratch}
            onReplay={replayTried}
          />
        )}
        <div className="stage">
          {loaded.state === 'failed' && <p className="empty problem">{loaded.error}</p>}
          {loaded.state === 'loading' && <p className="empty">Loading…</p>}
          {board !== undefined && (
            <BoardView
              key={depth + board.title}
              board={board}
              selected={selected}
              onSelect={select}
              onOpen={stepInto}
              ran={ran}
              carried={carried}
              current={current?.id ?? null}
              stepping={cursor !== null}
              pickedWire={pickedWire?.id ?? null}
              onPickWire={pickWire}
            />
          )}
        </div>
        {board !== undefined && <PanelEdge width={panelWidth} onWidth={setPanelWidth} />}
        {board !== undefined && (
          <Panel
            width={panelWidth}
            board={board}
            chip={selected}
            wire={pickedWire}
            passed={pickedWire !== null && carried !== null ? (carried.get(pickedWire.id) ?? null) : null}
            types={pipeline?.types}
            onOpen={stepInto}
            runs={runs}
            version={newest?.version}
            trace={shownRun}
            fresh={fresh}
            onReplay={replay}
            brokenShown={withBroken}
            editor={editor}
          />
        )}
      </main>
    </div>
  );
}
