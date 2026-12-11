import { OUT, type Pipeline, type Stage } from './format.ts';

/**
 * A board: one level of a pipeline drawn as a railway. Every chip is a two-track function: the
 * value comes in on the top rail, errors on the bottom rail, and both leave on the right. A step
 * reads the value and can switch to the error rail; errors already there pass it by. A handler
 * reads the error rail and switches what it recovers back up to the value rail; the errors it
 * does not take pass it by. Each rail between two chips is labeled with what it carries there:
 * the value's type, and the errors so far.
 *
 * Inside a choose a third rail runs between them: the input a choice did not accept, going on to
 * the next one. Inside an all (or validateAll) the parts run side by side into the chip gathering
 * their values by name.
 *
 * Everything here is geometry the web app draws as it is: positions in board units.
 */

export type Rail = 'value' | 'input' | 'error';

/** On the error rail after any step: an exception thrown by a step, as a BrokenPipe. */
export const BROKEN = '⚡ BrokenPipe';

export type ChipKind =
  | Stage['kind']
  | 'input'
  | 'output'
  /** a pipeline a choose tries */
  | 'choice'
  /** a pipeline an all runs */
  | 'part'
  /** where the parts of an all meet: their values by name */
  | 'gather';

export interface Point {
  x: number;
  y: number;
}

/** What each rail carries at a place: types on the value and input rails, errors on the error rail. */
export type Carried = Record<Rail, string[]>;

export interface Pin {
  side: 'in' | 'out';
  rail: Rail;
  /** on its chip, from the chip's top left corner */
  at: Point;
  carries: string[];
}

/** A line inside a chip: a rail passing it, going in to where it reads, or switching out. */
export interface Line {
  from: Point;
  to: Point;
  rail: Rail;
  /** false: an empty rail, drawn faint */
  carries: boolean;
}

/** Text on a board: lines stacked downwards from the first baseline. */
export interface Label {
  at: Point;
  lines: string[];
  rail: Rail;
  anchor: 'start' | 'middle' | 'end';
  /** the whole text, when the lines shorten it (a long type): shown on hover */
  full?: string;
}

/** What the panel says about a chip. */
export interface Facts {
  takes: string[];
  /** a gathering chip: what it takes from each chip of its column (instead of takes) */
  takesFrom?: { from: string; type: string }[];
  gives: string[];
  /** each error the chip gives, and where it goes: a chip's title (toChip) or words */
  errors: { name: string; to: string; toChip: boolean }[];
  /** the effects it yields (a step marked #[Effects]): progress reports, questions */
  yields?: string[];
  /** an `answering`: what makes the answers its pipeline's questions get first (its short name) */
  answers?: string;
}

/** What opens when a chip is stepped into. */
export type Inside = { pipeline: Pipeline; note?: string } | { construct: Stage };

/** Where something is written: its file (relative to the project, or its name only) and line. */
export interface Located {
  file: string;
  line?: number;
}

export interface Chip {
  id: string;
  kind: ChipKind;
  title: string;
  subtitle: string;
  /** its class by its full name, its function, or a closure with its file's name and line */
  detail?: string;
  /** where it is written, when known */
  where?: Located;
  x: number;
  y: number;
  width: number;
  height: number;
  pins: Pin[];
  lines: Line[];
  /** where the chip reads its rail and switches */
  hub?: Point;
  labels: Label[];
  facts: Facts;
  inside?: Inside;
}

export interface Wire {
  id: string;
  rail: Rail;
  from: { chip: string; at: Point };
  to: { chip: string; at: Point };
  carries: string[];
  label?: Label;
  /** a squared wire: level from its start to this x, then up or down, then level to its end */
  bend?: number;
}

export interface Board {
  title: string;
  /** a line about how the board runs, for constructs */
  note?: string;
  /** a pipeline a class made: the class, and where its `__invoke()` is written */
  madeBy?: string;
  where?: Located;
  rails: Rail[];
  width: number;
  height: number;
  chips: Chip[];
  wires: Wire[];
  /** a construct's board: the construct's stage (its gathering chip is that stage) */
  stage?: string;
}

export const GEOMETRY = {
  /** the title bar */
  head: 42,
  /** from the title bar to the first rail */
  first: 24,
  /** from the last rail to the chip's bottom */
  bottom: 18,
  /** between two value pins of the gathering chip */
  row: 26,
  /** a line of text */
  line: 13,
  /** approximate widths of a character: text on rails (11px mono), a title (14px bold), a subtitle (11px) */
  char: 6.8,
  titleChar: 8.2,
  subtitleChar: 6.2,
  padding: 40,
  minGap: 72,
  minWidth: 140,
} as const;

const G = GEOMETRY;

/** A chip before it is placed: what it reads, what it writes, what each rail carries around it. */
interface Spec {
  id: string;
  kind: ChipKind;
  title: string;
  subtitle: string;
  detail?: string;
  where?: Located;
  inside?: Inside;
  /** the rail it reads; none for the input */
  hub?: Rail;
  /** the rails it switches to (other than the hub's) */
  writes: Rail[];
  before: Carried;
  after: Carried;
  /** text beside the hub: the errors it adds, the errors it takes */
  notes: string[];
  facts: Facts;
}

