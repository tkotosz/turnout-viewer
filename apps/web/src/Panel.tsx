import {
  type Board,
  BROKEN,
  type Chip,
  type Located,
  type Place,
  endOn,
  pretty,
  progressOf,
  type Run,
  type ThrownPlace,
  sameVersion,
  shown,
  stagesOf,
  startOn,
  type Trace,
  type TraceEvent,
  type TypeInfo,
  types,
  typesIn,
  type Value,
  type Wire,
} from '@turnout-viewer/core';
import { createContext, Fragment, useContext, useState } from 'react';
import { when } from './time.ts';

/** What a type name in the panel stands for, and where its file opens: for every type shown. */
const TypeTable = createContext<{ table: Record<string, TypeInfo> | undefined; editor: string | null }>({
  table: undefined,
  editor: null,
});

/** What the chip selected (or the rail picked) is; every type in it opens to what it is. */
export function Panel(props: Parameters<typeof PanelBody>[0]) {
  return (
    <TypeTable.Provider value={{ table: props.types, editor: props.editor }}>
      {/* keyed by what is shown: every selection starts with its type cards closed */}
      <PanelBody key={shownKey(props)} {...props} />
    </TypeTable.Provider>
  );
}

function shownKey({ board, chip, wire }: Parameters<typeof PanelBody>[0]): string {
  return `${board.title}|${wire !== null ? `wire:${wire.id}` : chip !== null ? `chip:${chip.id}` : 'board'}`;
}

