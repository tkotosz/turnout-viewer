import { type Board, boardInside, type Chip, type Inside, type Rail, type Wire } from './board.ts';
import type { Pipeline } from './format.ts';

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
  /** the value itself, short: only when the application kept values */
  text?: string;
  /** the whole value as data (an object as `{"@": class, field: …}`): only when values are kept */
  full?: unknown;
}

export interface TraceEvent {
  stage: string;
  event: 'in' | 'out' | 'failed';
  value: Value;
  /** since the run started */
  ms: number;
}

export interface Run {
  id: string;
  /** what the application calls this run (`GET /users/ada`), if it gave a label */
  label?: string | null;
  at: string;
  ms: number;
  outcome: 'value' | 'error' | 'thrown';
  failed: boolean;
  result: Value;
}

export interface Trace extends Run {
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
}

/** The stage ids a chip stands for: its own, or (a choice, a part) every stage of its pipeline. */
export function stagesOf(chip: Chip, board: Board): string[] {
  if (chip.kind === 'combine') {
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
    const ended = events.filter((event) => event.event !== 'in' && top.has(event.stage));
    runs.set(chip.id, {
      count: chip.kind === 'choice' || chip.kind === 'part' ? 1 : counted.length,
      ...(ended.length > 0 ? { last: ended[ended.length - 1] } : {}),
    });
  }
  const anything = runs.size > 0;
  for (const end of board.chips.filter((chip) => chip.kind === 'input' || chip.kind === 'output')) {
    if (anything) {
      runs.set(end.id, { count: 1 });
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

/** The status in a chip's header: it gave a value (✓), a domain error (✖), threw (⚡); ×n runs. */
export function tag(run: ChipRun): string {
  const times = run.count > 1 ? ` ×${run.count}` : '';
  const value = run.last?.value;
  if (run.last === undefined || value === undefined) {
    return `running${times}`;
  }
  if (run.last.event === 'failed' || value.broken) {
    return `⚡ ${value.type.replace(/^BrokenPipe: /, '')}${times}`;
  }

  return value.error ? `✖ ${value.type}${times}` : `✓${times}`;
}

/**
 * A chip in two runs compared: what each did there, and how they differ: `way`, the runs went
 * another way here (one ran it and the other not, or one ended well and the other with an error
 * or an exception); `value`, the same way with another value; or not at all.
 */
export interface Compared {
  a?: ChipRun;
  b?: ChipRun;
  differs: 'way' | 'value' | null;
}

/** Two runs on a board: for every chip but the board's ends, what each run did there, and how they differ. */
export function compareOn(board: Board, a: Trace, b: Trace): Map<string, Compared> {
  const ranA = runOn(board, a);
  const ranB = runOn(board, b);
  const compared = new Map<string, Compared>();
  for (const chip of board.chips) {
    if (chip.kind === 'input' || chip.kind === 'output') {
      continue;
    }
    const inA = ranA.get(chip.id);
    const inB = ranB.get(chip.id);
    if (inA === undefined && inB === undefined) {
      continue;
    }
    // the way: ran or not, and how it ended (✓, which error, which exception), not how many times
    const way = (run: ChipRun | undefined): string => (run === undefined ? 'not run' : tag(run).replace(/ ×\d+$/, ''));
    // the whole value when the runs kept it, else its short form
    const value = (run: ChipRun | undefined): string =>
      run?.last === undefined ? '' : JSON.stringify(run.last.value.full ?? shown(run.last.value));
    compared.set(chip.id, {
      ...(inA !== undefined ? { a: inA } : {}),
      ...(inB !== undefined ? { b: inB } : {}),
      differs: way(inA) !== way(inB) ? 'way' : value(inA) !== value(inB) ? 'value' : null,
    });
  }

  return compared;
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
 * back, where a choice did not accept the input.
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
    const gaveLatest = holdsLatest && latest.event !== 'in' && topStages(chip, board).has(latest.stage);
    if (chip.kind === 'input') {
      leaving.set(chip.id, current);
      continue;
    }
    if (chip.kind === 'output') {
      continue;
    }
    if (holdsLatest && !gaveLatest) {
      // still running at the step looked at: nothing has left it yet
      if (chip.kind === 'part') {
        continue;
      }
      break;
    }
    const result = resultOf(chip, board, trace);
    if (result === undefined) {
      // not run: what came passes it by, on the rail it came on; the parts of an all and its
      // combining chip do not stand in a row: nothing passes them by
      if (chip.kind !== 'part' && chip.kind !== 'combine') {
        leaving.set(chip.id, current);
      }
      continue;
    }
    const failed = result.event === 'failed' || result.value.error === true || result.value.broken === true;
    if (chip.kind === 'choice' && result.value.type === 'NotAccepted') {
      // not accepted: the input goes on to the next choice
      current = { rail: 'input', value: first.value };
    } else if (chip.kind === 'tee' && !failed) {
      // a tee passes on the value it was given
    } else {
      current = { rail: failed ? 'error' : 'value', value: travelling(result) };
    }
    leaving.set(
      chip.id,
      chip.kind === 'part' ? { rail: failed ? 'error' : 'value', value: travelling(result) } : current,
    );
    if (holdsLatest && chip.kind !== 'part') {
      break;
    }
  }
  const carried = new Map<string, Value>();
  const started = (chip: Chip): boolean => trace.events.some((event) => topStages(chip, board).has(event.stage));
  for (const wire of board.wires) {
    const at = leaving.get(wire.from.chip);
    const to = board.chips.find((chip) => chip.id === wire.to.chip);
    if (to?.kind === 'part' && !started(to)) {
      // the input of an all reaches a part when the part starts
      continue;
    }
    if (at !== undefined && at.rail === wire.rail) {
      carried.set(wire.id, at.value);
    }
  }

  return carried;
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
 * The boards from the top board to the one where a stage is a chip (the boards to open to see
 * it), or null when the stage is on none of them.
 */
export function pathTo(top: Board, stage: string): Board[] | null {
  for (const chip of top.chips) {
    if (chip.kind === 'input' || chip.kind === 'output') {
      continue;
    }
    if (topStages(chip, top).has(stage) && chip.kind !== 'choice' && chip.kind !== 'part') {
      return [top];
    }
    if (chip.inside !== undefined && idsWithin(chip.inside).includes(stage)) {
      if (single(chip.inside)) {
        // a pipeline of one plain step (a part of an all, say): the step shows on this chip
        return [top];
      }
      const deeper = pathTo(boardInside(chip.inside), stage);
      if (deeper !== null) {
        return [top, ...deeper];
      }
    }
  }

  return null;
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
  const ended = trace.events.filter((event) => event.event !== 'in' && own.has(event.stage));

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