const unique = (names: string[]): string[] => [...new Set(names)];
const nothing = (): Carried => ({ value: [], input: [], error: [] });

/** Types as written in PHP: a union. */
export function types(names: string[]): string {
  return names.length > 0 ? names.join('|') : 'mixed';
}

/** How long a type may be on a rail, or in a chip, before it is shortened. */
export const LONGEST_TYPE = 44;

/**
 * A type short enough for a rail: an array shape by its keys (`array{name, email, …}`), and
 * whatever is still too long cut with `…`. The whole type is shown on hover and in the panel.
 */
export function shortened(type: string, longest: number = LONGEST_TYPE): string {
  if (type.length <= longest) {
    return type;
  }
  // the type in pieces: text as written, and each array shape by its keys
  const pieces: (string | string[])[] = [];
  let at = 0;
  for (let start = type.indexOf('array{'); start !== -1; start = type.indexOf('array{', at)) {
    pieces.push(type.slice(at, start));
    // the shape's own braces: its keys are what stands before a `:` at its top level
    let depth = 0;
    let end = start + 5;
    for (; end < type.length; end++) {
      depth += opens(type[end]) ? 1 : closes(type[end]) ? -1 : 0;
      if (depth === 0) {
        break;
      }
    }
    const keys: string[] = [];
    let part = '';
    let level = 0;
    for (const char of `${type.slice(start + 6, end)},`) {
      level += opens(char) ? 1 : closes(char) ? -1 : 0;
      if (char === ',' && level === 0) {
        keys.push((part.split(':')[0] ?? '').trim());
        part = '';
      } else {
        part += char;
      }
    }
    pieces.push(keys.filter((key) => key !== ''));
    at = end + 1;
  }
  pieces.push(type.slice(at));
  const most = Math.max(0, ...pieces.map((piece) => (Array.isArray(piece) ? piece.length : 0)));
  // as many keys of each shape as fit, the rest as `…`
  for (let keys = most; keys >= 1; keys--) {
    const text = pieces
      .map((piece) =>
        Array.isArray(piece)
          ? `array{${[...piece.slice(0, keys), ...(piece.length > keys ? ['…'] : [])].join(', ')}}`
          : piece,
      )
      .join('');
    if (text.length <= longest) {
      return text;
    }
  }

  return `${type.slice(0, longest - 1)}…`;
}

const opens = (char: string | undefined): boolean => char === '{' || char === '<' || char === '(';
const closes = (char: string | undefined): boolean => char === '}' || char === '>' || char === ')';

/** What a rail or a chip writes for a type: short, with the whole on hover when shortened. */
function typeText(type: string, longest: number = LONGEST_TYPE): { lines: string[]; full?: string } {
  const short = shortened(type, longest);

  return short === type ? { lines: [type] } : { lines: [short], full: type };
}

const CONSTRUCTS: readonly Stage['kind'][] = ['choose', 'all', 'validateAll', 'each', 'validateEach', 'answering'];

