import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type Board, boardInside, BROKEN, type Chip, type Pipeline, pipelineBoard, type Rail } from '../src/index.ts';

// written by the PHP side from its example application: `pipeline export --pipelines examples/pipelines.php`
const exported = JSON.parse(readFileSync(new URL('./pipelines.json', import.meta.url), 'utf8')) as Record<
  string,
  Pipeline
>;
const users = exported['Users'] as Pipeline;

function chip(board: Board, title: string): Chip {
  const found = board.chips.find((c) => c.title === title);
  if (found === undefined) {
    throw new Error(`no chip ${title} on ${board.title}`);
  }

  return found;
}

function inside(board: Board, title: string): Board {
  const opens = chip(board, title).inside;
  if (opens === undefined) {
    throw new Error(`${title} does not open`);
  }

  return boardInside(opens);
}

/** What a rail carries between the chips, in order: `Route | NotAccepted, ⚡ BrokenPipe | validate all`. */
function rail(board: Board, which: Rail): string[] {
  const title = (id: string): string => board.chips.find((c) => c.id === id)?.title ?? id;

  return board.wires
    .filter((wire) => wire.rail === which)
    .map((wire) => `${title(wire.from.chip)} | ${wire.carries.join(', ')} | ${title(wire.to.chip)}`);
}

const choose = inside(pipelineBoard(users), 'choose');
const create = inside(choose, 'Create a user');

describe('a pipeline on two rails', () => {
  it('carries the value along its steps, and what handlers recover', () => {
    expect(rail(create, 'value')).toEqual([
      'Input | Request | Route',
      'Route | Request | validate all',
      'validate all | User | SaveUser',
      'SaveUser | User | Created',
      'Created | Response | Answer a conflict',
      'Answer a conflict | Response | ReportInvalid',
      'ReportInvalid | Response | Output',
    ]);
  });

  it('carries the errors so far: each added by a step, taken by its handler', () => {
    // Route and validate all are marked NoThrow: no BrokenPipe after them; SaveUser is not
    expect(rail(create, 'error')).toEqual([
      'Input |  | Route',
      'Route | NotAccepted | validate all',
      'validate all | NotAccepted, Invalid | SaveUser',
      `SaveUser | NotAccepted, Invalid, UserAlreadyExists, ${BROKEN} | Created`,
      `Created | NotAccepted, Invalid, UserAlreadyExists, ${BROKEN} | Answer a conflict`,
      `Answer a conflict | NotAccepted, Invalid, ${BROKEN} | ReportInvalid`,
      `ReportInvalid | NotAccepted, ${BROKEN} | Output`,
    ]);
  });

  it('ends with no error left when every one is handled, exceptions too', () => {
    const board = pipelineBoard(users);

    expect(rail(board, 'error').at(-1)).toBe('BrokenPipe → Response |  | Output');
    expect(chip(board, 'Output').labels.find((label) => label.rail === 'error')?.lines).toEqual(['never ✓']);
    expect(chip(board, 'BrokenPipe → Response').labels[0]?.lines).toEqual([`takes ${BROKEN}`]);
  });

  it('draws every chip as a two-track function: a value and an error rail in and out', () => {
    for (const c of create.chips.filter((c) => c.kind !== 'input' && c.kind !== 'output')) {
      expect(c.pins.map((pin) => `${pin.side} ${pin.rail}`).sort(), c.title).toEqual([
        'in error',
        'in value',
        'out error',
        'out value',
      ]);
    }
  });

  it('switches a step to the error rail, and a handler back to the value rail', () => {
    const save = chip(create, 'SaveUser');
    const handler = chip(create, 'Answer a conflict');
    const switches = (c: Chip): string[] =>
      c.lines.filter((line) => line.from === c.hub && line.from.y !== line.to.y).map((line) => line.rail);

    expect(save.hub?.y).toBe(save.pins.find((pin) => pin.rail === 'value')?.at.y);
    // its UserAlreadyExists from the hub, and (not marked NoThrow) a dotted BrokenPipe switch beside it
    expect(switches(save)).toEqual(['error']);
    const broken = save.lines.filter((line) => line.broken);
    expect(broken).toHaveLength(1);
    expect(broken[0]?.from.x).toBeGreaterThan(save.hub?.x ?? 0);
    // marked NoThrow: no BrokenPipe switch; and nothing to switch at all: no hub
    expect(chip(create, 'Route').lines.some((line) => line.broken)).toBe(false);
    expect(chip(create, 'Created').hub).toBeUndefined();
    expect(save.labels[0]?.lines).toEqual(['+ UserAlreadyExists']);
    expect(handler.hub?.y).toBe(handler.pins.find((pin) => pin.rail === 'error')?.at.y);
    expect(switches(handler)).toEqual(['value']);
    // every stage in it is marked NoThrow: no BrokenPipe of its own
    expect(handler.labels[0]?.lines).toEqual(['takes UserAlreadyExists']);
  });

  it('keeps the rails straight: every wire level, chips left to right without overlaps', () => {
    for (const board of [create, pipelineBoard(users), choose]) {
      expect(board.wires.every((wire) => wire.from.at.y === wire.to.at.y && wire.from.at.x < wire.to.at.x)).toBe(true);
      board.chips.slice(1).forEach((c, index) => {
        const previous = board.chips[index] as Chip;
        expect(previous.x + previous.width, `${previous.title} and ${c.title}`).toBeLessThan(c.x);
      });
    }
  });

  it('says where each error goes', () => {
    expect(chip(create, 'SaveUser').facts.errors).toEqual([
      { name: 'UserAlreadyExists', to: 'Answer a conflict' },
      { name: BROKEN, to: 'leaves the pipeline' },
    ]);
    expect(chip(create, 'Answer a conflict').facts.errors).toEqual([]);
    // an exception goes to the first handler after the stage taking BrokenPipe
    expect(chip(pipelineBoard(users), 'choose').facts.errors.at(-1)).toEqual({
      name: BROKEN,
      to: 'BrokenPipe → Response',
    });
    // a handler marked NoThrow gives no BrokenPipe
    expect(chip(create, 'ReportInvalid').facts.errors).toEqual([]);
    // a step marked NoThrow gives no BrokenPipe
    expect(chip(create, 'Route').facts.errors).toEqual([{ name: 'NotAccepted', to: 'leaves the pipeline' }]);
  });

  it('draws a handler that may throw like a step: its BrokenPipe goes on, never only when none is left', () => {
    const output = (board: Board): string[] =>
      chip(board, 'Output').labels.find((label) => label.rail === 'error')?.lines ?? [];

    // every handler of the example is marked NoThrow
    expect(output(pipelineBoard(users))).toEqual(['never ✓']);

    // the same route, its handlers not marked: each gives a BrokenPipe; the last one's is left
    const unmarked = pipelineBoard(exported['Unmarked handlers'] as Pipeline);
    expect(chip(unmarked, 'UserNotFound → Response').labels[0]?.lines).toEqual(['takes UserNotFound', `+ ${BROKEN}`]);
    expect(chip(unmarked, 'BrokenPipe → Response').labels[0]?.lines).toEqual([`takes ${BROKEN}`, `+ ${BROKEN}`]);
    expect(output(unmarked)).toEqual([BROKEN]);
    expect(chip(unmarked, 'BrokenPipe → Response').facts.errors).toEqual([{ name: BROKEN, to: 'leaves the pipeline' }]);
  });
});

