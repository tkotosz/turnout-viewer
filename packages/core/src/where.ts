import { type Board, boardInside, type Chip } from './board.ts';

/**
 * Where someone is in a pipeline, as an address keeps it: the chips opened from the top board, by
 * key. A key is the chip's title (what people read, and what stays when steps are added); a
 * second or third chip of the same title on a board is `title~2`, `title~3`.
 */
export function chipKey(board: Board, chip: Chip): string {
  const index = board.chips.filter((c) => c.title === chip.title).findIndex((c) => c.id === chip.id);

  return index <= 0 ? chip.title : `${chip.title}~${index + 1}`;
}

/** The chip of a board with a key, if there is one. */
export function chipByKey(board: Board, key: string): Chip | undefined {
  return board.chips.find((chip) => chipKey(board, chip) === key);
}

/**
 * The boards opened from the top board along keys, as far as they lead: a key that is no chip
 * there, or a chip that does not open, ends the walk. `keys` are the ones that led somewhere.
 */
export function boardsAlong(top: Board, keys: string[]): { boards: Board[]; keys: string[] } {
  const boards = [top];
  const walked: string[] = [];
  for (const key of keys) {
    const board = boards[boards.length - 1] as Board;
    const chip = chipByKey(board, key);
    if (chip?.inside === undefined) {
      break;
    }
    boards.push(boardInside(chip.inside));
    walked.push(key);
  }

  return { boards, keys: walked };
}
