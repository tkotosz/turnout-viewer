import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type Board,
  boardInside,
  type Chip,
  chipOf,
  endOn,
  pathTo,
  type Pipeline,
  pipelineBoard,
  pretty,
  runOn,
  shown,
  startOn,
  tag,
  type Trace,
  upTo,
  wiresOn,
} from '../src/index.ts';

// written from the demo application with the library (packages/core/test/write-fixtures.php): a run each, values kept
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

const title = (board: Board, id: string): string => board.chips.find((c: Chip) => c.id === id)?.title ?? id;

/** Every chip that ran, by title, with its status tag. */
function tags(board: Board, trace: Trace): string[] {
  return [...runOn(board, trace).entries()]
    .filter(([id]) => id !== 'input' && id !== 'output')
    .map(([id, chipRun]) => `${title(board, id)}: ${tag(chipRun)}`);
}

/** The rail segments a run went along: `from -rail-> to: value`. */
function path(board: Board, trace: Trace): string[] {
  const carried = wiresOn(board, trace);

  return board.wires
    .filter((wire) => carried.has(wire.id))
    .map((wire) => {
      const value = carried.get(wire.id);

      return `${title(board, wire.from.chip)} -${wire.rail}-> ${title(board, wire.to.chip)}: ${value ? shown(value) : ''}`;
    });
}

const top = pipelineBoard(users);
const choose = inside(top, 'choose');
const create = inside(choose, 'Create a user');