/** The board of a pipeline: its stages in order on two rails. */
export function pipelineBoard(pipeline: Pipeline, note?: string): Board {
  const titles = new Map(pipeline.stages.map((stage) => [stage.id, stage.title]));
  const routes = new Map(pipeline.stages.map((stage) => [stage.id, stage.routes]));
  const where = (to: string | undefined, error?: string): { to: string; toChip: boolean } =>
    to === undefined
      ? { to: '—', toChip: false }
      : to === OUT
        ? {
            to: error === 'NotAccepted' ? 'leaves: not this one (a choose tries the next)' : 'leaves the pipeline',
            toChip: false,
          }
        : { to: titles.get(to) ?? to, toChip: true };
  // an exception thrown in a stage: on to the first handler after it taking BrokenPipe
  const brokenTo = (index: number): { to: string; toChip: boolean } => {
    const handler = pipeline.stages
      .slice(index + 1)
      .find((s) => s.kind === 'handler' && (s.takes ?? []).some((t) => t === 'BrokenPipe' || t === 'DomainError'));

    return handler === undefined ? { to: 'leaves the pipeline', toChip: false } : { to: handler.title, toChip: true };
  };
  const errorsOf = (stage: Stage, index: number): Facts['errors'] => [
    ...stage.errors.map((name) => ({ name, ...where(stage.routes[name], name) })),
    ...(stage.breaks ? [{ name: BROKEN, ...brokenTo(index) }] : []),
  ];

  const specs: Spec[] = [inputSpec({ value: [pipeline.inputType], input: [], error: [] }, pipeline.inputType)];
  let carried: Carried = { value: [pipeline.inputType], input: [], error: [] };
  // each error on the error rail: the stage that gave it
  let open: { from: string; error: string }[] = [];
  let broken = false;
  const onRail = (): string[] => [...unique(open.map((o) => o.error)), ...(broken ? [BROKEN] : [])];

  for (const [index, stage] of pipeline.stages.entries()) {
    const before = carried;
    const base = {
      id: stage.id,
      kind: stage.kind,
      title: stage.title,
      subtitle: subtitle(stage),
      // a construct is the library's: what it is, where it is written
      detail: CONSTRUCTS.includes(stage.kind) ? `Pipeline::${stage.kind}()` : stage.detail,
      ...locatedIn(stage),
      ...insideOf(stage),
    };
    if (stage.kind === 'handler') {
      const taken = open.filter((o) => routes.get(o.from)?.[o.error] === stage.id);
      const takesBroken: boolean = broken && stage.id === pipeline.throws;
      open = [...open.filter((o) => !taken.includes(o)), ...stage.errors.map((error) => ({ from: stage.id, error }))];
      // a handler that is a pipeline runs steps: an exception in one may become a BrokenPipe
      broken = (broken && !takesBroken) || stage.breaks;
      carried = { value: unique([...before.value, ...stage.value]), input: [], error: onRail() };
      const takes = [...unique(taken.map((o) => o.error)), ...(takesBroken ? [BROKEN] : [])];
      // an error it takes and gives back (noted, then passed on): one note, not taken and added again
      const passed = stage.errors.filter((error) => takes.includes(error));
      specs.push({
        ...base,
        hub: 'error',
        writes: stage.value.length > 0 ? ['value'] : [],
        before,
        after: carried,
        notes: [
          ...(takes.length > 0 ? takes : ['nothing here']).map((name) =>
            passed.includes(name) ? `takes ${name}, passes it on` : `takes ${name}`,
          ),
          ...plus([...stage.errors.filter((error) => !passed.includes(error)), ...(stage.breaks ? [BROKEN] : [])]),
        ],
        facts: {
          takes: stage.takes ?? [],
          gives: stage.value,
          errors: errorsOf(stage, index),
          ...(stage.effects !== undefined ? { yields: stage.effects } : {}),
        },
      });
    } else {
      open = [...open, ...stage.errors.map((error) => ({ from: stage.id, error }))];
      broken = broken || stage.breaks;
      carried = { value: stage.kind === 'tee' ? before.value : stage.value, input: [], error: onRail() };
      specs.push({
        ...base,
        hub: 'value',
        writes: stage.errors.length > 0 ? ['error'] : [],
        before,
        after: carried,
        notes: plus(stage.errors),
        facts: {
          takes: [stage.inputType],
          gives: carried.value,
          errors: errorsOf(stage, index),
          ...(stage.effects !== undefined ? { yields: stage.effects } : {}),
          ...(stage.answers !== undefined ? { answers: shortClass(stage.answers) } : {}),
        },
      });
    }
  }
  specs.push(outputSpec(carried));

  return { ...railway(pipeline.name, note, ['value', 'error'], specs), ...madeOf(pipeline) };
}

/** Where a stage, or the maker of a pipeline, is written: nothing when the document does not say. */
function locatedIn(at: { file?: string; line?: number }): { where?: Located } {
  return at.file === undefined ? {} : { where: { file: at.file, ...(at.line !== undefined ? { line: at.line } : {}) } };
}

/** A pipeline a class made: the class, and where it is written. */
function madeOf(pipeline: Pipeline): { madeBy?: string; where?: Located } {
  return pipeline.madeBy === undefined ? {} : { madeBy: pipeline.madeBy, ...locatedIn(pipeline) };
}

/** The board inside a chip stepped into. */
export function boardInside(inside: Inside): Board {
  if ('pipeline' in inside) {
    return pipelineBoard(inside.pipeline, inside.note);
  }
  const stage = inside.construct;
  switch (stage.kind) {
    case 'choose':
      return { ...chooseBoard(stage), stage: stage.id };
    case 'all':
    case 'validateAll':
      return { ...allBoard(stage), stage: stage.id };
    default:
      throw new Error(`${stage.kind} has no board of its own`);
  }
}

/**
 * A choose: its choices one under the other, in the order they are tried. The input goes to the
 * first; what a choice does not accept goes on to the one under it. The
 * values of the choice that took it, and the errors any choice gave, come together on the right.
 * None accepting it: NoneAccepted, from the last.
 */
