import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type Board,
  boardInside,
  BROKEN,
  type Chip,
  type Pipeline,
  pipelineBoard,
  type Rail,
  shortened,
} from '../src/index.ts';

// written from the demo application with the library: `php packages/core/test/write-fixtures.php ../demo`
const exported = JSON.parse(readFileSync(new URL('./pipelines.json', import.meta.url), 'utf8')) as Record<
  string,
  Pipeline
>;
const users = exported['Users API'] as Pipeline;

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

/** What a rail carries between the chips, in order: `POST /users | NotAccepted, ⚡ BrokenPipe | ReadSignUp`. */
function rail(board: Board, which: Rail): string[] {
  const title = (id: string): string => board.chips.find((c) => c.id === id)?.title ?? id;

  return board.wires
    .filter((wire) => wire.rail === which)
    .map((wire) => `${title(wire.from.chip)} | ${wire.carries.join(', ')} | ${title(wire.to.chip)}`);
}

const choose = inside(pipelineBoard(users), 'Choose the endpoint');
// the endpoint (HTTP), and the use case it runs, a pipeline of its own
const create = inside(choose, 'Sign up endpoint');
const signUp = inside(create, 'Sign up');

describe('a pipeline on two rails', () => {
  it('carries the value along its steps, and what handlers recover', () => {
    expect(rail(create, 'value')).toEqual([
      'Input | ServerRequestInterface | POST /users',
      'POST /users | Matched<array{}> | Read NewUser',
      'Read NewUser | NewUser | Sign up',
      'Sign up | User | RespondCreated',
      'RespondCreated | ResponseInterface | ReportInvalid',
      'ReportInvalid | ResponseInterface | AnswerConflict',
      'AnswerConflict | ResponseInterface | Unprocessable input',
      'Unprocessable input | ResponseInterface | Bad request',
      'Bad request | ResponseInterface | Output',
    ]);
    expect(rail(signUp, 'value')).toEqual([
      'Input | NewUser | validate all',
      'validate all | array{name: string, email: string, password: string, confirmPassword: string, terms: bool} | NewAccount',
      'NewAccount | Account | SaveAccount',
      'SaveAccount | User | Note a conflict',
      'Note a conflict | User | Output',
    ]);
  });

  it('carries the errors so far: each added by a step, taken by its handler', () => {
    // the route reads the request (PSR-7 methods may throw): a BrokenPipe from it on; the endpoint
    // answers every error its steps give, so only NotAccepted (not this route) and BrokenPipe leave it
    expect(rail(create, 'error')).toEqual([
      'Input |  | POST /users',
      `POST /users | NotAccepted, ${BROKEN} | Read NewUser`,
      `Read NewUser | NotAccepted, InvalidInput, UnreadableBody, ${BROKEN} | Sign up`,
      `Sign up | NotAccepted, InvalidInput, UnreadableBody, Invalid, UserAlreadyExists, ${BROKEN} | RespondCreated`,
      `RespondCreated | NotAccepted, InvalidInput, UnreadableBody, Invalid, UserAlreadyExists, ${BROKEN} | ReportInvalid`,
      `ReportInvalid | NotAccepted, InvalidInput, UnreadableBody, UserAlreadyExists, ${BROKEN} | AnswerConflict`,
      `AnswerConflict | NotAccepted, InvalidInput, UnreadableBody, ${BROKEN} | Unprocessable input`,
      `Unprocessable input | NotAccepted, UnreadableBody, ${BROKEN} | Bad request`,
      `Bad request | NotAccepted, ${BROKEN} | Output`,
    ]);
    // the use case: its errors are the domain's, none of HTTP
    expect(rail(signUp, 'error').at(-1)).toBe(`Note a conflict | Invalid, UserAlreadyExists, ${BROKEN} | Output`);
  });

  it('ends with no error left when every one is handled, exceptions too', () => {
    const board = pipelineBoard(users);

    expect(rail(board, 'error').at(-1)).toBe('Something broke |  | Output');
    expect(chip(board, 'Output').labels.find((label) => label.rail === 'error')?.lines).toEqual(['never ✓']);
    expect(chip(board, 'Something broke').labels[0]?.lines).toEqual([`takes ${BROKEN}`]);
  });

  it('draws every chip as a two-track function: a value and an error rail in and out', () => {
    for (const c of [...create.chips, ...signUp.chips].filter((c) => c.kind !== 'input' && c.kind !== 'output')) {
      expect(c.pins.map((pin) => `${pin.side} ${pin.rail}`).sort(), c.title).toEqual([
        'in error',
        'in value',
        'out error',
        'out value',
      ]);
    }
  });

  it('switches a step to the error rail, and a handler back to the value rail', () => {
    const save = chip(signUp, 'SaveAccount');
    const handler = chip(create, 'ReportInvalid');
    const note = chip(signUp, 'Note a conflict');
    const switches = (c: Chip): string[] =>
      c.lines.filter((line) => line.from === c.hub && line.from.y !== line.to.y).map((line) => line.rail);

    expect(save.hub?.y).toBe(save.pins.find((pin) => pin.rail === 'value')?.at.y);
    expect(switches(save)).toEqual(['error']);
    // nothing to switch: no hub
    expect(chip(create, 'RespondCreated').hub).toBeUndefined();
    expect(save.labels[0]?.lines).toEqual(['+ UserAlreadyExists']);
    expect(handler.hub?.y).toBe(handler.pins.find((pin) => pin.rail === 'error')?.at.y);
    expect(switches(handler)).toEqual(['value']);
    // it makes a response (a factory may throw): a BrokenPipe of its own
    expect(handler.labels[0]?.lines).toEqual(['takes Invalid', `+ ${BROKEN}`]);
    // a handler giving back the error it took stays on the error rail, and says it passes it on
    expect(switches(note)).toEqual([]);
    expect(note.labels[0]?.lines).toEqual(['takes UserAlreadyExists, passes it on']);
  });

  it('shortens a long type on a rail: an array shape by its keys, the whole on hover', () => {
    const shape = 'array{name: string, email: string, password: string, confirmPassword: string, terms: bool}';
    expect(shortened(shape)).toBe('array{name, email, password, …}');
    expect(shortened(shape, 60)).toBe('array{name, email, password, confirmPassword, terms}');
    expect(shortened('Negotiated<Matched<array{}>>')).toBe('Negotiated<Matched<array{}>>');
    expect(shortened(`Some\\${'Long'.repeat(20)}`)).toHaveLength(44);
    // the rail after validating the sign-up: short, the whole on hover
    const label = signUp.wires.find((w) => w.rail === 'value' && w.carries[0] === shape)?.label;
    expect(label?.lines).toEqual(['array{name, email, password, …}']);
    expect(label?.full).toBe(shape);
  });

  it('keeps the rails straight: every wire level, chips left to right without overlaps', () => {
    for (const board of [create, signUp, pipelineBoard(users)]) {
      expect(board.wires.every((wire) => wire.from.at.y === wire.to.at.y && wire.from.at.x < wire.to.at.x)).toBe(true);
      board.chips.slice(1).forEach((c, index) => {
        const previous = board.chips[index] as Chip;
        expect(previous.x + previous.width, `${previous.title} and ${c.title}`).toBeLessThan(c.x);
      });
    }
  });

  it('says where each error goes', () => {
    expect(chip(signUp, 'SaveAccount').facts.errors).toEqual([
      { name: 'UserAlreadyExists', to: 'Note a conflict', toChip: true },
      { name: BROKEN, to: 'leaves the pipeline', toChip: false },
    ]);
    expect(chip(signUp, 'Note a conflict').facts.errors).toEqual([
      { name: 'UserAlreadyExists', to: 'leaves the pipeline', toChip: false },
    ]);
    // the use case, as a step of the endpoint: what it gives, each to its handler or out
    expect(chip(create, 'Sign up').facts.errors).toEqual([
      { name: 'Invalid', to: 'ReportInvalid', toChip: true },
      { name: 'UserAlreadyExists', to: 'AnswerConflict', toChip: true },
      { name: BROKEN, to: 'leaves the pipeline', toChip: false },
    ]);
    // an exception goes to the first handler after the stage taking BrokenPipe
    expect(chip(pipelineBoard(users), 'Choose the endpoint').facts.errors.at(-1)).toEqual({
      name: BROKEN,
      to: 'Something broke',
      toChip: true,
    });
    // a step marked NoThrow gives no BrokenPipe
    expect(chip(signUp, 'NewAccount').facts.errors).toEqual([]);
    expect(chip(create, 'POST /users').facts.errors).toEqual([
      { name: 'NotAccepted', to: 'leaves: not this one (a choose tries the next)', toChip: false },
      { name: BROKEN, to: 'leaves the pipeline', toChip: false },
    ]);
  });

  it('draws a handler that may throw like a step: its BrokenPipe goes on, never only when none is left', () => {
    const output = (board: Board): string[] =>
      chip(board, 'Output').labels.find((label) => label.rail === 'error')?.lines ?? [];

    // the handlers making a response may throw; the last one, taking BrokenPipe, throws nothing
    expect(chip(pipelineBoard(users), 'No such route').labels[0]?.lines).toEqual(['takes NoneAccepted', `+ ${BROKEN}`]);
    expect(output(pipelineBoard(users))).toEqual(['never ✓']);

    // the same app, its last handler not marked: its own BrokenPipe is left
    const unmarked = pipelineBoard({
      ...users,
      stages: users.stages.map((stage) => (stage.kind === 'handler' ? { ...stage, breaks: true } : stage)),
    });
    expect(chip(unmarked, 'Something broke').labels[0]?.lines).toEqual([`takes ${BROKEN}`, `+ ${BROKEN}`]);
    expect(output(unmarked)).toEqual([BROKEN]);
    expect(chip(unmarked, 'Something broke').facts.errors).toEqual([
      { name: BROKEN, to: 'leaves the pipeline', toChip: false },
    ]);
  });
});

