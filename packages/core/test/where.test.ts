import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BROKEN,
  type Board,
  boardsAlong,
  chipByKey,
  chipKey,
  keysTo,
  type Pipeline,
  pipelineBoard,
  type Trace,
  withoutBroken,
} from '../src/index.ts';

const exported = JSON.parse(readFileSync(new URL('./pipelines.json', import.meta.url), 'utf8')) as Record<
  string,
  Pipeline
>;
const users = exported['Users'] as Pipeline;
const run = (name: string): Trace =>
  JSON.parse(readFileSync(new URL(`./runs/${name}.json`, import.meta.url), 'utf8')) as Trace;
const top = pipelineBoard(users);

describe('where someone is, as an address keeps it', () => {
  it('keys a chip by its title, a second one of the same title with ~2', () => {
    const board = boardsAlong(top, ['choose', 'Compare two users', 'all']).boards.at(-1) as Board;
    // the two parts of the all are told apart by title; a board with twins numbers them
    expect(board.chips.map((chip) => chipKey(board, chip))).toContain('the second');
    const twins: Board = {
      ...board,
      chips: [...board.chips, { ...(board.chips[1] as Board['chips'][0]), id: 'twin' }],
    };
    const twin = twins.chips.at(-1) as Board['chips'][0];
    expect(chipKey(twins, twin)).toBe(`${twin.title}~2`);
    expect(chipByKey(twins, `${twin.title}~2`)?.id).toBe('twin');
  });

  it('opens the boards along the keys', () => {
    const { boards, keys } = boardsAlong(top, ['choose', 'Create a user', 'validate all']);

    expect(boards.map((board) => board.title)).toEqual(['Users', 'choose', 'Create a user', 'validate all']);
    expect(keys).toEqual(['choose', 'Create a user', 'validate all']);
  });

  it('stops at a key that is no chip there, or a chip that does not open', () => {
    expect(boardsAlong(top, ['choose', 'Renamed route', 'validate all']).keys).toEqual(['choose']);
    expect(boardsAlong(top, ['choose', 'Create a user', 'SaveUser', 'deeper']).keys).toEqual([
      'choose',
      'Create a user',
    ]);
  });

  it('finds the keys to the board a step of a run is on', () => {
    const conflict = run('conflict');
    const save = conflict.events.find((event) => event.event === 'out' && event.value.type === 'UserAlreadyExists');

    expect(save && keysTo(top, save.stage)).toEqual(['choose', 'Create a user']);
  });
});

describe('a pipeline drawn without BrokenPipe', () => {
  it('leaves out the handlers taking BrokenPipe alone, and BrokenPipe everywhere', () => {
    const plain = pipelineBoard(withoutBroken(users));
    const titles = (board: Board): string[] => board.chips.map((chip) => chip.title);
    const errors = (board: Board): string[] => board.chips.flatMap((chip) => chip.facts.errors.map((e) => e.name));

    expect(titles(top)).toContain('Something broke');
    expect(titles(plain)).not.toContain('Something broke');
    expect(titles(plain)).toContain('No such page');
    // the pipelines inside too: nothing of BrokenPipe is left to draw, however deep
    expect(JSON.stringify(plain)).not.toContain('BrokenPipe');
    const create = boardsAlong(plain, ['choose', 'Create a user']).boards.at(-1) as Board;
    expect(errors(boardsAlong(top, ['choose', 'Create a user']).boards.at(-1) as Board)).toContain(BROKEN);
    expect(errors(create)).not.toContain(BROKEN);
    expect(errors(create)).toContain('UserAlreadyExists');
  });
});