function chooseBoard(stage: Stage): Board {
  const choices = stage.choices ?? [];
  const specs: Spec[] = choices.map((choice, index) => {
    const last = index === choices.length - 1;
    const declines = choice.errors.includes('NotAccepted');
    const errors = [
      ...choice.errors.filter((name) => name !== 'NotAccepted'),
      ...(declines && last ? ['NoneAccepted'] : []),
    ];

    return {
      id: `c${index}`,
      kind: 'choice',
      title: choice.name,
      subtitle: `choice ${index + 1} of ${choices.length}`,
      ...(choice.madeBy !== undefined ? { detail: choice.madeBy, ...locatedIn(choice) } : {}),
      inside: { pipeline: choice },
      hub: 'value',
      writes: errors.length > 0 ? ['error'] : [],
      before: { value: [choice.inputType], input: [], error: [] },
      after: { value: choice.value, input: [], error: [...errors, ...(choice.broken ? [BROKEN] : [])] },
      // what it does not accept needs no note: the wire to the next choice says it
      notes: plus(errors),
      facts: {
        takes: [choice.inputType],
        gives: choice.value,
        errors: [
          ...(declines
            ? [{ name: 'NotAccepted', to: last ? 'leaves as NoneAccepted' : 'the next choice', toChip: false }]
            : []),
          ...errors
            .filter((name) => name !== 'NoneAccepted')
            .map((name) => ({ name, to: 'leaves the choose', toChip: false })),
          ...(choice.broken ? [{ name: BROKEN, to: 'leaves the choose', toChip: false }] : []),
        ],
      },
    };
  });
  const broken = choices.some((choice) => choice.broken);
  const after: Carried = {
    value: stage.value,
    input: [],
    error: [
      ...unique(specs.flatMap((spec) => spec.after.error.filter((name) => name !== BROKEN))),
      ...(broken ? [BROKEN] : []),
    ],
  };

  return columnBoard(stage, specs, after, {
    title: 'first accepted',
    subtitle: 'the value of the choice that took it',
    names: [],
    gathered: 'errors leave',
    // the order needs no label: each says which choice it is, and the board's note says how it runs
    inputs: [],
    takes: specs.map((spec) => ({ from: spec.title, type: types(spec.after.value) })),
    note: 'Tries each pipeline in order, top to bottom; the first that accepts the input gives the value. None accepting it: NoneAccepted.',
  });
}

/** Chips in a row on the rails, each rail wired straight to the next chip. */
function railway(title: string, note: string | undefined, rails: Rail[], specs: Spec[]): Board {
  const notes = Math.max(0, ...specs.map((spec) => spec.notes.length));
  const gap = Math.max(56, 30 + notes * G.line);
  const ys = Object.fromEntries(rails.map((rail, index) => [rail, G.head + G.first + index * gap])) as Record<
    Rail,
    number
  >;
  const errorLines = Math.max(0, ...specs.map((spec) => spec.after.error.length));

  const chips: Chip[] = [];
  const wires: Wire[] = [];
  let x = G.padding;
  const y = G.padding;
  specs.forEach((spec, index) => {
    const chip = place(spec, rails, ys, x, y);
    const previous = chips[chips.length - 1];
    const before = specs[index - 1];
    if (previous !== undefined && before !== undefined) {
      // the gap fits the rails' labels
      const labels = rails.map((rail) => railLabel(rail, before.after[rail], { x: 0, y: 0 }));
      const widest = Math.max(0, ...labels.flatMap((label) => label?.lines.map((line) => line.length * G.char) ?? []));
      const gapWidth = Math.max(G.minGap, widest + 28);
      chip.x = previous.x + previous.width + gapWidth;
      for (const rail of rails) {
        const from = { x: previous.x + previous.width, y: y + ys[rail] };
        const to = { x: chip.x, y: y + ys[rail] };
        const label = railLabel(rail, before.after[rail], { x: (from.x + to.x) / 2, y: from.y });
        wires.push({
          id: `w${wires.length}`,
          rail,
          from: { chip: previous.id, at: from },
          to: { chip: chip.id, at: to },
          carries: before.after[rail],
          ...(label ? { label } : {}),
        });
      }
    }
    chips.push(chip);
    x = chip.x + chip.width;
  });

  const height = Math.max(...chips.map((chip) => chip.y + chip.height), y + ys.error + 16 + errorLines * G.line);

  return {
    title,
    ...(note !== undefined ? { note } : {}),
    rails,
    width: x + G.padding,
    height: height + G.padding,
    chips,
    wires,
  };
}

/**
 * An all (or validateAll): the parts in a column, each by its name, the input split to each,
 * every part's two rails going straight into the chip gathering their values by name. It runs no
 * code of its own: it has no errors of its own.
 */
function allBoard(stage: Stage): Board {
  const parts = stage.parts ?? [];
  const validates = stage.kind === 'validateAll';
  const specs: Spec[] = parts.map((part, index) => ({
    id: `p${index}`,
    kind: 'part',
    title: part.name,
    subtitle: `part ${index + 1} of ${parts.length}`,
    ...(part.madeBy !== undefined ? { detail: part.madeBy, ...locatedIn(part) } : {}),
    inside: { pipeline: part },
    hub: 'value',
    writes: part.errors.length > 0 ? ['error'] : [],
    before: { value: [part.inputType], input: [], error: [] },
    after: { value: part.value, input: [], error: [...part.errors, ...(part.broken ? [BROKEN] : [])] },
    notes: plus(part.errors),
    facts: {
      takes: [part.inputType],
      gives: part.value,
      errors: [
        ...part.errors.map((name) => ({
          name,
          to: validates ? 'collected into Invalid' : 'leaves the all',
          toChip: false,
        })),
        // something broken is not a validation problem: it is never collected
        ...(part.broken ? [{ name: BROKEN, to: 'leaves the all', toChip: false }] : []),
      ],
    },
  }));
  const partsBreak = parts.some((part) => part.broken);
  const fromParts = unique(parts.flatMap((part) => part.errors));
  const collected = validates ? (fromParts.length > 0 ? ['Invalid'] : []) : fromParts;

  return columnBoard(
    stage,
    specs,
    { value: stage.value, input: [], error: [...collected, ...(partsBreak ? [BROKEN] : [])] },
    {
      title: 'by name',
      subtitle: 'the values together',
      names: parts.map((part) => part.name),
      gathered: validates ? 'collected → Invalid' : 'the first error',
      inputs: [],
      takes: parts.map((part) => ({ from: part.name, type: types(part.value) })),
      note: validates
        ? "Runs every part; when any fails, their errors are collected into one Invalid, by the part's name. When all succeed, it gives their values by name."
        : 'Runs the parts in order, stopping at the first error; it gives their values by name.',
    },
  );
}

