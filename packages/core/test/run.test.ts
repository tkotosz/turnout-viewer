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
  sameVersion,
  progressOf,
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
const choose = inside(top, 'Choose the endpoint');
// the endpoint (HTTP), and the use case it runs
const create = inside(choose, 'Sign up endpoint');
const signUp = inside(create, 'Sign up');

describe('a run on a board', () => {
  it('lights the path: the value rail, switched to the error rail, and back by a handler', () => {
    // a PSR-7 message has no public properties: it shows as its class
    expect(path(create, run('conflict'))).toEqual([
      'Input -value-> POST /users: ServerRequest(method: "POST", path: "/users", headers: array(1), …)',
      'POST /users -value-> Read NewUser: Matched(request: ServerRequest(method: "POST", path: "/users", headers: array(1), …), rou…',
      'Read NewUser -value-> Sign up: NewUser(name: "ada2", email: "ada@example.com", password: ***, …)',
      'Sign up -error-> RespondCreated: UserAlreadyExists(email: "ada@example.com")',
      'RespondCreated -error-> ReportInvalid: UserAlreadyExists(email: "ada@example.com")',
      'ReportInvalid -error-> AnswerConflict: UserAlreadyExists(email: "ada@example.com")',
      'AnswerConflict -value-> Unprocessable input: Response(status: 409, headers: array(1), body: array(3))',
      'Unprocessable input -value-> Bad request: Response(status: 409, headers: array(1), body: array(3))',
      'Bad request -value-> Output: Response(status: 409, headers: array(1), body: array(3))',
    ]);
    expect(path(signUp, run('conflict'))).toEqual([
      'Input -value-> validate all: NewUser(name: "ada2", email: "ada@example.com", password: ***, …)',
      'validate all -value-> NewAccount: array(5)',
      'NewAccount -value-> SaveAccount: Account(user: User(name: "ada2", email: "ada@example.com"), password: ***)',
      'SaveAccount -error-> Note a conflict: UserAlreadyExists(email: "ada@example.com")',
      'Note a conflict -error-> Output: UserAlreadyExists(email: "ada@example.com")',
    ]);
  });

  it('tags every chip that ran with how it went', () => {
    expect(tags(create, run('conflict'))).toEqual([
      'POST /users: ✓',
      'Read NewUser: ✓',
      'Sign up: ✖ UserAlreadyExists',
      'AnswerConflict: ✓',
    ]);
    expect(tags(signUp, run('conflict'))).toEqual([
      'validate all: ✓',
      'NewAccount: ✓',
      'SaveAccount: ✖ UserAlreadyExists',
      'Note a conflict: ✖ UserAlreadyExists',
    ]);
    // a chip that ran more than once: how often each outcome came, the worst first
    expect(
      tags(
        inside(inside(inside(choose, 'Import users endpoint'), 'Import users'), 'validate each Check a row'),
        run('import-invalid'),
      ),
    ).toEqual(['CheckRow: ✖ InvalidField ×1 · ✓ ×1']);
  });

  it("gives what came in and what went out, for the board's Input and Output", () => {
    const conflict = run('conflict');

    expect(shown(startOn(create, conflict) ?? { type: '' })).toBe(
      'ServerRequest(method: "POST", path: "/users", headers: array(1), …)',
    );
    // the endpoint answers the conflict itself, and the application gives its answer on
    expect(shown(endOn(create, conflict) ?? { type: '' })).toBe(
      'Response(status: 409, headers: array(1), body: array(3))',
    );
    expect(shown(endOn(top, conflict) ?? { type: '' })).toBe(
      'Response(status: 409, headers: array(1), body: array(3))',
    );
    expect(shown(startOn(signUp, conflict) ?? { type: '' })).toMatch(/^NewUser\(name: "ada2"/);
    const validate = inside(signUp, 'validate all');
    expect(shown(startOn(validate, conflict) ?? { type: '' })).toMatch(/^NewUser\(name: "ada2"/);
  });

  it('shows the input reaching each choice it is tried on, and the answer of the one taking it leaving', () => {
    expect(path(choose, run('compare-missing'))).toEqual([
      'Input -value-> Sign up endpoint: ServerRequest(method: "GET", path: "/compare/ada/bob")',
      'Input -value-> Import users endpoint: ServerRequest(method: "GET", path: "/compare/ada/bob")',
      'Input -value-> List users endpoint: ServerRequest(method: "GET", path: "/compare/ada/bob")',
      'Input -value-> Get a user endpoint: ServerRequest(method: "GET", path: "/compare/ada/bob")',
      'Input -value-> Compare two users endpoint: ServerRequest(method: "GET", path: "/compare/ada/bob")',
      // the endpoint answers the user it does not find: its response leaves on the value rail
      'Compare two users endpoint -value-> first accepted: Response(status: 404, headers: array(1), body: array(3))',
      'first accepted -value-> Output: Response(status: 404, headers: array(1), body: array(3))',
    ]);
    // a request no choice takes: tried on all nine, NoneAccepted leaves the choose from the last,
    // where the board says it comes from (the trace records it at the choose itself)
    const request = 'ServerRequest(method: "GET", path: "/nowhere")';
    expect(path(choose, run('nowhere'))).toEqual([
      `Input -value-> Sign up endpoint: ${request}`,
      `Input -value-> Import users endpoint: ${request}`,
      `Input -value-> List users endpoint: ${request}`,
      `Input -value-> Get a user endpoint: ${request}`,
      `Input -value-> Compare two users endpoint: ${request}`,
      `Input -value-> Delete a user endpoint: ${request}`,
      `Input -value-> Delete matching users endpoint: ${request}`,
      `Input -value-> Sign in endpoint: ${request}`,
      `Input -value-> Sign out endpoint: ${request}`,
      'Sign out endpoint -error-> first accepted: NoneAccepted(declined: list(9))',
      'first accepted -error-> Output: NoneAccepted(declined: list(9))',
    ]);
  });

  it('lights NoneAccepted leaving the last choice only once the choose gave it', () => {
    const nowhere = run('nowhere');
    const gave = nowhere.events.findIndex((event) => event.stage === choose.stage && event.event === 'out');
    const leaving = (trace: Trace): string[] =>
      path(choose, trace).filter((segment) => segment.startsWith('Sign out endpoint -error-> '));

    expect(leaving(upTo(nowhere, gave - 1))).toEqual([]);
    expect(leaving(upTo(nowhere, gave))).toEqual([
      'Sign out endpoint -error-> first accepted: NoneAccepted(declined: list(9))',
    ]);
  });

  it('shows the parts of an all, the first error stopping it', () => {
    const all = inside(inside(inside(choose, 'Compare two users endpoint'), 'Compare two users'), 'all');

    expect(path(all, run('compare-missing'))).toEqual([
      'Input -value-> first: Pair(first: "ada", second: "bob")',
      'first -value-> by name: User(name: "ada", email: "ada@example.com")',
      'Input -value-> second: Pair(first: "ada", second: "bob")',
      'second -error-> by name: UserNotFound(name: "bob")',
      'by name -error-> Output: UserNotFound(name: "bob")',
    ]);
  });

  it('keeps a tee on the value rail', () => {
    const list = inside(inside(inside(inside(choose, 'List users endpoint'), 'all'), 'users'), 'List users');

    expect(path(list, run('list'))).toEqual([
      'Input -value-> FindPage: PageOfUsers(page: 1, perPage: 20)',
      'FindPage -value-> Audit: Listing(users: list(2), page: 1, pages: 1)',
      'Audit -value-> Output: Listing(users: list(2), page: 1, pages: 1)',
    ]);
  });

  it('leaves dark what a run did not reach', () => {
    expect(tags(inside(choose, 'Import users endpoint'), run('nowhere'))).toEqual([
      'POST /users/import: ✖ NotAccepted',
    ]);
    expect(
      path(inside(inside(inside(choose, 'Compare two users endpoint'), 'Compare two users'), 'all'), run('nowhere')),
    ).toEqual([]);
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
    expect(steps).toContain('Users API | Choose the endpoint');
    expect(steps).toContain('Users API › Choose the endpoint › Sign up endpoint | Read NewUser');
    expect(steps).toContain('Users API › Choose the endpoint › Sign up endpoint › Sign up | SaveAccount');
    expect(steps).toContain('Users API › Choose the endpoint › Sign up endpoint › Sign up › validate all | name');
    expect(steps).toContain(
      'Users API › Choose the endpoint › Sign up endpoint › Sign up › Note a conflict | LogConflict',
    );
    // the endpoint answers the conflict; the choose's answer is the run's last step
    expect(steps).toContain('Users API › Choose the endpoint › Sign up endpoint | AnswerConflict');
    expect(steps.at(-1)).toBe('Users API | Choose the endpoint');
  });

  it('does not open a pipeline of one plain step: the step shows on its chip', () => {
    const conflict = run('conflict');
    const email = conflict.events.find((event) => event.value.text === '"ada@example.com"');
    const boards = email === undefined ? null : pathTo(top, email.stage);
    const last = boards?.[boards.length - 1];

    expect(boards?.map((b) => b.title)).toEqual([
      'Users API',
      'Choose the endpoint',
      'Sign up endpoint',
      'Sign up',
      'validate all',
    ]);
    expect(last && email && chipOf(last, email)?.title).toBe('email');
  });

  it('lights an all only as far as its parts have run, at a step', () => {
    const conflict = run('conflict');
    const email = conflict.events.findIndex((event) => event.value.text === '"ada@example.com"');
    const validate = inside(signUp, 'validate all');

    expect(path(validate, upTo(conflict, email))).toEqual([
      'Input -value-> name: NewUser(name: "ada2", email: "ada@example.com", password: ***, …)',
      'name -value-> by name: "ada2"',
      'Input -value-> email: NewUser(name: "ada2", email: "ada@example.com", password: ***, …)',
      'email -value-> by name: "ada@example.com"',
    ]);
  });

  it('lights the path only up to the step', () => {
    const conflict = run('conflict');
    const save = conflict.events.findIndex(
      (event) => event.event === 'out' && event.value.type === 'UserAlreadyExists',
    );

    expect(path(signUp, upTo(conflict, save)).at(-1)).toBe(
      'SaveAccount -error-> Note a conflict: UserAlreadyExists(email: "ada@example.com")',
    );
    // outside, the use case is still running: the endpoint lit up to the chip running it
    expect(path(create, upTo(conflict, save)).at(-1)).toBe(
      'Read NewUser -value-> Sign up: NewUser(name: "ada2", email: "ada@example.com", password: ***, …)',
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
  const ran = (...ends: TraceEvent[]): string =>
    tag({ count: ends.length, ends, asked: [], last: ends[ends.length - 1] });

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

describe('a step that asks', () => {
  const top = pipelineBoard(users);
  // the endpoint runs the use case inside an answering: the request answers its question
  const deleting = inside(
    inside(
      inside(inside(top, 'Choose the endpoint'), 'Delete matching users endpoint'),
      'Delete what the request confirms',
    ),
    'Delete matching users',
  );
  const deleteMatches = (): Chip => deleting.chips.find((chip) => chip.title === 'DeleteMatches') as Chip;

  it('is marked by the effects it yields', () => {
    expect(deleteMatches().facts.yields).toEqual(['ConfirmDeletion', 'Progress']);
    expect(deleting.chips.find((chip) => chip.title === 'FindMatches')?.facts.yields).toBeUndefined();
  });

  it('keeps its question and its answer, and its last progress, without them counting as its end', () => {
    const confirmed = runOn(deleting, run('delete-confirmed')).get(deleteMatches().id);

    expect(confirmed && tag(confirmed)).toBe('✓');
    expect(confirmed?.asked.map((event) => [shown(event.value), event.answer && shown(event.answer)])).toEqual([
      ['ConfirmDeletion(names: list(2))', 'true'],
    ]);
    expect(confirmed?.progress && progressOf(confirmed.progress)).toBe('Deleting users 2/2');
  });

  it('gives its own error when nobody answers, and the run goes along the error rail from it', () => {
    const asked = run('delete-asked');
    const notConfirmed = runOn(deleting, asked).get(deleteMatches().id);

    expect(notConfirmed && tag(notConfirmed)).toBe('✖ DeletionNotConfirmed');
    expect(notConfirmed?.asked.map((event) => event.answer && shown(event.answer))).toEqual(['null']);
    expect(path(deleting, asked)).toContain('DeleteMatches -error-> Output: DeletionNotConfirmed(names: list(2))');
  });

  it('is still running while it asks, when stepping', () => {
    const trace = run('delete-confirmed');
    const at = trace.events.findIndex((event) => event.event === 'asked');

    const running = runOn(deleting, upTo(trace, at)).get(deleteMatches().id);

    expect(running && tag(running)).toBe('running');
  });
});

describe('the version a run ran on', () => {
  it('replays a run only on the version of the pipeline it ran on', () => {
    expect(sameVersion({ version: 'v2' }, { version: 'v2' })).toBe(true);
    expect(sameVersion({ version: 'v1' }, { version: 'v2' })).toBe(false);
    // written before versions: taken as the same
    expect(sameVersion({}, { version: 'v2' })).toBe(true);
  });
});
