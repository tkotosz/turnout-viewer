import { isResultHeight, resultPage, type ScratchPiece, type ScratchResult, type Trace } from '@turnout-viewer/core';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { openInAddress, setOpenInAddress } from './address.ts';
import { answerOf } from './answer.ts';
import { KeptRuns } from './KeptRuns.tsx';
import { when } from './time.ts';

// CodeMirror, loaded only when the scratchpad is opened
const CodeEditor = lazy(() => import('./CodeEditor.tsx'));

/** A piece of code's name, as the server takes it (Server::PIECE_NAME). */
const PIECE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** How many of the pieces kept are listed: the ones saved last. */
const LATEST = 10;

/** What the scratchpad keeps in this browser tab while it is open: a reload finds it as it was. */
interface Kept {
  code: string;
  /** the services file laid over the container; null: none */
  services: string | null;
  /** the name it is saved under */
  name: string;
  result: ScratchResult | null;
}

const KEY = 'turnout-viewer.scratch';

function keptAtFirst(): Kept {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as Kept | null;
    if (kept !== null && typeof kept.code === 'string') {
      return kept;
    }
  } catch {
    // nothing kept, or not readable: an empty scratchpad
  }

  return { code: '', services: null, name: '', result: null };
}

const failed = (failure: unknown) => ({ ok: false as const, status: 0, error: String(failure) });

/** A request with a JSON body: the only kind the server's scratchpad takes. */
const posting = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/**
 * The scratchpad, when the server offers it (started with a `Scratchpad`): the code, the services
 * file laid over the container, the last result, and the pieces of code kept.
 */
export function useScratchpad() {
  /** whether the server offers a scratchpad: unknown until it answers */
  const [offered, setOffered] = useState<boolean | null>(null);
  const [servicesFiles, setServicesFiles] = useState<string[]>([]);
  const [servicesError, setServicesError] = useState<string | null>(null);
  const [open, setOpen] = useState<boolean>(() => openInAddress('scratch'));
  const [kept, setKept] = useState<Kept>(keptAtFirst);
  const [pieces, setPieces] = useState<ScratchPiece[] | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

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

  // the services files: asked again each time the pane opens (a file added to the project comes in)
  const loadServices = useCallback((): void => {
    fetch('/api/scratch/services')
      .then((response) => answerOf<string[]>(response))
      .then(
        (answer) => {
          if (answer.ok) {
            setOffered(true);
            setServicesFiles(answer.data);
            setServicesError(null);
          } else if (answer.status === 404) {
            setOffered(false);
          } else {
            // offered, but not answering (opened on another address than 127.0.0.1): said in the pane
            setOffered(true);
            setServicesError(answer.error);
          }
        },
        () => setOffered(false),
      );
  }, []);
  useEffect(loadServices, [loadServices]);

  const loadPieces = useCallback((): void => {
    fetch('/api/scratch/pieces')
      .then((response) => answerOf<ScratchPiece[]>(response))
      .then(
        (answer) => (answer.ok ? setPieces(answer.data) : setPieces([])),
        () => setPieces([]),
      );
  }, []);
  useEffect(() => {
    if (open) {
      loadPieces();
    }
  }, [open, loadPieces]);

  const show = (shown: boolean): void => {
    setOpenInAddress('scratch', shown);
    setOpen(shown);
    if (shown) {
      loadServices();
    }
  };

  // a services file no longer offered is not asked for
  const services = kept.services !== null && servicesFiles.includes(kept.services) ? kept.services : null;

  /** Runs the code: its result, or null when it could not be run (the pane says why). */
  const run = async (): Promise<ScratchResult | null> => {
    if (kept.code.trim() === '' || running) {
      return null;
    }
    setRunning(true);
    setError(null);
    setNote(null);
    try {
      const answer = await answerOf<ScratchResult>(
        await fetch('/api/scratch', posting({ code: kept.code, services })),
      ).catch(failed);
      if (!answer.ok) {
        setError(`The code was not run: ${answer.error}`);

        return null;
      }
      keep({ result: answer.data });

      return answer.data;
    } catch (failure) {
      setError(`The code was not run: ${String(failure)}`);

      return null;
    } finally {
      setRunning(false);
    }
  };

  const save = async (): Promise<void> => {
    const name = kept.name.trim();
    if (!PIECE_NAME.test(name)) {
      setError('To save it, give it a name: letters, digits, “.”, “_” and “-”, starting with a letter or a digit.');

      return;
    }
    setError(null);
    const answer = await fetch('/api/scratch/piece', posting({ name, code: kept.code }))
      .then((response) => answerOf<ScratchPiece[]>(response))
      .catch(failed);
    if (!answer.ok) {
      setError(`Not saved: ${answer.error}`);

      return;
    }
    setPieces(answer.data);
    setNote(`Saved as “${name}”.`);
  };

  /** A piece kept, picked up again: its code in the editor, under its name. */
  const pickUp = async (name: string): Promise<void> => {
    setError(null);
    const answer = await fetch(`/api/scratch/piece?name=${encodeURIComponent(name)}`)
      .then((response) => answerOf<{ name: string; code: string }>(response))
      .catch(failed);
    if (!answer.ok) {
      setError(`“${name}” can't be picked up: ${answer.error}`);

      return;
    }
    keep({ code: answer.data.code, name: answer.data.name });
    setNote(`Picked up “${name}”.`);
  };

  return {
    offered,
    servicesFiles,
    servicesError,
    open,
    show,
    ...kept,
    services,
    pieces,
    running,
    error,
    note,
    setCode: (code: string) => keep({ code }),
    setServices: (file: string | null) => keep({ services: file }),
    setName: (name: string) => keep({ name }),
    run,
    save,
    pickUp,
  };
}

