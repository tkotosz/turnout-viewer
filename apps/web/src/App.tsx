import { type Board, boardInside, type Chip, type Pipeline, pipelineBoard } from '@pipeline-viewer/core';
import { useCallback, useEffect, useState } from 'react';
import { BoardView } from './BoardView.tsx';
import { Panel } from './Panel.tsx';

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
 * stepped into on top of it (a breadcrumb back; Esc goes back one).
 */
export function App() {
  const [names, setNames] = useState<Loaded<string[]>>({ state: 'loading' });
  const [picked, setPicked] = useState<string | null>(null);
  const [boards, setBoards] = useState<Loaded<Board[]>>({ state: 'loading' });
  const [selected, setSelected] = useState<Chip | null>(null);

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

    return () => {
      current = false;
    };
  }, [picked]);

  const pick = (name: string): void => {
    setBoards({ state: 'loading' });
    setSelected(null);
    setPicked(name);
  };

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
      }
    };
    window.addEventListener('keydown', onKey);

    return () => window.removeEventListener('keydown', onKey);
  }, [selected, depth, back]);

  const board = boards.state === 'ready' ? boards.data[boards.data.length - 1] : undefined;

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
            />
          )}
        </div>
        {board !== undefined && <Panel board={board} chip={selected} onOpen={stepInto} />}
      </main>
    </div>
  );
}
