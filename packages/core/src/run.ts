import { type Board, boardInside, type Chip, type Inside, type Rail, type Wire } from './board.ts';
import type { Pipeline } from './format.ts';
import { boardsAlong, chipKey } from './where.ts';

/**
 * A run of a pipeline, as the PHP side records it: every event (a stage started, gave, failed)
 * tied to the stage's id in the export, with a summary of the value. Values themselves are only
 * there when the application kept them (`text`).
 */

export interface Value {
  /** a class's short name, `list(3)`, `string`, `BrokenPipe: RuntimeException` */
  type: string;
  /** a domain error */
  error?: true;
  /** a BrokenPipe: an exception, turned into an error */
  broken?: true;
  /**
   * an exception, or a BrokenPipe: where it was thrown (relative to the project, when the run was
   * kept with its root); thrown in an installed package, `from`: where the project's code called it
   */
  at?: ThrownPlace;
  /** the value itself, short: only when the application kept values */
  text?: string;
  /** the whole value as data (an object as `{"@": class, field: …}`): only when values are kept */
  full?: unknown;
}

/** A place in the code: a file and a line. */
export interface Place {
  file: string;
  line: number;
}

/** Where an exception was thrown; thrown in an installed package, where the project's own code called into it. */
export interface ThrownPlace extends Place {
  from?: Place;
}

export interface TraceEvent {
  stage: string;
  /** took, gave, threw; or, in a step yielding effects, asked a question or reported how far it was */
  event: 'in' | 'out' | 'failed' | 'asked' | 'progress';
  /** what it took or gave, the exception, the question asked, the progress reported */
  value: Value;
  /** `asked`: the answer it got */
  answer?: Value;
  /** `progress`: how far it was (its last report) */
  progress?: { done: number; total: number | null; label: string | null };
  /** since the run started */
  ms: number;
}

/** Whether an event is a stage ending: it gave something, or threw (not a question or a report on the way). */
export function isEnd(event: TraceEvent): boolean {
  return event.event === 'out' || event.event === 'failed';
}

export interface Run {
  id: string;
  /** the version of the pipeline it ran on */
  version?: string | undefined;
  /** whether the document of that version is among the files read (the run can be replayed on it) */
  versionKept?: boolean;
  /**
   * listed only: whether it is an example, a run the tests kept (from a folder given with
   * `--examples`, labeled with the scenario's title), not one that happened
   */
  example?: boolean;
  /** what the application calls this run (`GET /users/ada`), if it gave a label */
  label?: string | null;
  at: string;
  ms: number;
  outcome: 'value' | 'error' | 'thrown';
  failed: boolean;
  result: Value;
}

export interface Trace extends Run {
  /** `turnout.trace/1` */
  format?: string;
  pipeline: string;
  input: Value;
  events: TraceEvent[];
  /** cut at an event, for stepping (`upTo()`): what comes after it has not happened yet */
  cut?: true;
}

/** What a chip did in a run. */
export interface ChipRun {
  /** how many times it started (an each runs its stages once per item) */
  count: number;
  /** what it gave last, or the exception it threw */
  last?: TraceEvent;
  /** what it gave each time it ended, in order (an each: once per item) */
  ends: TraceEvent[];
  /** the questions it asked, with their answers (a step yielding effects) */
  asked: TraceEvent[];
  /** the last progress it reported */
  progress?: TraceEvent;
}

/** The stage ids a chip stands for: its own, or (a choice, a part) every stage of its pipeline. */
export function stagesOf(chip: Chip, board: Board): string[] {
  if (chip.kind === 'gather') {
    return board.stage !== undefined ? [board.stage] : [];
  }
  if ((chip.kind === 'choice' || chip.kind === 'part') && chip.inside && 'pipeline' in chip.inside) {
    return idsIn(chip.inside.pipeline);
  }

  return [chip.id];
}