/** How a column board's gathering chip and wires read. */
interface Column {
  title: string;
  subtitle: string;
  /** beside each value coming into the gathering chip (a part's name); none: no labels */
  names: string[];
  /** where the errors come together, beside the bus */
  gathered: string;
  /** on the input's wire to each chip of the column, by the chip (none for most) */
  inputs: (string | undefined)[];
  /** what the panel says the gathering chip takes, from each chip of the column */
  takes: { from: string; type: string }[];
  note: string;
}

/**
 * Chips in a column (an all's parts, a choose's choices), the input split to each, every chip's
 * two rails going straight into a chip gathering what they give: the values into a bus up to its
 * hub, the errors into a bus down to where they leave together.
 */
function columnBoard(stage: Stage, specs: Spec[], after: Carried, column: Column): Board {
  const rails: Rail[] = ['value', 'error'];

  // the chips in a column, the room under each for the labels of its error wire
  const notes = Math.max(0, ...specs.map((spec) => spec.notes.length));
  const gap = Math.max(56, 30 + notes * G.line);
  const ys: Record<Rail, number> = { value: G.head + G.first, input: 0, error: G.head + G.first + gap };
  const errorLines = Math.max(1, ...specs.map((spec) => spec.after.error.length));
  const input = place(
    inputSpec({ value: [stage.inputType], input: [], error: [] }, stage.inputType),
    rails,
    ys,
    G.padding,
    0,
  );
  const inputWidth = Math.max(
    shortened(stage.inputType).length * G.char,
    ...column.inputs.map((text) => (text === undefined ? 0 : text.length * G.char + 20)),
  );
  const columnX = input.x + input.width + Math.max(G.minGap, inputWidth + 40);
  const placed: Chip[] = [];
  for (const spec of specs) {
    const above = placed[placed.length - 1];
    placed.push(
      place(
        spec,
        rails,
        ys,
        columnX,
        above === undefined ? G.padding : above.y + above.height + 16 + errorLines * G.line,
      ),
    );
  }
  const columnWidth = Math.max(...placed.map((chip) => chip.width));
  const top = G.padding;
  const bottom = Math.max(...placed.map((chip) => chip.y + chip.height));
  input.y = Math.round((top + bottom) / 2 - input.height / 2);

  // the gathering chip, as tall as the column: a value pin and an error pin at each chip's rails,
  // so every wire into it is straight. Inside, the values run into a bus up to the hub, the
  // errors into a bus down to where they leave together.
  const gatherY = top;
  const valueYs = placed.map((chip) => chip.y - gatherY + ys.value);
  const errorYs = placed.map((chip) => chip.y - gatherY + ys.error);
  const valueOut = valueYs[0] ?? ys.value;
  const errorOut = errorYs[errorYs.length - 1] ?? ys.error;
  const valueBus = Math.round(Math.max(40, ...column.names.map((name) => name.length * G.char + 20)));
  const errorBus = valueBus + 26;
  const gatherWidth = Math.round(
    Math.max(
      G.minWidth,
      column.title.length * G.titleChar + 28,
      column.subtitle.length * G.subtitleChar + 24,
      errorBus + 14 + column.gathered.length * G.char + 16,
    ),
  );
  const gatherHeight = errorOut + G.bottom;
  const labelWidth = Math.max(
    0,
    ...specs
      .flatMap((spec) => [shortened(types(spec.after.value)).length, ...spec.after.error.map((e) => e.length)])
      .map((n) => n * G.char),
  );
  const gatherX = columnX + columnWidth + Math.max(G.minGap, labelWidth + 40);
  const hub = { x: valueBus, y: valueOut };
  const collector = { x: errorBus, y: errorOut };
  const gatherChip: Chip = {
    id: 'gather',
    kind: 'gather',
    title: column.title,
    subtitle: column.subtitle,
    x: gatherX,
    y: gatherY,
    width: gatherWidth,
    height: gatherHeight,
    pins: [
      ...specs.map((spec, index) => ({
        side: 'in' as const,
        rail: 'value' as const,
        at: { x: 0, y: valueYs[index] ?? 0 },
        carries: spec.after.value,
      })),
      ...specs.map((spec, index) => ({
        side: 'in' as const,
        rail: 'error' as const,
        at: { x: 0, y: errorYs[index] ?? 0 },
        carries: spec.after.error,
      })),
      { side: 'out', rail: 'value', at: { x: gatherWidth, y: valueOut }, carries: after.value },
      { side: 'out', rail: 'error', at: { x: gatherWidth, y: errorOut }, carries: after.error },
    ],
    lines: [
      // each value to the value bus, the bus up to the hub, the values out
      ...specs.map((spec, index) => ({
        from: { x: 0, y: valueYs[index] ?? 0 },
        to: { x: valueBus, y: valueYs[index] ?? 0 },
        rail: 'value' as const,
        carries: spec.after.value.length > 0,
      })),
      { from: { x: valueBus, y: valueYs[valueYs.length - 1] ?? valueOut }, to: hub, rail: 'value', carries: true },
      { from: hub, to: { x: gatherWidth, y: valueOut }, rail: 'value', carries: after.value.length > 0 },
      // each error to the error bus, the bus down to where they leave together
      ...specs.map((spec, index) => ({
        from: { x: 0, y: errorYs[index] ?? 0 },
        to: { x: errorBus, y: errorYs[index] ?? 0 },
        rail: 'error' as const,
        carries: spec.after.error.length > 0,
      })),
      { from: { x: errorBus, y: errorYs[0] ?? errorOut }, to: collector, rail: 'error', carries: true },
      { from: collector, to: { x: gatherWidth, y: errorOut }, rail: 'error', carries: after.error.length > 0 },
    ],
    hub,
    labels: [
      ...column.names.map((name, index) => ({
        at: { x: 8, y: (valueYs[index] ?? 0) - 6 },
        lines: [name],
        rail: 'value' as const,
        anchor: 'start' as const,
      })),
      { at: { x: errorBus + 10, y: errorOut - 8 }, lines: [column.gathered], rail: 'error', anchor: 'start' },
    ],
    facts: { takes: [], takesFrom: column.takes, gives: stage.value, errors: [] },
  };

  const outputYs: Record<Rail, number> = { value: valueOut, input: 0, error: errorOut };
  const output = place(
    outputSpec(after),
    rails,
    outputYs,
    gatherX +
      gatherWidth +
      Math.max(
        G.minGap,
        Math.max(...after.error.map((e) => e.length), shortened(types(after.value)).length) * G.char + 28,
      ),
    gatherY,
  );

  const wires: Wire[] = [];
  const wire = (
    rail: Rail,
    from: Chip,
    fromAt: Point,
    to: Chip,
    toAt: Point,
    carries: string[],
    label?: Label,
    bend?: number,
  ): void => {
    wires.push({
      id: `w${wires.length}`,
      rail,
      from: { chip: from.id, at: { x: from.x + fromAt.x, y: from.y + fromAt.y } },
      to: { chip: to.id, at: { x: to.x + toAt.x, y: to.y + toAt.y } },
      carries,
      ...(label ? { label } : {}),
      ...(bend === undefined ? {} : { bend }),
    });
  };
  // the input split like the gathering chip's bus: level to a trunk near the input, along it to
  // each chip's rail, level into the chip
  const trunk = input.x + input.width + 24;
  const pinOf = (chip: Chip, side: 'in' | 'out', rail: Rail, nth = 0): Point =>
    chip.pins.filter((pin) => pin.side === side && pin.rail === rail)[nth]?.at ?? { x: 0, y: 0 };

  for (const [index, chip] of placed.entries()) {
    const spec = specs[index];
    if (spec === undefined) {
      continue;
    }
    const said = column.inputs[index];
    const inAt = { x: chip.x, y: chip.y + ys.value };
    wire(
      'value',
      input,
      pinOf(input, 'out', 'value'),
      chip,
      pinOf(chip, 'in', 'value'),
      [stage.inputType],
      said === undefined
        ? undefined
        : { at: { x: inAt.x - 12, y: inAt.y - 7 }, lines: [said], rail: 'input', anchor: 'end' },
      trunk,
    );
    // straight: the gathering chip's pins are at the chip's rails
    const valueFrom = { x: chip.x + chip.width, y: chip.y + ys.value };
    wire(
      'value',
      chip,
      pinOf(chip, 'out', 'value'),
      gatherChip,
      pinOf(gatherChip, 'in', 'value', index),
      spec.after.value,
      railLabel('value', spec.after.value, { x: (valueFrom.x + gatherX) / 2, y: valueFrom.y }),
    );
    const errorFrom = { x: chip.x + chip.width, y: chip.y + ys.error };
    wire(
      'error',
      chip,
      pinOf(chip, 'out', 'error'),
      gatherChip,
      pinOf(gatherChip, 'in', 'error', index),
      spec.after.error,
      railLabel('error', spec.after.error, { x: (errorFrom.x + gatherX) / 2, y: errorFrom.y }),
    );
  }
  const valueFrom = { x: gatherChip.x + gatherChip.width, y: gatherChip.y + valueOut };
  const errorFrom = { x: gatherChip.x + gatherChip.width, y: gatherChip.y + errorOut };
  wire(
    'value',
    gatherChip,
    pinOf(gatherChip, 'out', 'value'),
    output,
    pinOf(output, 'in', 'value'),
    after.value,
    railLabel('value', after.value, { x: (valueFrom.x + output.x) / 2, y: valueFrom.y }),
  );
  wire(
    'error',
    gatherChip,
    pinOf(gatherChip, 'out', 'error'),
    output,
    pinOf(output, 'in', 'error'),
    after.error,
    railLabel('error', after.error, { x: (errorFrom.x + output.x) / 2, y: errorFrom.y }),
  );

  const chips = [input, ...placed, gatherChip, output];
  const lowest = Math.max(
    ...chips.map((chip) => chip.y + chip.height),
    ...wires.map((w) => (w.label ? w.label.at.y + w.label.lines.length * G.line : 0)),
  );

  return {
    title: stage.title,
    note: column.note,
    rails,
    width: output.x + output.width + G.padding,
    height: lowest + G.padding,
    chips,
    wires,
  };
}

