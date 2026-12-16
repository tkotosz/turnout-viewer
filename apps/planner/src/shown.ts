import { type Board, boardInside, type Pipeline, pipelineBoard, type Stage } from '@turnout-viewer/core';
import type { Generated, Problem } from './api.ts';
import type { Draft, DraftStage, Level } from './draft.ts';

/** The board at a place on the plan: a pipeline's (the plan's, a construct's part), or a construct's own. */
export interface Shown {
  board: Board;
  /** the pipeline drawn, or null for a construct's own board */
  pipeline: Pipeline | null;
  /** the construct whose own board is drawn (a choose's choices, an all's parts) */
  construct: Stage | null;
  /** the boards opened, from the top: each one's title, and the levels leading to it */
  crumbs: { title: string; to: Level[] }[];
}

/** The board a path of levels leads to on the plan's document; as far as it leads. */
export function shownAt(document: Pipeline, path: Level[]): Shown {
  let pipeline = document;
  let shown: Shown = {
    board: pipelineBoard(document),
    pipeline: document,
    construct: null,
    crumbs: [{ title: document.name, to: [] }],
  };
  const before: Level[] = [];
  for (const level of path) {
    const stage = pipeline.stages.find((s) => s.id === level.stage);
    if (stage === undefined) {
      break;
    }
    const held = stage.choices ?? stage.parts;
    const own = { title: stage.title, to: [...before, { stage: stage.id }] };
    if (held !== undefined && level.part === undefined) {
      shown = {
        board: boardInside({ construct: stage }),
        pipeline: null,
        construct: stage,
        crumbs: [...shown.crumbs, own],
      };
      break;
    }
    const part = held !== undefined ? held[level.part ?? 0] : stage.pipeline;
    if (part === undefined) {
      break;
    }
    before.push(level);
    const crumbs =
      held !== undefined
        ? [...shown.crumbs, own, { title: part.name, to: [...before] }]
        : [...shown.crumbs, { title: stage.title, to: [...before] }];
    pipeline = part;
    shown = { board: pipelineBoard(part), pipeline: part, construct: null, crumbs };
  }

  return { ...shown, board: plannerBoard(shown.board) };
}

/** A nested pipeline from the palette shows no stages of its own: its chip says what it is. */
function plannerBoard(board: Board): Board {
  return {
    ...board,
    chips: board.chips.map((chip) =>
      chip.kind === 'pipeline' && chip.inside === undefined ? { ...chip, subtitle: 'nested pipeline' } : chip,
    ),
  };
}

/**
 * PHPStan's errors on the chips: one in the pipeline's file on the stage written at or before its
 * line; one in a new component's file on every stage naming it. The rest (none of those) apart.
 */
export function problemMarks(generated: Generated, draft: Draft): { marks: Map<string, string[]>; rest: Problem[] } {
  const marks = new Map<string, string[]>();
  const rest: Problem[] = [];
  const add = (id: string, message: string): void => {
    marks.set(id, [...(marks.get(id) ?? []), message]);
  };
  const pipelineFile = generated.files.find((file) => file.class === draft.class)?.file;
  const lines = Object.entries(generated.lines).sort(([, a], [, b]) => a - b);
  for (const problem of generated.problems) {
    const said = `PHPStan, line ${problem.line ?? '?'}: ${problem.message}`;
    if (problem.file !== null && problem.file === pipelineFile && problem.line !== null) {
      const at = lines.filter(([, line]) => line <= (problem.line ?? 0)).pop();
      if (at !== undefined) {
        add(at[0], said);
        continue;
      }
    }
    const component = generated.files.find((file) => file.file === problem.file && file.class !== draft.class);
    const naming = component === undefined ? [] : stagesNaming(draft.stages, component.class);
    if (naming.length > 0) {
      naming.forEach((id) => add(id, `${said} (${problem.file})`));
      continue;
    }
    rest.push(problem);
  }

  return { marks, rest };
}

function stagesNaming(stages: DraftStage[], name: string): string[] {
  return stages.flatMap((stage) => [
    ...(stage.class === name ? [stage.id] : []),
    ...(stage.parts ?? []).flatMap((part) => stagesNaming(part.stages, name)),
  ]);
}