describe('stepping inside', () => {
  it('shows a choose on three rails: the input on the value rail, what is not accepted going on below', () => {
    expect(choose.rails).toEqual(['value', 'input', 'error']);
    expect(rail(choose, 'value')).toEqual([
      'Input | Request | Create a user',
      'Create a user | Response | Import users',
      'Import users | Response | List users',
      'List users | Response | Get a user',
      'Get a user | Response | Show a profile',
      'Show a profile | Response | Output',
    ]);
    expect(rail(choose, 'input')).toEqual([
      'Input |  | Create a user',
      'Create a user | Request | Import users',
      'Import users | Request | List users',
      'List users | Request | Get a user',
      'Get a user | Request | Show a profile',
      'Show a profile |  | Output',
    ]);
    expect(rail(choose, 'error').at(-1)).toBe(`Show a profile | NoneAccepted, ${BROKEN} | Output`);
    expect(chip(choose, 'Create a user').hub?.y).toBe(chip(choose, 'Create a user').pins[0]?.at.y);
    expect(chip(choose, 'List users').hub?.y).toBe(chip(choose, 'List users').pins[1]?.at.y);
    expect(chip(choose, 'Show a profile').labels[0]?.lines).toEqual(['+ NoneAccepted']);
  });

  it('shows the parts of a validation in a column, each going straight into the combining chip', () => {
    const validate = inside(create, 'validate all');
    const combine = chip(validate, 'into User');
    const fields = ['name', 'email', 'password', 'confirm', 'terms'];
    const title = (id: string): string => validate.chips.find((c) => c.id === id)?.title ?? id;

    expect(validate.wires.map((w) => `${title(w.from.chip)} -${w.rail}-> ${title(w.to.chip)}`)).toEqual([
      ...fields.flatMap((field) => [
        `Input -value-> ${field}`,
        `${field} -value-> into User`,
        `${field} -error-> into User`,
      ]),
      'into User -value-> Output',
      'into User -error-> Output',
    ]);
    expect(combine.facts.takes).toEqual([
      'name: string',
      'email: string',
      'password: string',
      'confirm: string',
      'terms: bool',
    ]);
    // every wire after the split is level: nothing crosses, however many parts
    expect(validate.wires.filter((w) => w.from.chip !== 'input').every((w) => w.from.at.y === w.to.at.y)).toBe(true);
    // the parts in a column, without overlaps
    const parts = validate.chips.filter((c) => c.kind === 'part');
    parts.slice(1).forEach((part, index) => {
      const above = parts[index] as Chip;
      expect(above.y + above.height).toBeLessThan(part.y);
    });
    // the errors gathered: collected into one Invalid
    expect(combine.labels.find((label) => label.rail === 'error')?.lines).toEqual(['collected → Invalid']);
    // the parts and the combining function are marked NoThrow: only the collected Invalid leaves
    expect(validate.wires.at(-1)?.carries).toEqual(['Invalid']);
  });

  it('shows a nested pipeline, the item pipeline of an each, and a tee on the value rail', () => {
    const list = inside(choose, 'List users');
    const nested = inside(list, 'Describe every user');
    const each = inside(nested, 'each Describe a user');

    expect(rail(list, 'value')).toContain('Audit | list<string> | Listed');
    expect(rail(nested, 'value')).toEqual([
      'Input | Request | ListUsers',
      'ListUsers | array | each Describe a user',
      'each Describe a user | list<string> | Output',
    ]);
    expect(each.title).toBe('Describe a user');
    expect(each.note).toMatch(/every item/);
  });

  it('opens an error handler that is a pipeline: the error it takes is its value', () => {
    const handler = inside(create, 'Answer a conflict');

    expect(chip(create, 'Answer a conflict').subtitle).toBe('error handler: pipeline, 3 stages');
    expect(rail(handler, 'value')).toEqual([
      'Input | UserAlreadyExists | LogConflict',
      'LogConflict | UserAlreadyExists | Conflict',
      'Conflict | Response | AnswerWithoutLog',
      'AnswerWithoutLog | Response | Output',
    ]);
    // the log's failure is a domain error, answered all the same
    expect(rail(handler, 'error')).toEqual([
      'Input |  | LogConflict',
      'LogConflict | LogUnavailable | Conflict',
      'Conflict | LogUnavailable | AnswerWithoutLog',
      'AnswerWithoutLog |  | Output',
    ]);
    expect(handler.note).toMatch(/UserAlreadyExists it takes comes in as its value/);
  });

  it('opens every board of the example', () => {
    const titles: string[] = [];
    const visit = (board: Board): void => {
      titles.push(board.title);
      board.chips.forEach((c) => c.inside && visit(boardInside(c.inside)));
    };
    visit(pipelineBoard(users));

    expect(titles).toEqual([
      'Users',
      'choose',
      'Create a user',
      'validate all',
      'name',
      'email',
      'password',
      'confirm',
      'terms',
      'Answer a conflict',
      'Import users',
      'Check a row',
      'Save a user',
      'Answer a conflict',
      'List users',
      'Describe every user',
      'Describe a user',
      'Get a user',
      'Show a profile',
      'all',
      'the user',
      'every user',
    ]);
  });

  it('shows an all: its parts side by side, the first error stopping it, combined', () => {
    const all = inside(inside(choose, 'Show a profile'), 'all');

    expect(all.note).toMatch(/stopping at the first error/);
    expect(chip(all, 'Profile').facts.takes).toEqual(['the user: User', 'every user: array']);
    expect(all.wires.at(-1)?.carries).toEqual(['UserNotFound', BROKEN]);
  });

  it('shows a validate each: the item pipeline, its errors collected', () => {
    const rows = inside(inside(choose, 'Import users'), 'validate each Check a row');

    expect(rows.title).toBe('Check a row');
    expect(rows.note).toMatch(/collected into one Invalid/);
    expect(rail(rows, 'value')).toEqual(['Input | Row | CheckRow', 'CheckRow | User | Output']);
  });
});