describe('stepping inside', () => {
  it('shows a choose as a column: the choices one under the other, in the order they are tried', () => {
    expect(choose.rails).toEqual(['value', 'error']);
    const choices = choose.chips.filter((c) => c.kind === 'choice');
    expect(choices.map((c) => c.title)).toEqual([
      'Sign up endpoint',
      'Import users endpoint',
      'List users endpoint',
      'Get a user endpoint',
      'Compare two users endpoint',
      'Delete a user endpoint',
      'Delete matching users endpoint',
      'Sign in endpoint',
      'Sign out endpoint',
    ]);
    // one column, top to bottom, without overlaps
    choices.slice(1).forEach((c, index) => {
      const above = choices[index] as Chip;
      expect(c.x).toBe(above.x);
      expect(above.y + above.height).toBeLessThan(c.y);
    });
    // the input goes to each, unlabeled: each says which choice it is
    const fromInput = choose.wires.filter((w) => w.from.chip === 'input');
    expect(fromInput.map((w) => w.to.chip)).toEqual(choices.map((c) => c.id));
    expect(fromInput.every((w) => w.label === undefined)).toBe(true);
    // into the gathering chip and out of it: straight
    expect(
      choose.wires
        .filter((w) => w.from.chip !== 'input')
        .every((w) => w.from.at.y === w.to.at.y && w.from.at.x < w.to.at.x),
    ).toBe(true);
    expect(chip(choose, 'first accepted').facts.gives).toEqual(['ResponseInterface']);
    // the endpoints answer their own errors: only NoneAccepted, from the last, and BrokenPipe leave the choose
    expect(rail(choose, 'error').at(-1)).toBe(`first accepted | NoneAccepted, ${BROKEN} | Output`);
    expect(chip(choose, 'Compare two users endpoint').labels).toEqual([]);
    expect(chip(choose, 'Sign out endpoint').labels[0]?.lines).toContain('+ NoneAccepted');
  });

  it('takes the errors a choice gives out of the choose, with NoneAccepted from the last', () => {
    // written by the PHP side: a choose whose first choice may give a domain error of its own
    const choice = (name: string, errors: string[]): Pipeline => ({
      name,
      inputType: 'string',
      value: ['string'],
      errors: ['NotAccepted', ...errors],
      throws: null,
      broken: false,
      stages: [
        {
          id: `${name}.0`,
          kind: 'step',
          title: `Find ${name}`,
          detail: `closure at Find.php:${name}`,
          inputType: 'string',
          value: ['string'],
          errors: ['NotAccepted', ...errors],
          routes: Object.fromEntries(['NotAccepted', ...errors].map((error) => [error, 'out'])),
          breaks: false,
        },
      ],
    });
    const board = pipelineBoard({
      name: 'Find',
      inputType: 'string',
      value: ['string'],
      errors: ['Missing', 'NoneAccepted'],
      throws: null,
      broken: false,
      stages: [
        {
          id: 's0',
          kind: 'choose',
          title: 'choose',
          detail: 'choose',
          inputType: 'string',
          value: ['string'],
          errors: ['Missing', 'NoneAccepted'],
          routes: { Missing: 'out', NoneAccepted: 'out' },
          breaks: false,
          choices: [choice('user', ['Missing']), choice('team', [])],
        },
      ],
    });
    const column = inside(board, 'choose');

    expect(chip(column, 'user').labels[0]?.lines).toEqual(['+ Missing']);
    expect(chip(column, 'team').labels[0]?.lines).toEqual(['+ NoneAccepted']);
    expect(rail(column, 'error').at(-1)).toBe('first accepted | Missing, NoneAccepted | Output');
  });

  it('shows the parts of a validation in a column, each by its name, going straight into the chip gathering them', () => {
    const validate = inside(signUp, 'validate all');
    const gather = chip(validate, 'by name');
    const fields = ['name', 'email', 'password', 'confirmPassword', 'terms'];
    const title = (id: string): string => validate.chips.find((c) => c.id === id)?.title ?? id;

    expect(validate.wires.map((w) => `${title(w.from.chip)} -${w.rail}-> ${title(w.to.chip)}`)).toEqual([
      ...fields.flatMap((field) => [
        `Input -value-> ${field}`,
        `${field} -value-> by name`,
        `${field} -error-> by name`,
      ]),
      'by name -value-> Output',
      'by name -error-> Output',
    ]);
    expect(gather.facts.takesFrom).toEqual([
      { from: 'name', type: 'string' },
      { from: 'email', type: 'string' },
      { from: 'password', type: 'string' },
      { from: 'confirmPassword', type: 'string' },
      { from: 'terms', type: 'bool' },
    ]);
    // the input split squared: every wire from the input bends at one trunk, between the input and the parts
    const split = validate.wires.filter((w) => w.from.chip === 'input');
    const trunk = split[0]?.bend;
    expect(trunk).toBeDefined();
    expect(split.every((w) => w.bend === trunk && w.from.at.x < (trunk ?? 0) && (trunk ?? 0) < w.to.at.x)).toBe(true);
    expect(validate.wires.filter((w) => w.from.chip !== 'input').every((w) => w.bend === undefined)).toBe(true);
    // every wire after the split is level: nothing crosses, however many parts
    expect(validate.wires.filter((w) => w.from.chip !== 'input').every((w) => w.from.at.y === w.to.at.y)).toBe(true);
    // the parts in a column, without overlaps
    const parts = validate.chips.filter((c) => c.kind === 'part');
    parts.slice(1).forEach((part, index) => {
      const above = parts[index] as Chip;
      expect(above.y + above.height).toBeLessThan(part.y);
    });
    // the errors gathered: collected into one Invalid
    expect(gather.labels.find((label) => label.rail === 'error')?.lines).toEqual(['collected → Invalid']);
    // the parts are marked NoThrow, and gathering runs no code of its own: only the collected Invalid leaves
    expect(validate.wires.at(-1)?.carries).toEqual(['Invalid']);
  });

  it('shows the item pipeline of an each, and a tee on the value rail', () => {
    const list = inside(choose, 'List users endpoint');
    const users = inside(inside(list, 'all'), 'users');
    const each = inside(inside(inside(choose, 'Import users endpoint'), 'Import users'), 'each Save a user');

    expect(rail(list, 'value')).toEqual([
      'Input | ServerRequestInterface | GET /users',
      'GET /users | Matched<array{}> | Negotiate application/json, text/csv',
      // a generic step's template type, bound by the export to what the step before gives
      'Negotiate application/json, text/csv | Negotiated<Matched<array{}>> | all',
      'all | array{type: string, users: Listing} | RespondWithUsers',
      'RespondWithUsers | ResponseInterface | Not acceptable',
      'Not acceptable | ResponseInterface | Unprocessable input',
      'Unprocessable input | ResponseInterface | Output',
    ]);
    expect(rail(users, 'value')).toEqual([
      'Input | Negotiated | ToPageOfUsers',
      'ToPageOfUsers | PageOfUsers | List users',
      'List users | Listing | Output',
    ]);
    expect(rail(inside(users, 'List users'), 'value')).toEqual([
      'Input | PageOfUsers | FindPage',
      'FindPage | Listing | Audit',
      'Audit | Listing | Output',
    ]);
    expect(each.title).toBe('Save a user');
    expect(each.note).toMatch(/every item/);
  });

  it('opens an answering: the pipeline whose questions it answers, and what makes the answers', () => {
    const endpoint = inside(choose, 'Delete matching users endpoint');
    const answering = chip(endpoint, 'Delete what the request confirms');
    const confirms = inside(endpoint, 'Delete what the request confirms');

    expect([answering.kind, answering.detail, answering.facts.answers]).toEqual([
      'answering',
      'Pipeline::answering()',
      'ConfirmFromRequest',
    ]);
    expect(answering.subtitle).toBe('pipeline: 2 stages; answers its questions');
    expect(rail(confirms, 'value')).toEqual([
      'Input | DeleteMatchingRequest | ToDeleteMatching',
      'ToDeleteMatching | DeleteMatching | Delete matching users',
      'Delete matching users | DeletedUsers | Output',
    ]);
    expect(confirms.note).toMatch(/answered first by ConfirmFromRequest/);
    // the use case inside asks; the answering chip says who answers
    expect(chip(inside(confirms, 'Delete matching users'), 'DeleteMatches').facts.yields).toContain('ConfirmDeletion');
  });

  it('opens an error handler that is a pipeline: the error it takes is its value', () => {
    const handler = inside(signUp, 'Note a conflict');

    expect(chip(signUp, 'Note a conflict').subtitle).toBe('error handler: pipeline, 2 stages');
    expect(rail(handler, 'value')).toEqual([
      'Input | UserAlreadyExists | LogConflict',
      'LogConflict | UserAlreadyExists | ConflictWithoutLog',
      'ConflictWithoutLog | UserAlreadyExists | Output',
    ]);
    // the log's failure is a domain error; the conflict goes on all the same
    expect(rail(handler, 'error')).toEqual([
      'Input |  | LogConflict',
      'LogConflict | LogUnavailable | ConflictWithoutLog',
      'ConflictWithoutLog | UserAlreadyExists | Output',
    ]);
    expect(handler.note).toMatch(/UserAlreadyExists it takes comes in as its value/);
    expect(handler.note).toMatch(/a domain error \(the one it took, kept\) on the error rail/);
  });

  it('opens a tee given a pipeline', () => {
    // written by the PHP side: a pipeline given to tee(), its value passed on, its error going on
    const step = (id: string, title: string, inputType: string, errors: string[]): Pipeline['stages'][number] => ({
      id,
      kind: 'step',
      title,
      detail: `closure at Order.php:${id}`,
      inputType,
      value: ['string'],
      errors,
      routes: Object.fromEntries(errors.map((error) => [error, 'out'])),
      breaks: false,
    });
    const notify: Pipeline = {
      name: 'Notify',
      inputType: 'Order',
      value: ['string'],
      errors: ['MailDown'],
      throws: null,
      broken: false,
      stages: [step('s1', 'Write a mail', 'Order', []), step('s2', 'Send it', 'string', ['MailDown'])],
    };
    const order: Pipeline = {
      name: 'Place an order',
      inputType: 'Order',
      value: ['string'],
      errors: ['MailDown'],
      throws: null,
      broken: false,
      stages: [
        {
          id: 's0',
          kind: 'tee',
          title: 'Notify',
          detail: 'Notify',
          inputType: 'Order',
          value: ['Order'],
          errors: ['MailDown'],
          routes: { MailDown: 'out' },
          breaks: false,
          pipeline: notify,
        },
        step('s3', 'Confirm', 'Order', []),
      ],
    };
    const board = pipelineBoard(order);
    const tee = inside(board, 'Notify');

    expect(chip(board, 'Notify').subtitle).toBe('tee: pipeline, 2 stages; passes its value on');
    expect(tee.chips.map((c) => c.title)).toEqual(['Input', 'Write a mail', 'Send it', 'Output']);
    expect(tee.note).toMatch(/goes on unchanged outside/);
    // outside, the tee passes the Order on to Confirm, and its MailDown leaves on the error rail
    expect(rail(board, 'value')).toContain('Notify | Order | Confirm');
    expect(rail(board, 'error')).toContain('Confirm | MailDown | Output');
  });

  it('opens every board of the demo', () => {
    const titles: string[] = [];
    const visit = (board: Board): void => {
      titles.push(board.title);
      board.chips.forEach((c) => c.inside && visit(boardInside(c.inside)));
    };
    visit(pipelineBoard(users));

    // an endpoint opens to the use case it runs, under the same name
    expect(titles).toEqual([
      'Users API',
      'Choose the endpoint',
      'Sign up endpoint',
      'Sign up',
      'validate all',
      'name',
      'email',
      'password',
      'confirmPassword',
      'terms',
      'Note a conflict',
      'Import users endpoint',
      'Import users',
      'Check a row',
      'Save a user',
      'Note a conflict',
      'List users endpoint',
      'all',
      'type',
      'users',
      'List users',
      'Get a user endpoint',
      'Get a user',
      'Compare two users endpoint',
      'Compare two users',
      'all',
      'first',
      'second',
      'Delete a user endpoint',
      'Delete a user',
      'Delete matching users endpoint',
      'Delete what the request confirms',
      'Delete matching users',
      'Sign in endpoint',
      'Sign in',
      'Sign out endpoint',
    ]);
  });

  it('shows an all: its parts side by side, the first error stopping it, their values by name', () => {
    const all = inside(inside(inside(choose, 'Compare two users endpoint'), 'Compare two users'), 'all');

    expect(all.note).toMatch(/stopping at the first error; it gives their values by name/);
    expect(chip(all, 'by name').facts.takesFrom).toEqual([
      { from: 'first', type: 'User' },
      { from: 'second', type: 'User' },
    ]);
    expect(chip(all, 'by name').facts.gives).toEqual(['array{first: User, second: User}']);
    expect(all.wires.at(-1)?.carries).toEqual(['UserNotFound', BROKEN]);
  });

  it('shows a validate each: the item pipeline, its errors collected', () => {
    const rows = inside(inside(inside(choose, 'Import users endpoint'), 'Import users'), 'validate each Check a row');

    expect(rows.title).toBe('Check a row');
    expect(rows.note).toMatch(/collected into one Invalid/);
    expect(rail(rows, 'value')).toEqual(['Input | Row | CheckRow', 'CheckRow | User | Output']);
  });
});