/** What every chip of a board did in a run; a chip that did not run is not in the map. */
export function runOn(board: Board, trace: Trace): Map<string, ChipRun> {
  const runs = new Map<string, ChipRun>();
  for (const chip of board.chips) {
    if (chip.kind === 'input' || chip.kind === 'output') {
      continue;
    }
    const ids = new Set(stagesOf(chip, board));
    // a choice or a part: what its pipeline's own stages gave, not what their insides did
    const top =
      chip.inside && 'pipeline' in chip.inside && (chip.kind === 'choice' || chip.kind === 'part')
        ? new Set(chip.inside.pipeline.stages.map((stage) => stage.id))
        : ids;
    const events = trace.events.filter((event) => ids.has(event.stage));
    if (events.length === 0) {
      continue;
    }
    const counted = events.filter((event) => event.event === 'in' && top.has(event.stage));
    const ended = events.filter((event) => isEnd(event) && top.has(event.stage));
    const progress = events.filter((event) => event.event === 'progress' && top.has(event.stage));
    runs.set(chip.id, {
      count: chip.kind === 'choice' || chip.kind === 'part' ? 1 : counted.length,
      ends: ended,
      asked: events.filter((event) => event.event === 'asked' && top.has(event.stage)),
      ...(ended.length > 0 ? { last: ended[ended.length - 1] } : {}),
      ...(progress.length > 0 ? { progress: progress[progress.length - 1] } : {}),
    });
  }
  const anything = runs.size > 0;
  for (const end of board.chips.filter((chip) => chip.kind === 'input' || chip.kind === 'output')) {
    if (anything) {
      runs.set(end.id, { count: 1, ends: [], asked: [] });
    }
  }

  return runs;
}

/**
 * The chip of a board an event belongs to, if it is on this board: its own chip, or the chip of a
 * pipeline of one plain step holding it (stepping does not open those).
 */
export function chipOf(board: Board, event: TraceEvent): Chip | undefined {
  const chips = board.chips.filter((chip) => chip.kind !== 'input' && chip.kind !== 'output');

  return (
    chips.find((chip) => stagesOf(chip, board).includes(event.stage)) ??
    chips.find(
      (chip) => chip.inside !== undefined && single(chip.inside) && idsWithin(chip.inside).includes(event.stage),
    )
  );
}

/** What a chip opens to is a pipeline of one plain step: nothing to see inside but that step. */
function single(inside: Inside): boolean {
  if (!('pipeline' in inside)) {
    return false;
  }
  const [only, ...rest] = inside.pipeline.stages;

  return (
    only !== undefined &&
    rest.length === 0 &&
    ['step', 'tee', 'handler'].includes(only.kind) &&
    only.pipeline === undefined
  );
}

/**
 * The status in a chip's header: it gave a value (✓), a domain error (✖), threw (⚡). A chip that
 * ran more than once says how often each outcome came, the worst first: `✖ InvalidField ×1 · ✓ ×1`;
 * when every run went the same way, once: `✓ ×3`.
 */
export function tag(run: ChipRun): string {
  const times = run.count > 1 ? ` ×${run.count}` : '';
  if (run.last === undefined || run.last.value === undefined) {
    return `running${times}`;
  }
  const outcomes = new Map<string, { rank: number; count: number }>();
  for (const end of run.ends) {
    const [said, rank] = outcome(end);
    const seen = outcomes.get(said) ?? { rank, count: 0 };
    outcomes.set(said, { rank, count: seen.count + 1 });
  }
  if (outcomes.size <= 1) {
    return `${outcome(run.last)[0]}${times}`;
  }

  return [...outcomes.entries()]
    .sort(([, a], [, b]) => a.rank - b.rank)
    .map(([said, { count }]) => `${said} ×${count}`)
    .join(' · ');
}

/** One end of a run, as the tag says it, and how bad it is (0: threw, 1: a domain error, 2: a value). */
function outcome(end: TraceEvent): [string, number] {
  const value = end.value;
  if (end.event === 'failed' || value?.broken) {
    return [`⚡ ${(value?.type ?? 'thrown').replace(/^BrokenPipe: /, '')}`, 0];
  }

  return value?.error ? [`✖ ${value.type}`, 1] : ['✓', 2];
}

/** A progress report, as people read it: `Deleting users 2/2`. */
export function progressOf(event: TraceEvent): string {
  const progress = event.progress;
  if (progress === undefined) {
    return '';
  }
  const count = progress.total === null ? `${progress.done}` : `${progress.done}/${progress.total}`;

  return progress.label === null ? count : `${progress.label} ${count}`;
}

/** A value as people read it, short: the value itself when the run kept it, else its type. */
export function shown(value: Value): string {
  return value.text ?? value.type;
}

/**
 * The whole value, laid out to read: an object as its class and its fields, one per line, nested
 * ones indented; a list as its items; a string quoted.
 */
