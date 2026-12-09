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
  type TraceEvent,
  upTo,
  type Value,
  wiresOn,
} from '../src/index.ts';

// written from the demo application with the library (packages/core/test/write-fixtures.php): a run each, values kept
const exported = JSON.parse(readFileSync(new URL('./pipelines.json', import.meta.url), 'utf8')) as Record<
  string,
  Pipeline
>;
const users = exported['Users API'] as Pipeline;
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
const create = inside(choose, 'Sign up');

describe('a run on a board', () => {
  it('lights the path: the value rail, switched to the error rail, and back by a handler', () => {
    // a PSR-7 message has no public properties: it shows as its class
    expect(path(create, run('conflict'))).toEqual([
      'Input -value-> POST /users: ServerRequest(method: "POST", path: "/users", headers: array(1), …)',
      'POST /users -value-> Read SignUpForm: Matched(request: ServerRequest(method: "POST", path: "/users", headers: array(1), …), rou…',
      'Read SignUpForm -value-> validate all: SignUpForm(name: "ada2", email: "ada@example.com", password: ***, …)',
      'validate all -value-> NewAccount: array(5)',
      'NewAccount -value-> SaveAccount: Account(user: User(name: "ada2", email: "ada@example.com"), password: ***)',
      'SaveAccount -error-> Created: UserAlreadyExists(email: "ada@example.com")',
      'Created -error-> Answer a conflict: UserAlreadyExists(email: "ada@example.com")',
      'Answer a conflict -value-> ReportInvalid: Response(status: 409, headers: array(1), body: array(3))',
      'ReportInvalid -value-> Output: Response(status: 409, headers: array(1), body: array(3))',
    ]);
  });

  it('tags every chip that ran with how it went', () => {
    expect(tags(create, run('conflict'))).toEqual([
      'POST /users: ✓',
      'Read SignUpForm: ✓',
      'validate all: ✓',
      'NewAccount: ✓',
      'SaveAccount: ✖ UserAlreadyExists',
      'Answer a conflict: ✓',
    ]);
    // a chip that ran more than once: how often each outcome came, the worst first
    expect(tags(inside(inside(choose, 'Import users'), 'validate each Check a row'), run('import-invalid'))).toEqual([
      'CheckRow: ✖ InvalidField ×1 · ✓ ×1',
    ]);
  });

  it("gives what came in and what went out, for the board's Input and Output", () => {
    const conflict = run('conflict');

    expect(shown(startOn(create, conflict) ?? { type: '' })).toBe(
      'ServerRequest(method: "POST", path: "/users", headers: array(1), …)',
    );
    expect(shown(endOn(create, conflict) ?? { type: '' })).toBe(
      'Response(status: 409, headers: array(1), body: array(3))',
    );
    expect(shown(endOn(top, conflict) ?? { type: '' })).toBe(
      'Response(status: 409, headers: array(1), body: array(3))',
    );
    const validate = inside(create, 'validate all');
    expect(shown(startOn(validate, conflict) ?? { type: '' })).toMatch(/^SignUpForm\(name: "ada2"/);
  });

  it('shows the input going from choice to choice until one accepts it, and the error it gives leaving', () => {
    expect(path(choose, run('compare-missing'))).toEqual([
      'Input -value-> Sign up: ServerRequest(method: "GET", path: "/compare/ada/bob")',
      'Sign up -input-> Import users: ServerRequest(method: "GET", path: "/compare/ada/bob")',
      'Import users -input-> List users: ServerRequest(method: "GET", path: "/compare/ada/bob")',
      'List users -input-> Get a user: ServerRequest(method: "GET", path: "/compare/ada/bob")',
      'Get a user -input-> Compare two users: ServerRequest(method: "GET", path: "/compare/ada/bob")',
      'Compare two users -error-> Delete a user: UserNotFound(name: "bob")',
      'Delete a user -error-> Sign in: UserNotFound(name: "bob")',
      'Sign in -error-> Sign out: UserNotFound(name: "bob")',
      'Sign out -error-> Output: UserNotFound(name: "bob")',
    ]);
  });

  it('shows the parts of an all, the first error stopping it', () => {
    const all = inside(inside(choose, 'Compare two users'), 'all');

    expect(path(all, run('compare-missing'))).toEqual([
      'Input -value-> first: Compared(first: "ada", second: "bob")',
      'first -value-> by name: User(name: "ada", email: "ada@example.com")',
      'Input -value-> second: Compared(first: "ada", second: "bob")',
      'second -error-> by name: UserNotFound(name: "bob")',
      'by name -error-> Output: UserNotFound(name: "bob")',
    ]);
  });

  it('keeps a tee on the value rail', () => {
    expect(path(inside(choose, 'List users'), run('list'))).toContain(
      'Audit -value-> Listed: Listing(users: list(2), type: "application/json")',
    );
  });

  it('leaves dark what a run did not reach', () => {
    expect(tags(inside(choose, 'Import users'), run('nowhere'))).toEqual(['POST /users/import: ✖ NotAccepted']);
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

    expect(steps[0]).toBe('Users API | Same origin');
    expect(steps).toContain('Users API | choose');
    expect(steps).toContain('Users API › choose › Sign up | SaveAccount');
    expect(steps).toContain('Users API › choose › Sign up › validate all | name');
    expect(steps).toContain('Users API › choose › Sign up › Answer a conflict | Conflict');
  });

  it('does not open a pipeline of one plain step: the step shows on its chip', () => {
    const conflict = run('conflict');
    const email = conflict.events.find((event) => event.value.text === '"ada@example.com"');
    const boards = email === undefined ? null : pathTo(top, email.stage);
    const last = boards?.[boards.length - 1];

    expect(boards?.map((b) => b.title)).toEqual(['Users API', 'choose', 'Sign up', 'validate all']);
    expect(last && email && chipOf(last, email)?.title).toBe('email');
  });

  it('lights an all only as far as its parts have run, at a step', () => {
    const conflict = run('conflict');
    const email = conflict.events.findIndex((event) => event.value.text === '"ada@example.com"');
    const validate = inside(create, 'validate all');

    expect(path(validate, upTo(conflict, email))).toEqual([
      'Input -value-> name: SignUpForm(name: "ada2", email: "ada@example.com", password: ***, …)',
      'name -value-> by name: "ada2"',
      'Input -value-> email: SignUpForm(name: "ada2", email: "ada@example.com", password: ***, …)',
      'email -value-> by name: "ada@example.com"',
    ]);
  });

  it('lights the path only up to the step', () => {
    const conflict = run('conflict');
    const save = conflict.events.findIndex(
      (event) => event.event === 'out' && event.value.type === 'UserAlreadyExists',
    );

    expect(path(create, upTo(conflict, save)).at(-1)).toBe(
      'SaveAccount -error-> Created: UserAlreadyExists(email: "ada@example.com")',
    );
  });
});

describe('a value kept whole', () => {
  it('is laid out to read, nested values indented', () => {
    const invalid = run('import-invalid').events.find((event) => event.value.type === 'Invalid')?.value.full;

    expect(pretty(invalid)).toBe(
      [
        'Invalid {',
        '  errors: {',
        '    1: InvalidField {',
        '      field: "name",',
        '      problem: "at least 2 characters"',
        '    }',
        '  }',
        '}',
      ].join('\n'),
    );
    expect(pretty(['a', 1, null])).toBe('[\n  "a",\n  1,\n  null\n]');
  });
});

describe('the tag of a chip that ran more than once', () => {
  const end = (value: Value, event: TraceEvent['event'] = 'out'): TraceEvent => ({ stage: '1', event, value, ms: 0 });
  const ran = (...ends: TraceEvent[]): string => tag({ count: ends.length, ends, last: ends[ends.length - 1] });

  it('says each outcome with how often it came, the worst first', () => {
    expect(
      ran(
        end({ type: 'Row' }),
        end({ type: 'InvalidField', error: true }),
        end({ type: 'BrokenPipe: RuntimeException', broken: true }, 'failed'),
        end({ type: 'InvalidField', error: true }),
      ),
    ).toBe('⚡ RuntimeException ×1 · ✖ InvalidField ×2 · ✓ ×1');
  });

  it('says an outcome every run had once', () => {
    expect(ran(end({ type: 'Row' }), end({ type: 'Row' }), end({ type: 'Row' }))).toBe('✓ ×3');
  });
});
