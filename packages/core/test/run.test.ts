import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type Board,
  boardInside,
  type Chip,
  chipOf,
  compareOn,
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

// written by the PHP side from its example application: a run each, recorded by Trace\Traces with values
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
      'validate all -value-> SaveUser: User(name: "ada2", email: "ada@example.com")',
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
      'Input -value-> the first: Request(method: "GET", path: "/compare/ada/bob", body: list(0), …)',
      'the first -value-> Compare: User(name: "ada", email: "ada@example.com")',
      'Input -value-> the second: Request(method: "GET", path: "/compare/ada/bob", body: list(0), …)',
      'the second -error-> Compare: UserNotFound(name: "bob")',
      'Compare -error-> Output: UserNotFound(name: "bob")',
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
      'name -value-> Make the user: "ada2"',
      'Input -value-> email: Request(method: "POST", path: "/users", body: array(5), …)',
      'email -value-> Make the user: "ada@example.com"',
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

describe('two runs compared', () => {
  const differing = (board: Board, a: Trace, b: Trace, how: 'way' | 'value'): string[] =>
    [...compareOn(board, a, b).entries()].filter(([, c]) => c.differs === how).map(([id]) => title(board, id));

  it('marks the chips where two runs went another way', () => {
    // a user created, and one whose email was taken: the same way until saving
    expect(differing(create, run('created'), run('conflict'), 'way')).toEqual([
      'SaveUser',
      'Created',
      'Answer a conflict',
    ]);
    // the same way with other values
    expect(differing(create, run('created'), run('conflict'), 'value')).toEqual(['Route', 'validate all']);
    // on the top board both went through choose to a Response
    expect(differing(top, run('created'), run('conflict'), 'way')).toEqual([]);
  });

  it('marks a chip one run reached and the other did not', () => {
    expect(differing(choose, run('created'), run('nowhere'), 'way')).toEqual([
      'Create a user',
      'Import users',
      'List users',
      'Get a user',
      'Compare two users',
    ]);
  });

  it('finds nothing different in a run compared with itself', () => {
    expect([...compareOn(create, run('conflict'), run('conflict')).values()].every((c) => c.differs === null)).toBe(
      true,
    );
  });
});
