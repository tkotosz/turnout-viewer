import type { Board, Chip } from './board.ts';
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

/** The chip of a board an event belongs to, if it is on this board. */
export function chipOf(board: Board, event: TraceEvent): Chip | undefined {
  return board.chips.find(
    (chip) => chip.kind !== 'input' && chip.kind !== 'output' && stagesOf(chip, board).includes(event.stage),
  );
}

/** What a badge says of a chip's run: what it gave (→), the error (✖), the exception (⚡), how many times. */
export function badge(run: ChipRun): string {
  const times = run.count > 1 ? ` ×${run.count}` : '';
  if (run.last === undefined) {
    return times.trim();
  }
  const value = run.last.value;
  const text = value.text !== undefined ? ` ${value.text}` : '';
  if (run.last.event === 'failed') {
    return `⚡ ${value.type}${times}`;
  }
  if (value.broken) {
    return `⚡ ${value.type.replace(/^BrokenPipe: /, '')}${times}`;
  }

  return `${value.error ? '✖' : '→'} ${value.type}${text}${times}`;
}

function idsIn(pipeline: Pipeline): string[] {
  return pipeline.stages.flatMap((stage) => [
    stage.id,
    ...[...(stage.pipeline ? [stage.pipeline] : []), ...(stage.choices ?? []), ...(stage.parts ?? [])].flatMap(idsIn),
  ]);
}
