import { OUT, type Pipeline, type Stage } from './format.ts';

/**
 * A board: what one level of a pipeline looks like as chips and wires. A pipeline's board has
 * its stages in order; a construct opened has a board of its own (choose: its choices in turn;
 * all: its parts side by side and the combining chip).
 */

export type ChipKind =
  | Stage['kind']
  | 'input'
  | 'output'
  | 'errors'
  | 'throws'
  /** a pipeline a choose tries */
  | 'choice'
  /** a pipeline an all runs */
  | 'part'
  /** the function combining the parts of an all */
  | 'combine';

export type Track = 'value' | 'error';

export interface Pin {
  /** unique on its chip: `in`, `value`, `e:<Error>`, `p<n>` */
  id: string;
  /** the type it takes or gives */
  label: string;
  /** what the value is, where a chip takes several: a part's name */
  name?: string;
  track: Track;
}

/** What opens when a chip is stepped into. */
export type Inside = { pipeline: Pipeline; note?: string } | { construct: Stage };

export interface Chip {
  id: string;
  kind: ChipKind;
  title: string;
  /** what it is, in a few words */
  subtitle: string;
  /** a class, or a closure with its file and line */
  detail?: string;
  inputs: Pin[];
  outputs: Pin[];
  inside?: Inside;
  /** the stage it draws, for the panel */
  stage?: Stage;
}

export interface Wire {
  id: string;
  from: { chip: string; pin: string };
  to: { chip: string; pin: string };
  /** `declined`: the input a choice did not take, going on to the next one */
  track: Track | 'declined';
  /** what happens on the way, where the pins at its ends do not say it: `not accepted`, `collected` */
  label?: string;
}

export interface Board {
  title: string;
  /** a line about how the board runs, for constructs */
  note?: string;
  chips: Chip[];
  wires: Wire[];
}

const VALUE = 'value';
const IN = 'in';
const error = (name: string): string => `e:${name}`;

/** The board of a pipeline: its input, its stages in order, its value and the errors that leave it. */
export function pipelineBoard(pipeline: Pipeline, note?: string): Board {
  const board = new Drawing(pipeline.name, note);
  board.ends(pipeline.input, pipeline.value, pipeline.errors);

  // the chips whose value goes on to the next stage of the value track
  let current = ['input'];
  for (const stage of pipeline.stages) {
    board.chips.push(stageChip(stage));
    if (stage.kind === 'handler') {
      // a handler's value joins the value track after it
      if (stage.value.length > 0) {
        current.push(stage.id);
      }
    } else {
      for (const from of current) {
        board.value(from, stage.id, IN);
      }
      current = stage.value.length > 0 ? [stage.id] : [];
    }
    for (const name of stage.errors) {
      const to = stage.routes[name];
      if (to === OUT) {
        board.error(stage.id, name, 'errors', error(name));
      } else if (to !== undefined) {
        board.error(stage.id, name, to, IN);
      }
    }
  }
  if (pipeline.value.length > 0) {
    for (const from of current) {
      board.value(from, 'output', VALUE);
    }
  }
  if (pipeline.throws !== null) {
    board.chips.push({
      id: 'throws',
      kind: 'throws',
      title: 'Any step throws',
      subtitle: 'an exception, as a BrokenPipe',
      inputs: [],
      outputs: [{ id: error('BrokenPipe'), label: 'BrokenPipe', track: 'error' }],
    });
    board.error('throws', 'BrokenPipe', pipeline.throws, IN);
  }

  return board.done();
}

/** The board inside a chip stepped into. */
export function boardInside(inside: Inside): Board {
  if ('pipeline' in inside) {
    return pipelineBoard(inside.pipeline, inside.note);
  }
  const stage = inside.construct;
  switch (stage.kind) {
    case 'choose':
      return chooseBoard(stage);
    case 'all':
    case 'validateAll':
      return allBoard(stage);
    default:
      throw new Error(`${stage.kind} has no board of its own`);
  }
}