export function pretty(full: unknown, indent = ''): string {
  if (typeof full === 'string') {
    return JSON.stringify(full);
  }
  if (full === null || typeof full !== 'object') {
    return String(full);
  }
  const inner = `${indent}  `;
  const entries = Object.entries(full as Record<string, unknown>);
  const isList = Array.isArray(full);
  const name =
    !isList && typeof (full as Record<string, unknown>)['@'] === 'string'
      ? `${String((full as Record<string, unknown>)['@'])} `
      : '';
  const fields = entries.filter(([key]) => key !== '@');
  if (fields.length === 0) {
    return isList ? '[]' : `${name}{}`;
  }
  const lines = fields.map(([key, value]) =>
    key === '…'
      ? `${inner}… ${value === true ? '' : String(value)}`.trimEnd()
      : `${inner}${isList ? '' : `${key}: `}${pretty(value, inner)}`,
  );

  return `${name}${isList ? '[' : '{'}\n${lines.join(',\n')}\n${indent}${isList ? ']' : '}'}`;
}

/** Where a run is at a chip's right edge: on which rail, carrying what. */
interface At {
  rail: Rail;
  value: Value;
}

/**
 * What every rail segment of a board carried in a run: a wire's id → the value that went along
 * it. A wire that is not in the map carried nothing: the run went another way, or did not reach
 * it. Read left to right: where the run switched to the error rail, where a handler switched it
 * back, where a choice did not accept the input (and, none accepting it, NoneAccepted leaving the
 * last).
 */
export function wiresOn(board: Board, trace: Trace): Map<string, Value> {
  const leaving = new Map<string, At>();
  const first = trace.events.find(
    (event) => event.event === 'in' && board.chips.some((chip) => topStages(chip, board).has(event.stage)),
  );
  if (first === undefined) {
    return new Map();
  }
  let current: At = { rail: 'value', value: first.value };
  // a run cut at an event (stepping): nothing goes past the chip of that event until it gave
  const latest = trace.cut ? trace.events[trace.events.length - 1] : undefined;
  for (const chip of board.chips) {
    const holdsLatest =
      latest !== undefined &&
      chip.kind !== 'input' &&
      chip.kind !== 'output' &&
      (stagesOf(chip, board).includes(latest.stage) ||
        (chip.inside !== undefined && idsWithin(chip.inside).includes(latest.stage)));
    const gaveLatest = holdsLatest && isEnd(latest) && topStages(chip, board).has(latest.stage);
    if (chip.kind === 'input') {
      leaving.set(chip.id, current);
      continue;
    }
    if (chip.kind === 'output') {
      continue;
    }
    // the chips of a column (an all's parts, a choose's choices) do not stand in a row: nothing
    // passes them by, and the input reaches each one when it starts
    const inColumn = chip.kind === 'part' || chip.kind === 'choice';
    if (holdsLatest && !gaveLatest) {
      // still running at the step looked at: nothing has left it yet
      if (inColumn) {
        continue;
      }
      break;
    }
    const result = resultOf(chip, board, trace);
    if (result === undefined) {
      // not run: what came passes it by, on the rail it came on; the parts of an all and its
      // gathering chip do not stand in a row: nothing passes them by
      if (!inColumn && chip.kind !== 'gather') {
        leaving.set(chip.id, current);
      }
      continue;
    }
    const failed = result.event === 'failed' || result.value.error === true || result.value.broken === true;
    if (chip.kind === 'choice' && result.value.type === 'NotAccepted') {
      // not accepted: the input goes on to the choice under it. When none accepted it, the
      // choose's NoneAccepted leaves from the choice the board says it comes from (the last)
      const none = noneAccepted(chip, board, trace);
      if (none !== undefined) {
        leaving.set(chip.id, { rail: 'error', value: travelling(none) });
      }
      continue;
    } else if (chip.kind === 'tee' && !failed) {
      // a tee passes on the value it was given
    } else {
      current = { rail: failed ? 'error' : 'value', value: travelling(result) };
    }
    leaving.set(chip.id, inColumn ? { rail: failed ? 'error' : 'value', value: travelling(result) } : current);
    if (holdsLatest && !inColumn) {
      break;
    }
  }
  const carried = new Map<string, Value>();
  const started = (chip: Chip): boolean => trace.events.some((event) => topStages(chip, board).has(event.stage));
  for (const wire of board.wires) {
    const at = leaving.get(wire.from.chip);
    const to = board.chips.find((chip) => chip.id === wire.to.chip);
    if ((to?.kind === 'part' || to?.kind === 'choice') && !started(to)) {
      // the input reaches a chip of a column when it starts
      continue;
    }
    if (at !== undefined && at.rail === wire.rail) {
      carried.set(wire.id, at.value);
    }
  }

  return carried;
}

/**
 * The choose's NoneAccepted, when a choice did not accept the input and the board draws
 * NoneAccepted leaving that choice: the trace records it at the choose, not at the choice.
 */