function PanelBody({
  width,
  board,
  chip,
  wire,
  passed,
  types: table,
  onOpen,
  runs,
  version,
  trace,
  fresh,
  onReplay,
  brokenShown,
  editor,
}: {
  width: number;
  board: Board;
  chip: Chip | null;
  /** the rail segment picked, instead of a chip */
  wire: Wire | null;
  /** in a replay: what passed along the rail picked (null: nothing did) */
  passed: Value | null;
  /** what the document's type names stand for */
  types: Record<string, TypeInfo> | undefined;
  onOpen: (chip: Chip) => void;
  /** the runs kept of the pipeline, newest first */
  runs: Run[];
  /** the version of the pipeline shown: a run recorded on another one is marked */
  version: string | undefined;
  /** the run replayed */
  trace: Trace | null;
  /** runs that came in while the viewer was open */
  fresh: Set<string>;
  onReplay: (id: string) => void;
  /** BrokenPipe drawn: else the board leaves exceptions out, and so does the panel */
  brokenShown: boolean;
  /** the address opening a file in the editor (`{file}`, `{line}` to fill); null: no links */
  editor: string | null;
}) {
  if (wire !== null) {
    return (
      <aside className="panel" style={{ width }}>
        <RailPanel wire={wire} board={board} passed={passed} trace={trace} table={table} editor={editor} />
      </aside>
    );
  }
  if (chip === null) {
    return (
      <aside className="panel" style={{ width }}>
        <h2>{board.title}</h2>
        {board.note !== undefined && <p>{board.note}</p>}
        {board.madeBy !== undefined && (
          <dl className="where">
            <Where name={board.madeBy} where={board.where} editor={editor} classLabel="Made by" />
          </dl>
        )}
        <p className="hint">
          <WhatClicks replay={trace !== null} /> Double-click a chip marked <em>⤵ opens</em> to step inside; Esc goes
          back.
        </p>
        <Legend />
        <Runs runs={runs} version={version} trace={trace} fresh={fresh} onReplay={onReplay} />
      </aside>
    );
  }
  const { takes, gives, errors } = chip.facts;
  const construct = chip.detail?.startsWith('Pipeline::') === true;

  return (
    <aside className="panel" style={{ width }}>
      <h2>{chip.title}</h2>
      <p className="kind">{chip.subtitle}</p>
      {(chip.detail !== undefined || chip.where !== undefined) && (
        <dl className="where">
          <Where name={chip.detail} where={chip.where} editor={editor} classLabel={construct ? 'Construct' : 'Class'} />
        </dl>
      )}
      {construct && <p className="none">A construct of the library: it runs the pipelines it holds.</p>}
      <dl>
        {chip.facts.takesFrom !== undefined && (
          <>
            <dt>Takes</dt>
            <dd>
              <ul className="routes">
                {chip.facts.takesFrom.map(({ from, type }) => (
                  <li key={from}>
                    <ChipName title={from} />: <TypeText type={type} />
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        {takes.length > 0 && (
          <>
            <dt>Takes</dt>
            <dd>
              {takes.map((type) => (
                <TypeText key={type} type={type} error={chip.kind === 'handler'} />
              ))}
            </dd>
          </>
        )}
        {gives.length > 0 && (
          <>
            <dt>{chip.kind === 'tee' ? 'Passes on' : chip.kind === 'handler' ? 'Recovers with' : 'Gives'}</dt>
            <dd>
              <TypeText type={types(gives)} />
            </dd>
          </>
        )}
        {chip.facts.yields !== undefined && chip.facts.yields.length > 0 && (
          <>
            <dt>Yields</dt>
            <dd>
              {chip.facts.yields.map((effect) => (
                <TypeText key={effect} type={effect} />
              ))}{' '}
              <span className="none">answered by whoever runs it</span>
            </dd>
          </>
        )}
        {chip.facts.answers !== undefined && (
          <>
            <dt>Answers</dt>
            <dd>
              <TypeText type={chip.facts.answers} />{' '}
              <span className="none">
                made from its input, answering its steps' questions before the run's answers do
              </span>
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
                {errors.map(({ name, to, toChip }) => (
                  <li key={name}>
                    <TypeText type={name} error />
                    {name === BROKEN && chip.kind !== 'output' && <span className="none"> if it throws</span>}
                    {chip.kind !== 'output' && <> → {toChip ? <ChipName title={to} /> : to}</>}
                    <Summary type={name} table={table} />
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
              {brokenShown ? <Exceptions chip={chip} /> : <span className="none">not shown: ⚡ BrokenPipe is off</span>}
            </dd>
          </>
        )}
      </dl>
      {(chip.kind === 'input' || chip.kind === 'output') && (
        <Types
          names={[...gives, ...(chip.kind === 'output' ? errors.map(({ name }) => name) : [])]}
          table={table}
          editor={editor}
        />
      )}
      {trace !== null && <ThisRun chip={chip} board={board} trace={trace} />}
      {chip.inside && (
        <button className="open" onClick={() => onOpen(chip)}>
          Step inside ⤵
        </button>
      )}
    </aside>
  );
}

/** A chip's title in a sentence, set apart from the words around it. */
function ChipName({ title }: { title: string }) {
  return <code className="chip-name">{title}</code>;
}

/** What can be clicked on the board: a rail's label while looking, its value in a replay. */
function WhatClicks({ replay }: { replay: boolean }) {
  return (
    <>
      {replay
        ? 'Click a chip, or a value on a rail, to see what it is.'
        : "Click a chip, or a rail's label, to see what it is."}
    </>
  );
}

/** What a rail segment carries: its types, what each is, and in a replay what passed there. */
function RailPanel({
  wire,
  board,
  passed,
  trace,
  table,
  editor,
}: {
  wire: Wire;
  board: Board;
  passed: Value | null;
  trace: Trace | null;
  table: Record<string, TypeInfo> | undefined;
  editor: string | null;
}) {
  const from = board.chips.find((chip) => chip.id === wire.from.chip)?.title ?? '?';
  const to = board.chips.find((chip) => chip.id === wire.to.chip)?.title ?? '?';
  const error = wire.rail === 'error';

  return (
    <>
      <h2>{error ? 'The error rail' : wire.rail === 'input' ? 'Not accepted' : 'The value rail'}</h2>
      <p className="kind">
        from <ChipName title={from} /> to <ChipName title={to} />
      </p>
      <dl>
        <dt>{error ? 'Errors so far' : 'Carries'}</dt>
        <dd>
          {wire.carries.length === 0 && <span className="none">nothing here</span>}
          {error ? (
            <ul className="routes">
              {wire.carries.map((name) => (
                <li key={name}>
                  <TypeText type={name} error />
                  <Summary type={name} table={table} />
                </li>
              ))}
            </ul>
          ) : (
            wire.carries.length > 0 && <TypeText type={types(wire.carries)} whole />
          )}
        </dd>
      </dl>
      {trace !== null && (
        <section className="this-run">
          <h3>In this run</h3>
          {passed === null ? <p className="none">Nothing passed here.</p> : <ValueLine label="passed" value={passed} />}
        </section>
      )}
      <Types names={wire.carries} table={table} editor={editor} />
      <p className="hint">
        <WhatClicks replay={trace !== null} />
      </p>
    </>
  );
}

/**
 * A type as written, every class in it the document describes a button: clicked, what the class
 * is opens under it (clicked again, it closes). In the details, a field's type opens the same way.
 */
function TypeText({
  type,
  error = false,
  whole = false,
  label = '',
}: {
  type: string;
  error?: boolean;
  /** the whole type, wrapping where it must */
  whole?: boolean;
  /** text before the type (a field's name) */
  label?: string;
}) {
  const { table, editor } = useContext(TypeTable);
  const [open, setOpen] = useState<string | null>(null);
  const known = (name: string): boolean => table !== undefined && Object.hasOwn(table, name);
  const info = open !== null && table !== undefined ? table[open] : undefined;

  return (
    <span className={`type-text ${open !== null ? 'open' : ''}`}>
      <code className={[error ? 'error' : '', whole ? 'whole-type' : ''].filter(Boolean).join(' ') || undefined}>
        {label}
        {type.split(/([A-Za-z_][A-Za-z0-9_]*)/).map((part, index) =>
          known(part) ? (
            <button
              key={index}
              className={`type-link ${open === part ? 'opened' : ''}`}
              title={open === part ? 'Close' : `What ${part} is`}
              onClick={() => setOpen(open === part ? null : part)}
            >
              {part}
            </button>
          ) : (
            <Fragment key={index}>{part}</Fragment>
          ),
        )}
      </code>
      {info !== undefined && <TypeCard info={info} editor={editor} />}
    </span>
  );
}

/** The first sentence about an error or a type, from its doc comment, under its name. */
function Summary({ type, table }: { type: string; table: Record<string, TypeInfo> | undefined }) {
  const summary = typesIn(type, table)[0]?.summary;

  return summary === undefined ? null : <p className="summary">{summary}</p>;
}

/** What the classes in some types are: one card each, the ones the document says something about. */
function Types({
  names,
  table,
  editor,
}: {
  names: string[];
  table: Record<string, TypeInfo> | undefined;
  editor: string | null;
}) {
  const known = [...new Map(names.flatMap((name) => typesIn(name, table)).map((info) => [info.name, info])).values()];
  if (known.length === 0) {
    return null;
  }

  return (
    <section className="types">
      <h3>The types</h3>
      {known.map((info) => (
        <TypeCard key={info.name} info={info} editor={editor} />
      ))}
    </section>
  );
}

/** A class the document's types table describes: its name and kind, what it is, its fields, where it is written. */
function TypeCard({ info, editor }: { info: TypeInfo; editor: string | null }) {
  const short = info.name.split('\\').pop() ?? info.name;

  return (
    <div className="type-card">
      <p className="type-head">
        <b>{short}</b> <span className="none">{info.kind}</span>
      </p>
      {info.summary !== undefined && <p className="summary">{info.summary}</p>}
      {info.fields !== undefined && info.fields.length > 0 && (
        <ul className="fields">
          {info.fields.map((field) => (
            <li key={field.name}>
              <TypeText type={field.type} label={`${field.name}: `} />
            </li>
          ))}
        </ul>
      )}
      {info.cases !== undefined && info.cases.length > 0 && (
        <p className="none">
          cases: <code>{info.cases.join(', ')}</code>
        </p>
      )}
      <dl className="where">
        <Where
          name={info.name}
          where={
            info.file === undefined
              ? undefined
              : { file: info.file, ...(info.line !== undefined ? { line: info.line } : {}) }
          }
          editor={editor}
          classLabel={info.kind === 'interface' ? 'Interface' : info.kind === 'enum' ? 'Enum' : 'Class'}
        />
      </dl>
    </div>
  );
}

/**
 * Where a chip (or the class that made a board) is: its class by its full name, and its file and
 * line, each to copy; the file a link opening the editor when one is set.
 */
function Where({
  name,
  where,
  editor,
  classLabel,
}: {
  name: string | undefined;
  where: Located | undefined;
  editor: string | null;
  classLabel: string;
}) {
  const place = where === undefined ? undefined : where.line === undefined ? where.file : `${where.file}:${where.line}`;
  const link =
    editor === null || where === undefined
      ? undefined
      : editor.replaceAll('{file}', encodeURI(where.file)).replaceAll('{line}', String(where.line ?? 1));

  return (
    <>
      {name !== undefined && (
        <>
          <dt>{classLabel}</dt>
          <dd className="where-line">
            <code className="detail">{name}</code>
            <Copy text={name} what="the class" />
          </dd>
        </>
      )}
      {place !== undefined && (
        <>
          <dt>Written in</dt>
          <dd className="where-line">
            {link === undefined ? (
              <code className="detail">{place}</code>
            ) : (
              <a className="detail file-link" href={link} title="Open in the editor">
                <code>{place}</code>
              </a>
            )}
            <Copy text={place} what="the file and line" />
          </dd>
        </>
      )}
    </>
  );
}

/** A button copying a text, saying so for a moment. */
function Copy({ text, what }: { text: string; what: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      className="copy"
      title={`Copy ${what}`}
      aria-label={`Copy ${what}`}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        });
      }}
    >
      {copied ? 'copied' : 'copy'}
    </button>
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

/** How many of the runs that happened are listed before "Show all": the examples stay in sight. */
const NEWEST_RUNS = 10;

/**
 * The runs kept of the pipeline, newest first (new ones come in while the viewer is open): pick
 * one to replay. The newest few are listed, the rest on "Show all" (or when the run picked is one
 * of them). The examples (runs the tests kept) are listed apart, under the runs that happened, in
 * the order the tests ran them. Each heading says how many.
 */
function Runs({
  runs,
  version,
  trace,
  fresh,
  onReplay,
}: {
  runs: Run[];
  version: string | undefined;
  trace: Trace | null;
  fresh: Set<string>;
  onReplay: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  const picked = runs.filter((run) => run.example !== true).findIndex((run) => run.id === trace?.id);
  // a run picked further down (by its address): every run listed, and still after its replay is closed
  if (picked >= NEWEST_RUNS && !all) {
    setAll(true);
  }
  if (runs.length === 0) {
    return (
      <p className="hint runs-none">
        No runs of this pipeline. Its traces (written with the library's <code>Recorder</code>) are replayed here: start
        the viewer on their folder too.
      </p>
    );
  }
  const happened = runs.filter((run) => run.example !== true);
  // oldest first: as the scenarios are written
  const examples = runs.filter((run) => run.example === true).reverse();
  const list = { version, trace, fresh, onReplay };
  const shown = all || picked >= NEWEST_RUNS ? happened : happened.slice(0, NEWEST_RUNS);

  return (
    <>
      {happened.length > 0 && (
        <section className="runs">
          <h3>
            Runs <span className="runs-count">{happened.length}</span>
          </h3>
          <RunList runs={shown} {...list} />
          {shown.length < happened.length && (
            <button className="runs-all" onClick={() => setAll(true)}>
              Show all {happened.length} runs
            </button>
          )}
        </section>
      )}
      {examples.length > 0 && (
        <section className="runs examples">
          <h3>
            Examples <span className="runs-count">{examples.length}</span>
          </h3>
          <p className="hint">
            Runs the tests kept, each labeled with its scenario: test data, not things that happened.
          </p>
          <RunList runs={examples} {...list} />
        </section>
      )}
    </>
  );
}

function RunList({
  runs,
  version,
  trace,
  fresh,
  onReplay,
}: {
  runs: Run[];
  version: string | undefined;
  trace: Trace | null;
  fresh: Set<string>;
  onReplay: (id: string) => void;
}) {
  return (
    <ul>
      {runs.map((run) => {
        const same = sameVersion(run, { version });
        const replayable = same || run.versionKept === true;
        const example = run.example === true;

        return (
          <li key={run.id} className={fresh.has(run.id) ? 'fresh' : ''}>
            <button
              className={`run ${example ? 'example' : ''} ${run.id === trace?.id ? 'picked' : ''} ${run.failed ? 'failed' : ''} ${same ? '' : 'other-version'} ${replayable ? '' : 'not-replayable'}`}
              title={
                same
                  ? undefined
                  : replayable
                    ? "Recorded on another version of the pipeline: replayed on that version's board"
                    : 'Recorded on another version of the pipeline, whose document is not among the files: not replayed'
              }
              onClick={() => onReplay(run.id)}
            >
              <span className="run-when">{example ? <span className="example-tag">example</span> : when(run.at)}</span>
              <span className="run-outcome">
                {run.failed ? '✖ failed' : run.outcome === 'value' ? '✓' : run.outcome}
              </span>
              <span
                className="run-result"
                title={example && run.label != null ? `${run.label} → ${shown(run.result)}` : shown(run.result)}
              >
                {run.label ?? <code>{run.result.type}</code>}
              </span>
              <span className="run-ms">{replayable ? `${run.ms} ms` : 'other version'}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** What the chip selected did in the run replayed (the board's Input and Output: what came in, what went out). */
function ThisRun({ chip, board, trace }: { chip: Chip; board: Board; trace: Trace }) {
  if (chip.kind === 'input' || chip.kind === 'output') {
    const value = chip.kind === 'input' ? startOn(board, trace) : endOn(board, trace);

    return (
      <section className="this-run">
        <h3>In this run</h3>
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
      <h3>In this run</h3>
      {events.length === 0 && <p className="none">It did not run.</p>}
      <ul>
        {events.slice(0, 40).map((event, index) => (
          <li key={index} className={event.event === 'failed' || event.value.error ? 'went-wrong' : ''}>
            {event.event === 'progress' ? (
              <p className="value-line">
                <span className="event-ms">{event.ms.toFixed(2)} ms reached</span> <code>{progressOf(event)}</code>
              </p>
            ) : (
              <ValueLine label={`${event.ms.toFixed(2)} ms ${said(event)}`} value={event.value} />
            )}
            {event.event === 'asked' && event.answer !== undefined && (
              <ValueLine label="answered" value={event.answer} />
            )}
            {event.event === 'failed' && event.value.at !== undefined && <ThrownAt at={event.value.at} />}
          </li>
        ))}
      </ul>
      {events.length > 40 && <p className="none">and {events.length - 40} more</p>}
    </section>
  );
}

/**
 * Where the exception a stage threw was thrown, and, thrown in an installed package, where the
 * project's own code called into it: each a link opening the editor when one is set.
 */
function ThrownAt({ at }: { at: ThrownPlace }) {
  const { editor } = useContext(TypeTable);

  return (
    <p className="thrown-at">
      <span className="event-ms">thrown at</span> <PlaceLink place={at} editor={editor} />
      {at.from !== undefined && (
        <>
          {' '}
          <span className="event-ms">from</span> <PlaceLink place={at.from} editor={editor} />
        </>
      )}
    </p>
  );
}

function PlaceLink({ place, editor }: { place: Place; editor: string | null }) {
  const text = <code>{`${place.file}:${place.line}`}</code>;
  if (editor === null) {
    return text;
  }
  const link = editor.replaceAll('{file}', encodeURI(place.file)).replaceAll('{line}', String(place.line));

  return (
    <a className="file-link" href={link} title="Open in the editor">
      {text}
    </a>
  );
}

/** What a stage did at an event, as a verb. */
function said(event: TraceEvent): string {
  switch (event.event) {
    case 'in':
      return 'took';
    case 'out':
      return 'gave';
    case 'failed':
      return 'threw';
    case 'asked':
      return 'asked';
    case 'progress':
      return 'reached';
  }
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