/** A chip placed: its size, pins, the lines of its rails, its notes. */
function place(spec: Spec, rails: Rail[], ys: Record<Rail, number>, x: number, y: number): Chip {
  const noteWidth = Math.max(0, ...spec.notes.map((note) => note.length * G.char));
  const hubX = Math.round(Math.max(56, noteWidth + 22));
  const outputText = spec.kind === 'output' ? outputLines(spec.before) : null;
  const textWidth = outputText
    ? Math.max(
        ...Object.values(outputText)
          .flat()
          .map((line) => line.length * G.char),
      ) + 30
    : 0;
  const width = Math.round(
    Math.max(
      spec.kind === 'input' || spec.kind === 'output' ? 110 : G.minWidth,
      spec.title.length * G.titleChar + 28,
      (spec.subtitle.length + (spec.inside ? 8 : 0)) * G.subtitleChar + 24,
      spec.hub !== undefined && spec.kind !== 'output' ? hubX + 64 : 0,
      textWidth,
    ),
  );
  const lastRail = rails[rails.length - 1] ?? 'error';
  const errorLines = outputText ? outputText.error.length : 1;
  const height = Math.max(ys[lastRail] + G.bottom, ys.error + 8 + errorLines * G.line);

  const pins: Pin[] = [
    ...(spec.kind === 'input'
      ? []
      : rails.map((rail) => ({ side: 'in' as const, rail, at: { x: 0, y: ys[rail] }, carries: spec.before[rail] }))),
    ...(spec.kind === 'output'
      ? []
      : rails.map((rail) => ({
          side: 'out' as const,
          rail,
          at: { x: width, y: ys[rail] },
          carries: spec.after[rail],
        }))),
  ];
  const lines: Line[] = [];
  const labels: Label[] = [];
  let hub: Point | undefined;
  if (spec.kind === 'output' && outputText) {
    for (const rail of rails) {
      lines.push({
        from: { x: 0, y: ys[rail] },
        to: { x: 10, y: ys[rail] },
        rail,
        carries: spec.before[rail].length > 0,
      });
      const whole = rail === 'value' && spec.before.value.length > 0 ? types(spec.before.value) : undefined;
      labels.push({
        at: { x: 16, y: ys[rail] + 4 },
        lines: outputText[rail],
        rail,
        anchor: 'start',
        ...(whole !== undefined && whole !== outputText[rail][0] ? { full: whole } : {}),
      });
    }
  } else if (spec.kind === 'input') {
    for (const rail of rails) {
      lines.push({
        from: { x: width - 10, y: ys[rail] },
        to: { x: width, y: ys[rail] },
        rail,
        carries: spec.after[rail].length > 0,
      });
    }
  } else if (spec.hub !== undefined) {
    const hubRail = spec.hub;
    hub = { x: hubX, y: ys[hubRail] };
    for (const rail of rails) {
      const railY = ys[rail];
      if (rail === hubRail) {
        lines.push({ from: { x: 0, y: railY }, to: hub, rail, carries: spec.before[rail].length > 0 });
        if (spec.after[rail].length > 0) {
          lines.push({ from: hub, to: { x: width, y: railY }, rail, carries: true });
        }
      } else {
        lines.push({
          from: { x: 0, y: railY },
          to: { x: width, y: railY },
          rail,
          carries: spec.before[rail].length > 0,
        });
        if (spec.writes.includes(rail)) {
          lines.push({ from: hub, to: { x: width, y: railY }, rail, carries: true });
        }
      }
    }
    if (spec.notes.length > 0) {
      // the notes beside the hub, on the side of the next rail
      const below = rails.indexOf(hubRail) < rails.length - 1;
      labels.push({
        at: { x: 10, y: below ? hub.y + 17 : hub.y - 9 - (spec.notes.length - 1) * G.line },
        lines: spec.notes,
        // the notes are errors: what a chip adds, what a handler takes
        rail: 'error',
        anchor: 'start',
      });
    }
  }

  return {
    id: spec.id,
    kind: spec.kind,
    title: spec.title,
    subtitle: spec.subtitle,
    ...(spec.detail !== undefined ? { detail: spec.detail } : {}),
    ...(spec.where !== undefined ? { where: spec.where } : {}),
    x,
    y,
    width,
    height,
    pins,
    lines,
    // the hub is drawn where something switches: an error down, a recovered value up; a handler
    // always takes its errors off the rail there
    ...(hub && (spec.kind === 'handler' || spec.writes.length > 0) ? { hub } : {}),
    labels,
    facts: spec.facts,
    ...(spec.inside ? { inside: spec.inside } : {}),
  };
}

