import {
  type Board,
  boardInside,
  type Chip,
  chipOf,
  compareOn,
  pathTo,
  type Pipeline,
  pipelineBoard,
  type Run,
  runOn,
  shown,
  type Trace,
  upTo,
  wiresOn,
} from '@pipeline-viewer/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BoardView } from './BoardView.tsx';
import { Panel } from './Panel.tsx';
import { when } from './time.ts';

type Loaded<T> = { state: 'loading' } | { state: 'failed'; error: string } | { state: 'ready'; data: T };

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const body: unknown = await response.json();
  if (!response.ok) {
    const error =
      typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : response.statusText;
    throw new Error(error);
  }

  return body as T;
}

/**
 * The viewer: the application's pipelines, the one picked drawn as a board, and the boards
 * stepped into on top of it (a breadcrumb back; Esc goes back one). The runs kept of the pipeline
 * can be replayed on its boards.
 */
export function App() {
  const [names, setNames] = useState<Loaded<string[]>>({ state: 'loading' });
  const [picked, setPicked] = useState<string | null>(null);
  const [boards, setBoards] = useState<Loaded<Board[]>>({ state: 'loading' });
  const [selected, setSelected] = useState<Chip | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [trace, setTrace] = useState<Trace | null>(null);
  /** a second run, compared with the one replayed */
  const [other, setOther] = useState<Trace | null>(null);
  /** runs that came in while the viewer was open, shown as new for a moment */
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  /** the event of the run being looked at, step by step */
  const [cursor, setCursor] = useState<number | null>(null);

  useEffect(() => {
    fetchJson<string[]>('api/pipelines').then(
      (list) => {
        setNames({ state: 'ready', data: list });
        setPicked((current) => current ?? list[0] ?? null);
      },
      (error: unknown) => setNames({ state: 'failed', error: String(error) }),
    );
  }, []);

  useEffect(() => {
    if (picked === null) {
      return;
    }
    let current = true;
    fetchJson<Pipeline>(`api/pipeline?name=${encodeURIComponent(picked)}`).then(
      (pipeline) => current && setBoards({ state: 'ready', data: [pipelineBoard(pipeline)] }),
      (error: unknown) => current && setBoards({ state: 'failed', error: String(error) }),
    );
    // the runs, and new ones as the application records them: asked for every 2 seconds while
    // the tab is shown (PHP's built-in server answers one request at a time: no held connection)
    let known: Set<string> | null = null;
    const load = (): void => {
      if (document.visibilityState === 'hidden') {
        return;
      }
      fetchJson<Run[]>(`api/runs?name=${encodeURIComponent(picked)}`).then(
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

  const pick = (name: string): void => {
    if (name === picked) {
      // the pipeline shown: back to its top board
      setSelected(null);
      setBoards((loaded) => (loaded.state === 'ready' ? { state: 'ready', data: loaded.data.slice(0, 1) } : loaded));

      return;
    }
    setBoards({ state: 'loading' });
    setSelected(null);
    setTrace(null);
    setOther(null);
    setCursor(null);
    setFresh(new Set());
    setPicked(name);
  };

  const replay = useCallback(
    (id: string): void => {
      if (picked === null) {
        return;
      }
      fetchJson<Trace>(`api/run?name=${encodeURIComponent(picked)}&id=${encodeURIComponent(id)}`).then(
        (loaded) => {
          setTrace(loaded);
          setOther(null);
          setCursor(null);
        },
        () => setTrace(null),
      );
    },
    [picked],
  );
  const compareWith = useCallback(
    (id: string): void => {
      if (picked === null) {
        return;
      }
      fetchJson<Trace>(`api/run?name=${encodeURIComponent(picked)}&id=${encodeURIComponent(id)}`).then(
        (loaded) => {
          setOther(loaded);
          // a step is of one run: comparing shows both whole
          setCursor(null);
        },
        () => setOther(null),
      );
    },
    [picked],
  );
  const stopReplay = useCallback((): void => {
    setTrace(null);
    setOther(null);
    setCursor(null);
  }, []);

  const stepInto = useCallback((chip: Chip): void => {
    const inside = chip.inside;
    if (inside === undefined) {
      return;
    }
    setSelected(null);
    setBoards((loaded) =>
      loaded.state === 'ready' ? { state: 'ready', data: [...loaded.data, boardInside(inside)] } : loaded,
    );
  }, []);

  const back = useCallback((to: number): void => {
    setSelected(null);
    setBoards((loaded) => (loaded.state === 'ready' ? { state: 'ready', data: loaded.data.slice(0, to + 1) } : loaded));
  }, []);

  const depth = boards.state === 'ready' ? boards.data.length : 0;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      if (selected !== null) {
        setSelected(null);
      } else if (depth > 1) {
        back(depth - 2);
      } else if (trace !== null) {
        stopReplay();
      }
    };
    window.addEventListener('keydown', onKey);

    return () => window.removeEventListener('keydown', onKey);
  }, [selected, depth, back, trace, stopReplay]);

  const board = boards.state === 'ready' ? boards.data[boards.data.length - 1] : undefined;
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
  const compared = useMemo(
    () => (board !== undefined && trace !== null && other !== null ? compareOn(board, trace, other) : null),
    [board, trace, other],
  );
  const otherCarried = useMemo(
    () => (board !== undefined && other !== null ? wiresOn(board, other) : null),
    [board, other],
  );
  const event = trace !== null && cursor !== null ? trace.events[cursor] : undefined;
  const current = board !== undefined && event !== undefined ? chipOf(board, event) : undefined;

  // stepping opens the boards the step is on: the breadcrumb follows the run
  const step = useCallback(
    (to: number): void => {
      if (trace === null) {
        return;
      }
      const at = Math.max(0, Math.min(trace.events.length - 1, to));
      const target = trace.events[at];
      setCursor(at);
      setSelected(null);
      setBoards((loaded) => {
        if (loaded.state !== 'ready' || target === undefined) {
          return loaded;
        }
        const top = loaded.data[0];
        const path = top === undefined ? null : pathTo(top, target.stage);

        return path === null ? loaded : { state: 'ready', data: path };
      });
    },
    [trace],
  );

  return (
    <div className="app">
      <header className="bar">
        <b className="brand">Pipelines</b>
        <nav className="pipelines">
          {names.state === 'ready' &&
            names.data.map((name) => (
              <button key={name} className={name === picked ? 'picked' : ''} onClick={() => pick(name)}>
                {name}
              </button>
            ))}
          {names.state === 'failed' && <span className="problem">{names.error}</span>}
        </nav>
      </header>
      {boards.state === 'ready' && (
        <nav className="crumbs" aria-label="Where you are">
          {boards.data.map((b, index) => (
            <span key={index}>
              {index > 0 && <i>›</i>}
              {index < boards.data.length - 1 ? (
                <button onClick={() => back(index)}>{b.title}</button>
              ) : (
                <b>{b.title}</b>
              )}
            </span>
          ))}
          {board?.note !== undefined && <em className="note">{board.note}</em>}
        </nav>
      )}
      {trace !== null && (
        <nav className="replay" aria-label="The run replayed">
          <b>
            {trace.label ?? 'Run'} · {when(trace.at)} · {trace.failed ? 'failed' : trace.outcome} · {trace.ms} ms
          </b>
          <button
            onClick={() => step(cursor === null ? 0 : cursor - 1)}
            aria-label="Previous step"
            disabled={other !== null}
          >
            ◀
          </button>
          <button
            onClick={() => step(cursor === null ? 0 : cursor + 1)}
            aria-label="Next step"
            disabled={other !== null}
          >
            ▶
          </button>
          <button onClick={() => setCursor(null)} disabled={cursor === null} title="Show the whole run again">
            Whole run
          </button>
          <span className="cursor">
            {other !== null ? (
              <>
                compared with <b className="other-run">{other.label ?? 'a run'}</b> ({when(other.at)}): where the two
                went another way is marked; its path, where it differs, is dashed
              </>
            ) : cursor === null ? (
              `the whole run: ${trace.events.length} steps; ▶ to go through them`
            ) : (
              <>
                step {cursor + 1} of {trace.events.length} · <b>{current?.title ?? '?'}</b>{' '}
                {event?.event === 'in' ? 'takes' : event?.event === 'out' ? 'gives' : 'throws'}{' '}
                <code>{event === undefined ? '' : shown(event.value)}</code>
              </>
            )}
          </span>
          {other !== null && (
            <button onClick={() => setOther(null)} title="Stop comparing">
              Stop comparing
            </button>
          )}
          <button className="close" onClick={stopReplay}>
            Close the run
          </button>
        </nav>
      )}
      <main className="work">
        <div className="stage">
          {boards.state === 'loading' && <p className="empty">Loading…</p>}
          {boards.state === 'failed' && <p className="empty problem">{boards.error}</p>}
          {board !== undefined && (
            <BoardView
              key={depth + board.title}
              board={board}
              selected={selected}
              onSelect={setSelected}
              onOpen={stepInto}
              ran={ran}
              compared={compared}
              otherCarried={otherCarried}
              carried={carried}
              current={current?.id ?? null}
              stepping={cursor !== null}
            />
          )}
        </div>
        {board !== undefined && (
          <Panel
            board={board}
            chip={selected}
            onOpen={stepInto}
            runs={runs}
            trace={shownRun}
            other={other}
            fresh={fresh}
            onReplay={replay}
            onCompare={compareWith}
          />
        )}
      </main>
    </div>
  );
}