export type Scratchpad = ReturnType<typeof useScratchpad>;

/**
 * The scratchpad's pane: a piece of PHP run in the application, with a services file laid over its
 * container or none; its result (var-dumper's, in a sandboxed frame), what it printed and threw
 * under the code; the runs it kept replayed on their boards; the pieces saved, to pick up again.
 */
export function ScratchPane({
  scratch,
  replaying,
  onRun,
  onReplay,
}: {
  scratch: Scratchpad;
  /** the run replayed, if it is one the code kept */
  replaying: string | null;
  onRun: () => void;
  onReplay: (run: Trace) => void;
}) {
  const { result, pieces } = scratch;

  return (
    <aside className="scratch" aria-label="Scratchpad">
      <header className="scratch-head">
        <h2>Scratchpad</h2>
        <button className="close" onClick={() => scratch.show(false)} aria-label="Close the scratchpad" title="Close">
          ✕
        </button>
      </header>
      <p className="hint">
        PHP run in the application, in a process of its own, as typed at the shell's prompt (no <code>&lt;?php</code>
        ). Its result shows under the code; the runs it keeps are replayed on their boards.
      </p>
      {scratch.servicesError !== null && <p className="problem">{scratch.servicesError}</p>}
      <label className="scratch-services">
        Services laid over the container
        <select
          value={scratch.services ?? ''}
          onChange={(event) => scratch.setServices(event.target.value === '' ? null : event.target.value)}
        >
          <option value="">none: the container as the application boots it</option>
          {scratch.servicesFiles.map((file) => (
            <option key={file} value={file}>
              {file}
            </option>
          ))}
        </select>
      </label>
      <Suspense fallback={<p className="none">Loading the editor…</p>}>
        <CodeEditor value={scratch.code} onChange={scratch.setCode} onRun={onRun} onSave={() => void scratch.save()} />
      </Suspense>
      <div className="scratch-actions">
        <button
          className="scratch-run primary"
          onClick={onRun}
          disabled={scratch.code.trim() === '' || scratch.running}
          title="Run it (Ctrl+Enter)"
        >
          {scratch.running ? 'Running…' : 'Run'}
        </button>
        <span className="key">Ctrl+Enter</span>
        <input
          className="scratch-name"
          aria-label="Its name, to save it"
          placeholder="a name, to save it"
          value={scratch.name}
          onChange={(event) => scratch.setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void scratch.save();
            }
          }}
        />
        <button className="scratch-save" onClick={() => void scratch.save()} title="Save it under its name (Ctrl+S)">
          Save
        </button>
      </div>
      {scratch.note !== null && <p className="scratch-note">{scratch.note}</p>}
      {scratch.error !== null && <p className="problem">{scratch.error}</p>}
      {result !== null && (
        <section className={`scratch-result ${result.thrown === null ? 'went-well' : 'threw'}`}>
          {result.thrown !== null && (
            <div className="scratch-thrown" role="alert">
              <b>✖ {result.thrown.class}</b> {result.thrown.message}
              <div className="where">
                {result.thrown.file}:{result.thrown.line}
              </div>
            </div>
          )}
          {result.html !== null && (
            <>
              <h3>Result</h3>
              <ResultFrame html={result.html} />
            </>
          )}
          {result.output !== '' && (
            <>
              <h3>Printed</h3>
              <pre className="scratch-output">{result.output}</pre>
            </>
          )}
          <h3>Runs it kept</h3>
          <KeptRuns runs={result.runs} replaying={replaying} onReplay={onReplay} />
        </section>
      )}
      <h3>Saved pieces</h3>
      {pieces === null ? (
        <p className="none">Loading…</p>
      ) : pieces.length === 0 ? (
        <p className="none">None yet: give the code a name and save it.</p>
      ) : (
        <ul className="scratch-pieces">
          {pieces.slice(0, LATEST).map((piece) => (
            <li key={piece.name}>
              <button
                className={piece.name === scratch.name ? 'picked' : ''}
                onClick={() => void scratch.pickUp(piece.name)}
                title="Pick it up: its code in the editor"
              >
                <span className="piece-name">{piece.name}</span>
                {piece.saved > 0 && (
                  <span className="piece-saved">{when(new Date(piece.saved * 1000).toISOString())}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

/**
 * The result's HTML, in a frame of its own: sandboxed to run scripts only (var-dumper's, folding
 * and unfolding values), with an origin of its own (nothing of the viewer's page, its storage or
 * the server's addresses within its reach), as tall as what it shows.
 */
function ResultFrame({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(48);
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (event.source === frame.current?.contentWindow && isResultHeight(event.data)) {
        setHeight(Math.max(24, Math.min(2400, event.data.scratchHeight)));
      }
    };
    window.addEventListener('message', onMessage);

    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <iframe
      ref={frame}
      className="scratch-dump"
      title="The result"
      sandbox="allow-scripts"
      srcDoc={resultPage(html)}
      style={{ height }}
    />
  );
}