function noneAccepted(chip: Chip, board: Board, trace: Trace): TraceEvent | undefined {
  const saysSo = board.wires.some(
    (wire) => wire.from.chip === chip.id && wire.rail === 'error' && wire.carries.includes('NoneAccepted'),
  );
  if (!saysSo || board.stage === undefined) {
    return undefined;
  }
  const ended = trace.events.filter((event) => isEnd(event) && event.stage === board.stage);
  const last = ended[ended.length - 1];

  return last?.value.error === true && last.value.type === 'NoneAccepted' ? last : undefined;
}

/** What goes on along the rails after an event: a thrown exception travels as a BrokenPipe. */
function travelling(event: TraceEvent): Value {
  return event.event === 'failed'
    ? { ...event.value, type: `BrokenPipe: ${event.value.type}`, error: true, broken: true }
    : event.value;
}

/** What the run ended with on this board: what reached the Output, if anything. */
export function endOn(board: Board, trace: Trace): Value | undefined {
  const carried = wiresOn(board, trace);
  const into = board.wires.filter((wire) => wire.to.chip === 'output' && carried.has(wire.id));

  return into.length > 0 ? carried.get((into[into.length - 1] as Wire).id) : undefined;
}

/** What came into this board in a run: the first value its chips took. */
export function startOn(board: Board, trace: Trace): Value | undefined {
  return trace.events.find(
    (event) => event.event === 'in' && board.chips.some((chip) => topStages(chip, board).has(event.stage)),
  )?.value;
}

/** The run cut at an event: what happened up to it (for stepping). */
export function upTo(trace: Trace, cursor: number): Trace {
  return { ...trace, events: trace.events.slice(0, cursor + 1), cut: true };
}

/**
 * The chips to open, by key, from the top board to the board where a stage is a chip, or null
 * when the stage is on none of them.
 */
export function keysTo(top: Board, stage: string): string[] | null {
  for (const chip of top.chips) {
    if (chip.kind === 'input' || chip.kind === 'output') {
      continue;
    }
    if (topStages(chip, top).has(stage) && chip.kind !== 'choice' && chip.kind !== 'part') {
      return [];
    }
    if (chip.inside !== undefined && idsWithin(chip.inside).includes(stage)) {
      if (single(chip.inside)) {
        // a pipeline of one plain step (a part of an all, say): the step shows on this chip
        return [];
      }
      const deeper = keysTo(boardInside(chip.inside), stage);
      if (deeper !== null) {
        return [chipKey(top, chip), ...deeper];
      }
    }
  }

  return null;
}

/** The boards from the top board to the one where a stage is a chip, or null when it is on none. */
export function pathTo(top: Board, stage: string): Board[] | null {
  const keys = keysTo(top, stage);

  return keys === null ? null : boardsAlong(top, keys).boards;
}

/** The stages whose events are the chip's own: its stage; a choice's or part's top-level stages. */
function topStages(chip: Chip, board: Board): Set<string> {
  if ((chip.kind === 'choice' || chip.kind === 'part') && chip.inside && 'pipeline' in chip.inside) {
    return new Set(chip.inside.pipeline.stages.map((stage) => stage.id));
  }

  return new Set(stagesOf(chip, board));
}

/** What a chip gave last in a run (its last own event out), if it ran. */
function resultOf(chip: Chip, board: Board, trace: Trace): TraceEvent | undefined {
  const own = topStages(chip, board);
  const ended = trace.events.filter((event) => isEnd(event) && own.has(event.stage));

  return ended[ended.length - 1];
}

/** Every stage inside what a chip opens to, however deep. */
function idsWithin(inside: Inside): string[] {
  if ('pipeline' in inside) {
    return idsIn(inside.pipeline);
  }

  return [...(inside.construct.choices ?? []), ...(inside.construct.parts ?? [])].flatMap(idsIn);
}

function idsIn(pipeline: Pipeline): string[] {
  return pipeline.stages.flatMap((stage) => [
    stage.id,
    ...[...(stage.pipeline ? [stage.pipeline] : []), ...(stage.choices ?? []), ...(stage.parts ?? [])].flatMap(idsIn),
  ]);
}

/**
 * Whether a run went through the version of the pipeline shown: a run recorded on another version
 * names stages that may no longer be where they were. Either side without a version (written
 * before versions) is taken as the same.
 */
export function sameVersion(
  run: { version?: string | undefined },
  pipeline: { version?: string | undefined },
): boolean {
  return run.version === undefined || pipeline.version === undefined || run.version === pipeline.version;
}