describe('a run on a board', () => {
  it('lights the path: the value rail, switched to the error rail, and back by a handler', () => {
    expect(path(create, run('conflict'))).toEqual([
      'Input -value-> Route: Request(method: "POST", path: "/users", body: array(5), …)',
      'Route -value-> validate all: Request(method: "POST", path: "/users", body: array(5), …)',
      'validate all -value-> Make the user: array(5)',
      'Make the user -value-> SaveUser: User(name: "ada2", email: "ada@example.com")',
      'SaveUser -error-> Created: UserAlreadyExists(email: "ada@example.com")',
      'Created -error-> Answer a conflict: UserAlreadyExists(email: "ada@example.com")',
      'Answer a conflict -value-> ReportInvalid: Response(status: 409, body: "ada@example.com is taken")',
      'ReportInvalid -value-> Output: Response(status: 409, body: "ada@example.com is taken")',
    ]);
  });

  it('tags every chip that ran with how it went', () => {
    expect(tags(create, run('conflict'))).toEqual([
      'Route: ✓',
      'validate all: ✓',
      'Make the user: ✓',
      'SaveUser: ✖ UserAlreadyExists',
      'Answer a conflict: ✓',
    ]);
    expect(
      tags(inside(inside(inside(choose, 'List users'), 'Describe every user'), 'each Describe a user'), run('list')),
    ).toEqual(['Describe: ✓ ×2']);
  });

  it("gives what came in and what went out, for the board's Input and Output", () => {
    const conflict = run('conflict');

    expect(shown(startOn(create, conflict) ?? { type: '' })).toMatch(/^Request\(method: "POST"/);
    expect(shown(endOn(create, conflict) ?? { type: '' })).toBe(
      'Response(status: 409, body: "ada@example.com is taken")',
    );
    expect(shown(endOn(top, conflict) ?? { type: '' })).toBe('Response(status: 409, body: "ada@example.com is taken")');
  });

  it('shows the input going from choice to choice until one accepts it', () => {
    expect(path(choose, run('compare-missing'))).toEqual([
      'Input -value-> Create a user: Request(method: "GET", path: "/compare/ada/bob", body: list(0), …)',
      'Create a user -input-> Import users: Request(method: "GET", path: "/compare/ada/bob", body: list(0), …)',
      'Import users -input-> List users: Request(method: "GET", path: "/compare/ada/bob", body: list(0), …)',
      'List users -input-> Get a user: Request(method: "GET", path: "/compare/ada/bob", body: list(0), …)',
      'Get a user -input-> Compare two users: Request(method: "GET", path: "/compare/ada/bob", body: list(0), …)',
      'Compare two users -value-> Output: Response(status: 404, body: "no user bob")',
    ]);
  });

  it('shows the parts of an all, the first error stopping it', () => {
    const all = inside(inside(choose, 'Compare two users'), 'all');

    expect(path(all, run('compare-missing'))).toEqual([
      'Input -value-> first: Request(method: "GET", path: "/compare/ada/bob", body: list(0), …)',
      'first -value-> by name: User(name: "ada", email: "ada@example.com")',
      'Input -value-> second: Request(method: "GET", path: "/compare/ada/bob", body: list(0), …)',
      'second -error-> by name: UserNotFound(name: "bob")',
      'by name -error-> Output: UserNotFound(name: "bob")',
    ]);
  });

  it('keeps a tee on the value rail', () => {
    expect(path(inside(choose, 'List users'), run('list'))).toContain('Audit -value-> Listed: list(2)');
  });

  it('leaves dark what a run did not reach', () => {
    expect(tags(inside(choose, 'Import users'), run('nowhere'))).toEqual(['Route: ✖ NotAccepted']);
    expect(path(inside(inside(choose, 'Compare two users'), 'all'), run('nowhere'))).toEqual([]);
  });
});

describe('stepping through a run', () => {
  it('finds the boards to open for every event, and the chip on the last one', () => {
    const conflict = run('conflict');
    const steps = conflict.events.map((event) => {
      const boards = pathTo(top, event.stage);
      const last = boards?.[boards.length - 1];

      return `${boards?.map((b) => b.title).join(' › ')} | ${last && chipOf(last, event)?.title}`;
    });

    expect(steps[0]).toBe('Users | choose');
    expect(steps).toContain('Users › choose › Create a user | SaveUser');
    expect(steps).toContain('Users › choose › Create a user › validate all | name');
    expect(steps).toContain('Users › choose › Create a user › Answer a conflict | Conflict');
  });

  it('does not open a pipeline of one plain step: the step shows on its chip', () => {
    const conflict = run('conflict');
    const email = conflict.events.find((event) => event.value.text === '"ada@example.com"');
    const boards = email === undefined ? null : pathTo(top, email.stage);
    const last = boards?.[boards.length - 1];

    expect(boards?.map((b) => b.title)).toEqual(['Users', 'choose', 'Create a user', 'validate all']);
    expect(last && email && chipOf(last, email)?.title).toBe('email');
  });

  it('lights an all only as far as its parts have run, at a step', () => {
    const conflict = run('conflict');
    const email = conflict.events.findIndex((event) => event.value.text === '"ada@example.com"');
    const validate = inside(create, 'validate all');

    expect(path(validate, upTo(conflict, email))).toEqual([
      'Input -value-> name: Request(method: "POST", path: "/users", body: array(5), …)',
      'name -value-> by name: "ada2"',
      'Input -value-> email: Request(method: "POST", path: "/users", body: array(5), …)',
      'email -value-> by name: "ada@example.com"',
    ]);
  });

  it('lights the path only up to the step', () => {
    const conflict = run('conflict');
    const save = conflict.events.findIndex(
      (event) => event.event === 'out' && event.value.type === 'UserAlreadyExists',
    );

    expect(path(create, upTo(conflict, save)).at(-1)).toBe(
      'SaveUser -error-> Created: UserAlreadyExists(email: "ada@example.com")',
    );
  });
});

describe('a value kept whole', () => {
  it('is laid out to read, nested values indented', () => {
    const request = run('conflict').events[0]?.value.full;

    expect(pretty(request)).toBe(
      [
        'Request {',
        '  method: "POST",',
        '  path: "/users",',
        '  body: {',
        '    name: "ada2",',
        '    email: "ada@example.com",',
        '    password: "correct horse",',
        '    confirm: "correct horse",',
        '    terms: "yes"',
        '  },',
        '  rows: []',
        '}',
      ].join('\n'),
    );
    expect(pretty(['a', 1, null])).toBe('[\n  "a",\n  1,\n  null\n]');
  });
});