describe('where things are written', () => {
  it('gives a step its class by its full name, and its file and line in the project', () => {
    const account = chip(signUp, 'NewAccount');

    expect(account.detail).toBe('Turnout\\Demo\\Application\\SignUp\\Component\\NewAccount');
    expect(account.where?.file).toBe('src/Application/SignUp/Component/NewAccount.php');
    expect(account.where?.line).toBeGreaterThan(0);
  });

  it('gives a pipeline a class made the class, on its chip and on its board', () => {
    const choice = chip(choose, 'Sign up endpoint');

    expect(choice.detail).toBe('Turnout\\Demo\\Presentation\\Http\\SignUp\\SignUpEndpoint');
    expect(choice.where?.file).toBe('src/Presentation/Http/SignUp/SignUpEndpoint.php');
    expect([create.madeBy, create.where?.file]).toEqual([
      'Turnout\\Demo\\Presentation\\Http\\SignUp\\SignUpEndpoint',
      'src/Presentation/Http/SignUp/SignUpEndpoint.php',
    ]);
    expect([signUp.madeBy, signUp.where?.file]).toEqual([
      'Turnout\\Demo\\Application\\SignUp\\SignUp',
      'src/Application/SignUp/SignUp.php',
    ]);
  });

  it('gives a construct where it is written, and a pipeline built in place no class', () => {
    expect(chip(signUp, 'validate all').where?.file).toBe('src/Application/SignUp/SignUp.php');
    expect(chip(signUp, 'validate all').where?.line).toBeGreaterThan(0);
    expect(pipelineBoard(users).madeBy).toBeUndefined();
  });
});
