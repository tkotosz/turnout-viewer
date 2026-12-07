import { type Board, boardInside, type Chip } from './board.ts';

/**
 * Where someone is in a pipeline, as an address keeps it: the chips opened from the top board, by
 * key. A key is the chip's title as a slug (`Create a user` → `create-a-user`): what people read,
 * and what stays when steps are added. A second or third chip of the same slug on a board is
 * `slug~2`, `slug~3`.
 */
export function chipKey(board: Board, chip: Chip): string {
  const slug = slugOf(chip.title);
  const index = board.chips.filter((c) => slugOf(c.title) === slug).findIndex((c) => c.id === chip.id);

  return index <= 0 ? slug : `${slug}~${index + 1}`;
}

/** A title as a slug: lowercase, every run of other characters than letters and digits one `-`. */
export function slugOf(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '') || 'chip'
  );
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
