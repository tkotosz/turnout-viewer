import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type Board, boardInside, type Chip, layout, type Pipeline, pipelineBoard, unrouted } from '../src/index.ts';

// written by the PHP side from its example application: `pipeline export --pipelines examples/pipelines.php`
const exported = JSON.parse(readFileSync(new URL('./pipelines.json', import.meta.url), 'utf8')) as Record<
  string,
  Pipeline
>;
const users = exported['Users'] as Pipeline;

/** The wires of a board, as `from --> to` (values) or `from -[label]-> to`, each chip by its title. */
function wires(board: Board): string[] {
  const title = (id: string): string => board.chips.find((chip) => chip.id === id)?.title ?? id;

  return board.wires.map((wire) =>
    wire.track === 'value'
      ? `${title(wire.from.chip)} --> ${title(wire.to.chip)}`
      : `${title(wire.from.chip)} -[${wire.label ?? wire.from.pin.slice(2)}]-> ${title(wire.to.chip)}`,
  );
}

function chip(board: Board, title: string): Chip {
  const found = board.chips.find((c) => c.title === title);
  if (!found?.inside) {
    throw new Error(`no chip ${title} to step into`);
  }

  return found;
}

function inside(board: Board, title: string): Board {
  return boardInside(chip(board, title).inside ?? { pipeline: users });
}

describe('the board of a pipeline', () => {
  const board = pipelineBoard(users);

  it('has the value track, and every error going to its handler', () => {
    expect(board.title).toBe('Users');
    expect(wires(board)).toEqual([
      'Input --> choose',
      'choose -[NoneAccepted]-> NoneAccepted → Response',
      'choose --> Value',
      'NoneAccepted → Response --> Value',
      'BrokenPipe → Response --> Value',
      'Any step throws -[BrokenPipe]-> BrokenPipe → Response',
    ]);
    expect(board.chips.map((c) => c.kind)).not.toContain('errors');
  });

  it('gives each chip a pin per error, and a handler the errors it takes', () => {
    const choose = board.chips.find((c) => c.kind === 'choose');
    const handler = board.chips.find((c) => c.title === 'NoneAccepted → Response');

    expect(choose?.outputs.map((pin) => `${pin.track} ${pin.label}`)).toEqual(['value Response', 'error NoneAccepted']);
    expect(handler?.inputs).toEqual([{ id: 'in', label: 'NoneAccepted', track: 'error' }]);
  });

  it('routes every error of every board', () => {
    const boards: Board[] = [];
    const visit = (b: Board): void => {
      boards.push(b);
      b.chips.forEach((c) => c.inside && visit(boardInside(c.inside)));
    };
    visit(board);

    expect(boards.map((b) => b.title)).toEqual([
      'Users',
      'choose',
      'Create a user',
      'validate all',
      'name',
      'email',
      'List users',
      'Describe every user',
      'Describe a user',
      'Get a user',
    ]);
    expect(boards.flatMap(unrouted)).toEqual([]);
  });
});

describe('stepping inside', () => {
  const choose = inside(pipelineBoard(users), 'choose');

  it('shows a choose trying its choices in turn', () => {
    expect(wires(choose)).toEqual([
      'Input --> Create a user',
      'Create a user --> Value',
      'Create a user -[not accepted]-> List users',
      'List users --> Value',
      'List users -[not accepted]-> Get a user',
      'Get a user --> Value',
      'Get a user -[none accepted]-> Errors',
    ]);
  });

  it('shows a pipeline with its handlers', () => {
    const create = inside(choose, 'Create a user');

    expect(wires(create)).toEqual([
      'Input --> Route',
      'Route -[NotAccepted]-> Errors',
      'Route --> validate all',
      'validate all -[Invalid]-> ReportInvalid',
      'validate all --> SaveUser',
      'SaveUser -[UserAlreadyExists]-> UserAlreadyExists → Response',
      'SaveUser --> Created',
      'Created --> Value',
      'UserAlreadyExists → Response --> Value',
      'ReportInvalid --> Value',
    ]);
  });

  it('shows the parts of a validation combined, their errors collected', () => {
    const validate = inside(inside(choose, 'Create a user'), 'validate all');
    const errors = validate.chips.find((c) => c.kind === 'errors');

    expect(wires(validate)).toEqual([
      'Input --> name',
      'name --> into User',
      'name -[collected]-> Errors',
      'Input --> email',
      'email --> into User',
      'email -[collected]-> Errors',
      'into User --> Value',
    ]);
    expect(errors?.inputs.map((pin) => pin.label)).toEqual(['Invalid']);
    expect(validate.chips.find((c) => c.kind === 'combine')?.inputs.map((pin) => `${pin.name}: ${pin.label}`)).toEqual([
      'name: string',
      'email: string',
    ]);
  });

  it('shows a nested pipeline and the item pipeline of an each', () => {
    const nested = inside(inside(choose, 'List users'), 'Describe every user');
    const each = inside(nested, 'each Describe a user');

    expect(wires(nested)).toEqual([
      'Input --> ListUsers',
      'ListUsers --> each Describe a user',
      'each Describe a user --> Value',
    ]);
    expect(each.title).toBe('Describe a user');
    expect(each.note).toMatch(/every item/);
  });

  it('keeps a tee on the value track', () => {
    expect(wires(inside(choose, 'List users'))).toContain('Audit --> Listed');
  });
});

describe('the layout', () => {
  it('places every chip, left to right, without overlaps', async () => {
    const board = inside(inside(pipelineBoard(users), 'choose'), 'Create a user');
    const placed = await layout(board);
    const boxes = board.chips.map((c) => ({ id: c.id, ...placed.chips[c.id] }));

    expect(boxes.every((box) => box.width !== undefined && box.width > 0)).toBe(true);
    for (const [index, a] of boxes.entries()) {
      for (const b of boxes.slice(index + 1)) {
        const apart =
          (a.x ?? 0) + (a.width ?? 0) <= (b.x ?? 0) ||
          (b.x ?? 0) + (b.width ?? 0) <= (a.x ?? 0) ||
          (a.y ?? 0) + (a.height ?? 0) <= (b.y ?? 0) ||
          (b.y ?? 0) + (b.height ?? 0) <= (a.y ?? 0);
        expect(apart, `${a.id} and ${b.id} overlap`).toBe(true);
      }
    }
    const x = (id: string): number => placed.chips[id]?.x ?? -1;
    const route = board.chips.find((c) => c.title === 'Route')?.id ?? '';
    const created = board.chips.find((c) => c.title === 'Created')?.id ?? '';
    expect(x('input')).toBeLessThan(x(route));
    expect(x(route)).toBeLessThan(x(created));
    expect(x(created)).toBeLessThan(x('output'));
  });
});