/** What a rail carries, as text beside it: a type above the value and input rails, errors below the error rail. */
function railLabel(rail: Rail, carries: string[], mid: Point): Label | undefined {
  if (carries.length === 0) {
    return undefined;
  }

  if (rail === 'error') {
    return { at: { x: mid.x, y: mid.y + 16 }, lines: carries, rail, anchor: 'middle' };
  }
  const text = typeText(types(carries));

  return {
    at: { x: mid.x, y: mid.y - 7 },
    ...text,
    lines: text.lines.map((line) => (rail === 'input' ? `${line}, not accepted` : line)),
    rail,
    anchor: 'middle',
  };
}

function inputSpec(carried: Carried, input: string): Spec {
  return {
    id: 'input',
    kind: 'input',
    title: 'Input',
    subtitle: shortened(input, 32),
    writes: [],
    before: nothing(),
    after: carried,
    notes: [],
    facts: { takes: [], gives: [input], errors: [] },
  };
}

/** What leaves the board: the value, and the errors left on the error rail (exceptions as BrokenPipe). */
function outputSpec(carried: Carried): Spec {
  return {
    id: 'output',
    kind: 'output',
    title: 'Output',
    subtitle: carried.error.length === 0 ? 'every error handled' : 'value or errors',
    writes: [],
    before: carried,
    after: nothing(),
    notes: [],
    facts: {
      takes: [],
      gives: carried.value,
      errors: carried.error.map((name) => ({ name, to: 'leaves the pipeline', toChip: false })),
    },
  };
}