/** A choose: each choice tried in turn, a choice not taking the input passing it to the next. */
function chooseBoard(stage: Stage): Board {
  const choices = stage.choices ?? [];
  const board = new Drawing(
    stage.title,
    'Tries each pipeline in order; the first that takes the input gives the value. None taking it: NoneAccepted.',
  );
  board.ends(stage.input, stage.value, stage.errors);
  board.value('input', 'c0', IN);
  choices.forEach((choice, index) => {
    const id = `c${index}`;
    board.chips.push({
      ...pipelineChip(id, 'choice', choice),
      subtitle: `choice ${index + 1} of ${choices.length}`,
    });
    if (choice.value.length > 0) {
      board.value(id, 'output', VALUE);
    }
    for (const name of choice.errors) {
      if (name !== 'NotAccepted') {
        board.error(id, name, 'errors', error(name));
      } else if (index < choices.length - 1) {
        board.wires.push({
          id: `w${board.wires.length}`,
          from: { chip: id, pin: error(name) },
          to: { chip: `c${index + 1}`, pin: IN },
          track: 'declined',
          label: 'not accepted',
        });
      } else {
        board.error(id, name, 'errors', error('NoneAccepted'), 'none accepted');
      }
    }
  });

  return board.done();
}

/** An all (or validateAll): the parts side by side, their values combined by one function. */
function allBoard(stage: Stage): Board {
  const parts = stage.parts ?? [];
  const combine = stage.combine ?? { title: 'combine', detail: '', value: stage.value, errors: [] };
  const validates = stage.kind === 'validateAll';
  const board = new Drawing(
    stage.title,
    validates
      ? 'Runs every part; when any fails, their errors come together as one Invalid. When all succeed, their values are combined.'
      : 'Runs the parts in order, stopping at the first error; their values are combined.',
  );
  board.ends(stage.input, stage.value, stage.errors);
  parts.forEach((part, index) => {
    const id = `p${index}`;
    board.chips.push({ ...pipelineChip(id, 'part', part), subtitle: `part ${index + 1} of ${parts.length}` });
    board.value('input', id, IN);
    if (part.value.length > 0) {
      board.value(id, 'combine', id);
    }
    for (const name of part.errors) {
      if (validates && name !== 'BrokenPipe') {
        board.error(id, name, 'errors', error('Invalid'), 'collected');
      } else {
        board.error(id, name, 'errors', error(name));
      }
    }
  });
  board.chips.push({
    id: 'combine',
    kind: 'combine',
    title: combine.title,
    subtitle: 'combines the values',
    detail: combine.detail,
    inputs: parts.map((part, index) => ({
      id: `p${index}`,
      label: types(part.value),
      name: part.name,
      track: 'value',
    })),
    outputs: outputs(combine.value, combine.errors),
  });
  if (combine.value.length > 0) {
    board.value('combine', 'output', VALUE);
  }
  for (const name of combine.errors) {
    board.error('combine', name, 'errors', error(name));
  }

  return board.done();
}

function stageChip(stage: Stage): Chip {
  const chip: Chip = {
    id: stage.id,
    kind: stage.kind,
    title: stage.title,
    subtitle: subtitle(stage),
    detail: stage.detail,
    inputs: [
      stage.kind === 'handler'
        ? { id: IN, label: types(stage.takes ?? []), track: 'error' }
        : { id: IN, label: stage.input, track: 'value' },
    ],
    outputs: outputs(stage.value, stage.errors),
    stage,
  };
  switch (stage.kind) {
    case 'pipeline':
      return stage.pipeline ? { ...chip, inside: { pipeline: stage.pipeline } } : chip;
    case 'each':
    case 'validateEach':
      return stage.pipeline
        ? {
            ...chip,
            inside: {
              pipeline: stage.pipeline,
              note:
                stage.kind === 'each'
                  ? 'Runs for every item of the list, stopping at the first item that fails.'
                  : "Runs for every item of the list; when any fails, the items' errors come together as one Invalid.",
            },
          }
        : chip;
    case 'choose':
    case 'all':
    case 'validateAll':
      return { ...chip, inside: { construct: stage } };
    default:
      return chip;
  }
}

