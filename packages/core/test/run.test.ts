import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  badge,
  type Board,
  boardInside,
  type Chip,
  chipOf,
  type Pipeline,
  pipelineBoard,
  runOn,
  type Trace,
} from '../src/index.ts';

// written by the PHP side from its example application: a run each, recorded by Trace\Traces
const exported = JSON.parse(readFileSync(new URL('./pipelines.json', import.meta.url), 'utf8')) as Record<
  string,
  Pipeline
>;
const users = exported['Users'] as Pipeline;
const run = (name: string): Trace =>
  JSON.parse(readFileSync(new URL(`./runs/${name}.json`, import.meta.url), 'utf8')) as Trace;

function inside(board: Board, title: string): Board {
  const chip = board.chips.find((c) => c.title === title);
  if (chip?.inside === undefined) {
    throw new Error(`${title} does not open`);
  }

  return boardInside(chip.inside);
}

/** Every chip that ran, by title, with its badge. */
function badges(board: Board, trace: Trace): string[] {
  const runs = runOn(board, trace);
  const title = (id: string): string => board.chips.find((c: Chip) => c.id === id)?.title ?? id;

  return [...runs.entries()]
    .filter(([id]) => id !== 'input' && id !== 'output')
    .map(([id, chipRun]) => `${title(id)}: ${badge(chipRun)}`);
}

const choose = inside(pipelineBoard(users), 'choose');

describe('a run on the boards', () => {
  it('lights the chips that ran, with what they gave', () => {
    const conflict = run('conflict');

    expect(badges(pipelineBoard(users), conflict)).toEqual(['choose: → Response']);
    expect(badges(choose, conflict)).toEqual(['Create a user: → Response']);
    expect(badges(inside(choose, 'Create a user'), conflict)).toEqual([
      'Route: → Request',
      'validate all: → User',
      'SaveUser: ✖ UserAlreadyExists',
      'Answer a conflict: → Response',
    ]);
  });

  it('shows the error handled inside a handler pipeline', () => {
    const answer = inside(inside(choose, 'Create a user'), 'Answer a conflict');

    expect(badges(answer, run('conflict'))).toEqual(['LogConflict: → null', 'Conflict: → Response']);
  });

  it('counts the runs of an item pipeline', () => {
    const describe = inside(inside(inside(choose, 'List users'), 'Describe every user'), 'each Describe a user');

    expect(badges(describe, run('list'))).toEqual(['Describe: → string ×2']);
  });

  it('shows the choices not taken as not accepted, and the first error of an all stopping it', () => {
    const missing = run('compare-missing');

    expect(badges(choose, missing)).toEqual([
      'Create a user: ✖ NotAccepted',
      'Import users: ✖ NotAccepted',
      'List users: ✖ NotAccepted',
      'Get a user: ✖ NotAccepted',
      'Compare two users: → Response',
    ]);
    const all = inside(inside(choose, 'Compare two users'), 'all');
    expect(badges(all, missing)).toEqual([
      'the first: → User',
      'the second: ✖ UserNotFound',
      'Compare: ✖ UserNotFound',
    ]);
  });

  it('shows every problem of a validation collected', () => {
    const importing = inside(choose, 'Import users');

    expect(badges(importing, run('import-invalid'))).toEqual([
      'Route: → Request',
      'ReadRows: → list(2)',
      'validate each Check a row: ✖ Invalid',
      'ReportInvalidRows: → Response',
    ]);
  });

  it('finds the chip of every event that is on a board', () => {
    const create = inside(choose, 'Create a user');
    const trace = run('conflict');
    const on = trace.events.map((event) => chipOf(create, event)?.title).filter((title) => title !== undefined);

    expect(on[0]).toBe('Route');
    expect(on).toContain('Answer a conflict');
    expect(chipOf(pipelineBoard(users), trace.events[0] as Trace['events'][number])?.title).toBe('choose');
  });

  it('leaves dark what a run did not reach', () => {
    const nowhere = run('nowhere');

    // the import's guard ran, and did not accept the request: nothing after it ran
    expect(badges(inside(choose, 'Import users'), nowhere)).toEqual(['Route: ✖ NotAccepted']);
    expect(runOn(inside(inside(choose, 'Compare two users'), 'all'), nowhere).size).toBe(0);
  });
});