/** What the output shows beside each rail. */
function outputLines(carried: Carried): Record<Rail, string[]> {
  return {
    value: [carried.value.length > 0 ? shortened(types(carried.value)) : 'no value'],
    input: [],
    error: carried.error.length > 0 ? carried.error : ['never ✓'],
  };
}

const plus = (errors: string[]): string[] => errors.map((name) => `+ ${name}`);

function insideOf(stage: Stage): { inside?: Inside } {
  switch (stage.kind) {
    case 'pipeline':
      return stage.pipeline ? { inside: { pipeline: stage.pipeline } } : {};
    case 'tee':
      return stage.pipeline
        ? {
            inside: {
              pipeline: stage.pipeline,
              note: 'A tee: the value comes in as its value, and goes on unchanged outside. A domain error it ends with goes on the error rail.',
            },
          }
        : {};
    case 'handler':
      return stage.pipeline
        ? {
            inside: {
              pipeline: stage.pipeline,
              note: `An error handler: the ${stage.pipeline.inputType} it takes comes in as its value. A value it ends with goes back on the value rail outside; a domain error (the one it took, kept) on the error rail.`,
            },
          }
        : {};
    case 'answering':
      return stage.pipeline
        ? {
            inside: {
              pipeline: stage.pipeline,
              note: `Its steps' questions are answered first by ${shortClass(stage.answers ?? '')}, made from the input; what it does not answer goes on to the run's answers.`,
            },
          }
        : {};
    case 'each':
    case 'validateEach':
      return stage.pipeline
        ? {
            inside: {
              pipeline: stage.pipeline,
              note:
                stage.kind === 'each'
                  ? 'Runs for every item of the list, stopping at the first item that fails.'
                  : "Runs for every item of the list; when any fails, the items' errors are collected into one Invalid.",
            },
          }
        : {};
    case 'choose':
    case 'all':
    case 'validateAll':
      return { inside: { construct: stage } };
    default:
      return {};
  }
}

/** What a stage is, in a few words; for a construct, what it holds. */
function subtitle(stage: Stage): string {
  const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
  switch (stage.kind) {
    case 'step':
      return 'step';
    case 'tee':
      return stage.pipeline
        ? `tee: pipeline, ${count(stage.pipeline.stages.length, 'stage')}; passes its value on`
        : 'tee: passes its value on';
    case 'handler':
      return stage.pipeline
        ? `error handler: pipeline, ${count(stage.pipeline.stages.length, 'stage')}`
        : 'error handler';
    case 'pipeline':
      return `pipeline: ${count(stage.pipeline?.stages.length ?? 0, 'stage')}`;
    case 'choose':
      return `the first of ${count(stage.choices?.length ?? 0, 'choice')} accepting it`;
    case 'all':
      return `${count(stage.parts?.length ?? 0, 'part')}, by name`;
    case 'validateAll':
      return `${count(stage.parts?.length ?? 0, 'part')}, errors collected`;
    case 'each':
      return 'for each item';
    case 'validateEach':
      return 'for each item, errors collected';
    case 'answering':
      // the chip's mark says it answers (⇄ answers): the subtitle stays short
      return `pipeline: ${count(stage.pipeline?.stages.length ?? 0, 'stage')}`;
  }
}

/** A class by its short name (a closure or a function as it is). */
function shortClass(name: string): string {
  return name.startsWith('closure ') ? name : (name.split('\\').pop() ?? name);
}