/** What a stage is, in a few words; for a construct, what it holds. */
function subtitle(stage: Stage): string {
  const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
  switch (stage.kind) {
    case 'step':
      return 'step';
    case 'tee':
      return 'tee: passes its value on';
    case 'handler':
      return 'error handler';
    case 'pipeline':
      return `pipeline: ${count(stage.pipeline?.stages.length ?? 0, 'stage')}`;
    case 'choose':
      return `the first of ${count(stage.choices?.length ?? 0, 'choice')} taking it`;
    case 'all':
      return `${count(stage.parts?.length ?? 0, 'part')}, combined`;
    case 'validateAll':
      return `${count(stage.parts?.length ?? 0, 'part')}, every error collected`;
    case 'each':
      return 'for each item';
    case 'validateEach':
      return 'for each item, every error collected';
  }
}

function pipelineChip(id: string, kind: 'choice' | 'part', pipeline: Pipeline): Chip {
  return {
    id,
    kind,
    title: pipeline.name,
    subtitle: kind,
    inputs: [{ id: IN, label: pipeline.input, track: 'value' }],
    outputs: outputs(pipeline.value, pipeline.errors),
    inside: { pipeline },
  };
}

function outputs(value: string[], errors: string[]): Pin[] {
  return [
    ...(value.length > 0 ? [{ id: VALUE, label: types(value), track: 'value' as const }] : []),
    ...errors.map((name) => ({ id: error(name), label: name, track: 'error' as const })),
  ];
}

/** Types as written in PHP: a union. */
export function types(names: string[]): string {
  return names.length > 0 ? names.join('|') : 'mixed';
}

/** A board being drawn. */
class Drawing implements Board {
  chips: Chip[] = [];
  wires: Wire[] = [];
  private errorPins: string[] = [];

  constructor(
    public title: string,
    public note?: string,
  ) {}

  /** The board's own chips: the input, the value given and the errors leaving it. */
  ends(input: string, value: string[], errors: string[]): void {
    this.chips.push({
      id: 'input',
      kind: 'input',
      title: 'Input',
      subtitle: input,
      inputs: [],
      outputs: [{ id: VALUE, label: input, track: 'value' }],
    });
    if (value.length > 0) {
      this.chips.push({
        id: 'output',
        kind: 'output',
        title: 'Value',
        subtitle: types(value),
        inputs: [{ id: VALUE, label: types(value), track: 'value' }],
        outputs: [],
      });
    }
    this.errorPins = [...errors];
  }

  value(from: string, to: string, pin: string): void {
    this.wires.push({
      id: `w${this.wires.length}`,
      from: { chip: from, pin: VALUE },
      to: { chip: to, pin },
      track: 'value',
    });
  }

  error(from: string, name: string, to: string, pin: string, label?: string): void {
    if (to === 'errors' && !this.errorPins.includes(pin.slice(2))) {
      this.errorPins.push(pin.slice(2));
    }
    this.wires.push({
      id: `w${this.wires.length}`,
      from: { chip: from, pin: error(name) },
      to: { chip: to, pin },
      track: 'error',
      ...(label !== undefined ? { label } : {}),
    });
  }

  done(): Board {
    if (this.errorPins.length > 0) {
      this.chips.push({
        id: 'errors',
        kind: 'errors',
        title: 'Errors',
        subtitle: 'leave unhandled',
        inputs: this.errorPins.map((name) => ({ id: error(name), label: name, track: 'error' })),
        outputs: [],
      });
    }

    return {
      title: this.title,
      ...(this.note !== undefined ? { note: this.note } : {}),
      chips: this.chips,
      wires: this.wires,
    };
  }
}

/**
 * The error pins no wire leaves: an error the board does not say where it goes. Empty for every
 * board the PHP side exports; a check for the format.
 */
export function unrouted(board: Board): { chip: string; pin: string }[] {
  const wired = new Set(board.wires.map((wire) => `${wire.from.chip} ${wire.from.pin}`));

  return board.chips.flatMap((chip) =>
    chip.outputs
      .filter((pin) => pin.track === 'error' && !wired.has(`${chip.id} ${pin.id}`))
      .map((pin) => ({ chip: chip.id, pin: pin.id })),
  );
}
