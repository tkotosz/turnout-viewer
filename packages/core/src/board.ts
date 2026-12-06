import { type Combine, OUT, type Pipeline, type Stage } from './format.ts';

/**
 * A board: one level of a pipeline drawn as a railway. Every chip is a two-track function: the
 * value comes in on the top rail, errors on the bottom rail, and both leave on the right. A step
 * reads the value and can switch to the error rail; errors already there pass it by. A handler
 * reads the error rail and switches what it recovers back up to the value rail; the errors it
 * does not take pass it by. Each rail between two chips is labeled with what it carries there:
 * the value's type, and the errors so far.
 *
 * Inside a choose a third rail runs between them: the input a choice did not accept, going on to
 * the next one. Inside an all (or validateAll) the parts run side by side into the combining chip.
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
  /** the function combining the parts of an all */
  | 'combine';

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
}

/** What the panel says about a chip. */
export interface Facts {
  takes: string[];
  gives: string[];
  /** each error the chip gives, and where it goes */
  errors: { name: string; to: string }[];
  /** the error handlers an exception can leave the run from: itself, or ones it holds */
  escapes: string[];
}

/** What opens when a chip is stepped into. */
export type Inside = { pipeline: Pipeline; note?: string } | { construct: Stage };

export interface Chip {
  id: string;
  kind: ChipKind;
  title: string;
  subtitle: string;
  /** a class, or a closure with its file and line */
  detail?: string;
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
}

export interface Board {
  title: string;
  /** a line about how the board runs, for constructs */
  note?: string;
  rails: Rail[];
  width: number;
  height: number;
  chips: Chip[];
  wires: Wire[];
}

export const GEOMETRY = {
  /** the title bar */
  head: 42,
  /** from the title bar to the first rail */
  first: 24,
  /** from the last rail to the chip's bottom */
  bottom: 18,
  /** between two value pins of the combining chip */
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

/** The board of a pipeline: its stages in order on two rails. */
export function pipelineBoard(pipeline: Pipeline, note?: string): Board {
  const titles = new Map(pipeline.stages.map((stage) => [stage.id, stage.title]));
  const routes = new Map(pipeline.stages.map((stage) => [stage.id, stage.routes]));
  const where = (to: string | undefined): string =>
    to === undefined ? '—' : to === OUT ? 'leaves the pipeline' : (titles.get(to) ?? to);
  // an exception thrown in a stage: on to the first handler after it taking BrokenPipe
  const brokenTo = (index: number): string =>
    pipeline.stages
      .slice(index + 1)
      .find((s) => s.kind === 'handler' && (s.takes ?? []).some((t) => t === 'BrokenPipe' || t === 'DomainError'))
      ?.title ?? 'leaves the pipeline';
  const errorsOf = (stage: Stage, index: number): Facts['errors'] => [
    ...stage.errors.map((name) => ({ name, to: where(stage.routes[name]) })),
    ...(stage.breaks ? [{ name: BROKEN, to: brokenTo(index) }] : []),
  ];

  const specs: Spec[] = [inputSpec({ value: [pipeline.input], input: [], error: [] }, pipeline.input)];
  let carried: Carried = { value: [pipeline.input], input: [], error: [] };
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
      detail: stage.detail,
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
      specs.push({
        ...base,
        hub: 'error',
        writes: stage.value.length > 0 ? ['value'] : [],
        before,
        after: carried,
        notes: [
          ...(takes.length > 0 ? takes : ['nothing here']).map((name) => `takes ${name}`),
          ...plus([...stage.errors, ...(stage.breaks ? [BROKEN] : [])]),
        ],
        facts: {
          takes: stage.takes ?? [],
          gives: stage.value,
          errors: errorsOf(stage, index),
          escapes: escapesOf(stage),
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
          takes: [stage.input],
          gives: carried.value,
          errors: errorsOf(stage, index),
          escapes: escapesOf(stage),
        },
      });
    }
  }
  specs.push(outputSpec(carried, pipeline.escapes));

  return railway(pipeline.name, note, ['value', 'error'], specs);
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

/**
 * A choose: its input comes on the value rail, as any pipeline's. The first choice reads it there;
 * what a choice does not accept goes down to a middle rail, from which the next choice reads it and
 * switches what it gives up to the value rail.
 */
function chooseBoard(stage: Stage): Board {
  const choices = stage.choices ?? [];
  const start: Carried = { value: [stage.input], input: [], error: [] };
  const specs: Spec[] = [inputSpec(start, stage.input)];
  let carried = start;
  let broken = false;
  choices.forEach((choice, index) => {
    const before = carried;
    const last = index === choices.length - 1;
    const declines = choice.errors.includes('NotAccepted');
    const errors = [
      ...choice.errors.filter((name) => name !== 'NotAccepted'),
      ...(declines && last ? ['NoneAccepted'] : []),
    ];
    broken = broken || choice.broken;
    carried = {
      // the first choice's value replaces the input on the value rail; later ones join it
      value: index === 0 ? choice.value : unique([...before.value, ...choice.value]),
      input: declines && !last ? [stage.input] : [],
      error: [...unique([...before.error.filter((name) => name !== BROKEN), ...errors]), ...(broken ? [BROKEN] : [])],
    };
    specs.push({
      id: `c${index}`,
      kind: 'choice',
      title: choice.name,
      subtitle: `choice ${index + 1} of ${choices.length}`,
      inside: { pipeline: choice },
      hub: index === 0 ? 'value' : 'input',
      writes: [
        ...(index > 0 && choice.value.length > 0 ? ['value' as const] : []),
        ...(index === 0 && declines && !last ? ['input' as const] : []),
        ...(errors.length > 0 ? ['error' as const] : []),
      ],
      before,
      after: carried,
      notes: [...plus(errors), ...(declines && !last ? ['not accepted: on'] : [])],
      facts: {
        takes: [choice.input],
        gives: choice.value,
        errors: [
          ...(declines ? [{ name: 'NotAccepted', to: last ? 'leaves as NoneAccepted' : `the next choice` }] : []),
          ...errors.filter((name) => name !== 'NoneAccepted').map((name) => ({ name, to: 'leaves the choose' })),
          ...(choice.broken ? [{ name: BROKEN, to: 'leaves the choose' }] : []),
        ],
        escapes: choice.escapes,
      },
    });
  });
  specs.push(outputSpec(carried, unique(choices.flatMap((choice) => choice.escapes))));

  return railway(
    stage.title,
    'Tries each pipeline in order; the first that accepts the input gives the value. None accepting it: NoneAccepted.',
    ['value', 'input', 'error'],
    specs,
  );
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

/** An all (or validateAll): the parts side by side, their values into the combining chip. */
function allBoard(stage: Stage): Board {
  const parts = stage.parts ?? [];
  const combine: Combine = stage.combine ?? {
    title: 'combine',
    detail: '',
    value: stage.value,
    errors: [],
    breaks: true,
  };
  const validates = stage.kind === 'validateAll';
  const rails: Rail[] = ['value', 'error'];

  const partSpecs: Spec[] = parts.map((part, index) => ({
    id: `p${index}`,
    kind: 'part',
    title: part.name,
    subtitle: `part ${index + 1} of ${parts.length}`,
    inside: { pipeline: part },
    hub: 'value',
    writes: part.errors.length > 0 ? ['error'] : [],
    before: { value: [part.input], input: [], error: [] },
    after: { value: part.value, input: [], error: [...part.errors, ...(part.broken ? [BROKEN] : [])] },
    notes: plus(part.errors),
    facts: {
      takes: [part.input],
      gives: part.value,
      errors: [
        ...part.errors.map((name) => ({ name, to: validates ? 'collected into Invalid' : 'leaves the all' })),
        // something broken is not a validation problem: it is never collected
        ...(part.broken ? [{ name: BROKEN, to: 'leaves the all' }] : []),
      ],
      escapes: part.escapes,
    },
  }));
  const partsBreak = parts.some((part) => part.broken);
  const fromParts = unique(parts.flatMap((part) => part.errors));
  const collected = validates ? (fromParts.length > 0 ? ['Invalid'] : []) : fromParts;
  const after: Carried = {
    value: combine.value,
    input: [],
    error: [...unique([...collected, ...combine.errors]), ...(partsBreak || combine.breaks ? [BROKEN] : [])],
  };

  // the parts in a column
  const notes = Math.max(0, ...partSpecs.map((spec) => spec.notes.length), combine.errors.length);
  const gap = Math.max(56, 30 + notes * G.line);
  const ys: Record<Rail, number> = { value: G.head + G.first, input: 0, error: G.head + G.first + gap };
  const input = place(inputSpec({ value: [stage.input], input: [], error: [] }, stage.input), rails, ys, G.padding, 0);
  const partsX = input.x + input.width + Math.max(G.minGap, stage.input.length * G.char + 40);
  const placedParts = partSpecs.map((spec, index) =>
    place(spec, rails, ys, partsX, G.padding + index * (ys.error + G.bottom + 40)),
  );
  const partsWidth = Math.max(...placedParts.map((chip) => chip.width));
  const top = G.padding;
  const bottom = Math.max(...placedParts.map((chip) => chip.y + chip.height));
  input.y = Math.round((top + bottom) / 2 - input.height / 2);

  // the combining chip: a value pin per part, the error rail passing under them
  const valueYs = parts.map((_, index) => G.head + G.first + index * G.row);
  const combineErrorY = (valueYs[valueYs.length - 1] ?? G.head + G.first) + gap;
  const combineNotes = plus(combine.errors);
  const combineHub = Math.max(
    56,
    Math.max(0, ...combineNotes.map((n) => n.length * G.char)) + 22,
    ...parts.map((p) => (p.name.length + 2) * G.char + 24),
  );
  const combineWidth = Math.round(
    Math.max(
      G.minWidth,
      combine.title.length * G.titleChar + 28,
      'combines the values'.length * G.subtitleChar + 24,
      combineHub + 64,
    ),
  );
  const combineHeight = combineErrorY + G.bottom;
  const labelWidth = Math.max(
    0,
    ...parts.flatMap((part) => [types(part.value).length, ...part.errors.map((e) => e.length)]).map((n) => n * G.char),
  );
  const combineX = partsX + partsWidth + Math.max(G.minGap, labelWidth + 40);
  const combineY = Math.round((top + bottom) / 2 - combineHeight / 2);
  const valueY0 = valueYs[0] ?? G.head + G.first;
  const hub = { x: combineHub, y: valueY0 };
  const carriedErrors = [...collected, ...(partsBreak ? [BROKEN] : [])];
  const combineChip: Chip = {
    id: 'combine',
    kind: 'combine',
    title: combine.title,
    subtitle: 'combines the values',
    detail: combine.detail,
    x: combineX,
    y: combineY,
    width: combineWidth,
    height: combineHeight,
    pins: [
      ...parts.map((part, index) => ({
        side: 'in' as const,
        rail: 'value' as const,
        at: { x: 0, y: valueYs[index] ?? 0 },
        carries: part.value,
      })),
      { side: 'in', rail: 'error', at: { x: 0, y: combineErrorY }, carries: carriedErrors },
      { side: 'out', rail: 'value', at: { x: combineWidth, y: valueY0 }, carries: after.value },
      { side: 'out', rail: 'error', at: { x: combineWidth, y: combineErrorY }, carries: after.error },
    ],
    lines: [
      ...parts.map((part, index) => ({
        from: { x: 0, y: valueYs[index] ?? 0 },
        to: hub,
        rail: 'value' as const,
        carries: part.value.length > 0,
      })),
      { from: hub, to: { x: combineWidth, y: valueY0 }, rail: 'value', carries: after.value.length > 0 },
      { from: { x: 0, y: combineErrorY }, to: { x: combineWidth, y: combineErrorY }, rail: 'error', carries: true },
      ...(combine.errors.length > 0
        ? [{ from: hub, to: { x: combineWidth, y: combineErrorY }, rail: 'error' as const, carries: true }]
        : []),
    ],
    hub,
    labels: [
      ...parts.map((part, index) => ({
        at: { x: 8, y: (valueYs[index] ?? 0) - 6 },
        lines: [part.name],
        rail: 'value' as const,
        anchor: 'start' as const,
      })),
      ...(combineNotes.length > 0
        ? [
            {
              at: { x: 10, y: combineErrorY - 10 - (combineNotes.length - 1) * G.line },
              lines: combineNotes,
              rail: 'error' as const,
              anchor: 'start' as const,
            },
          ]
        : []),
    ],
    facts: {
      takes: parts.map((part) => `${part.name}: ${types(part.value)}`),
      gives: combine.value,
      errors: [
        ...combine.errors.map((name) => ({ name, to: 'leaves the all' })),
        ...(combine.breaks ? [{ name: BROKEN, to: 'leaves the all' }] : []),
      ],
      escapes: [],
    },
  };

  const outputYs: Record<Rail, number> = { value: valueY0, input: 0, error: combineErrorY };
  const output = place(
    outputSpec(after, unique(parts.flatMap((part) => part.escapes))),
    rails,
    outputYs,
    combineX +
      combineWidth +
      Math.max(G.minGap, Math.max(...after.error.map((e) => e.length), types(after.value).length) * G.char + 28),
    combineY,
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
  ): void => {
    wires.push({
      id: `w${wires.length}`,
      rail,
      from: { chip: from.id, at: { x: from.x + fromAt.x, y: from.y + fromAt.y } },
      to: { chip: to.id, at: { x: to.x + toAt.x, y: to.y + toAt.y } },
      carries,
      ...(label ? { label } : {}),
    });
  };
  const pinOf = (chip: Chip, side: 'in' | 'out', rail: Rail, nth = 0): Point =>
    chip.pins.filter((pin) => pin.side === side && pin.rail === rail)[nth]?.at ?? { x: 0, y: 0 };

  for (const [index, part] of placedParts.entries()) {
    const spec = partSpecs[index];
    if (spec === undefined) {
      continue;
    }
    wire('value', input, pinOf(input, 'out', 'value'), part, pinOf(part, 'in', 'value'), [stage.input]);
    wire(
      'value',
      part,
      pinOf(part, 'out', 'value'),
      combineChip,
      pinOf(combineChip, 'in', 'value', index),
      spec.after.value,
      {
        at: { x: part.x + part.width + 12, y: part.y + ys.value - 7 },
        lines: [types(spec.after.value)],
        rail: 'value',
        anchor: 'start',
      },
    );
    const errorFrom = { x: part.x + part.width, y: part.y + ys.error };
    wire('error', part, pinOf(part, 'out', 'error'), combineChip, pinOf(combineChip, 'in', 'error'), spec.after.error, {
      at: { x: errorFrom.x + 12, y: errorFrom.y + 15 },
      lines: spec.after.error,
      rail: 'error',
      anchor: 'start',
    });
  }
  const valueFrom = { x: combineChip.x + combineChip.width, y: combineChip.y + valueY0 };
  const errorFrom = { x: combineChip.x + combineChip.width, y: combineChip.y + combineErrorY };
  wire(
    'value',
    combineChip,
    pinOf(combineChip, 'out', 'value'),
    output,
    pinOf(output, 'in', 'value'),
    after.value,
    railLabel('value', after.value, { x: (valueFrom.x + output.x) / 2, y: valueFrom.y }),
  );
  wire(
    'error',
    combineChip,
    pinOf(combineChip, 'out', 'error'),
    output,
    pinOf(output, 'in', 'error'),
    after.error,
    railLabel('error', after.error, { x: (errorFrom.x + output.x) / 2, y: errorFrom.y }),
  );

  const chips = [input, ...placedParts, combineChip, output];
  const lowest = Math.max(
    ...chips.map((chip) => chip.y + chip.height),
    ...wires.map((w) => (w.label ? w.label.at.y + w.label.lines.length * G.line : 0)),
  );

  return {
    title: stage.title,
    note: validates
      ? 'Runs every part; when any fails, their errors are collected into one Invalid. When all succeed, the values are combined.'
      : 'Runs the parts in order, stopping at the first error; their values are combined.',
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
  const outputText = spec.kind === 'output' ? outputLines(spec.before, spec.facts.escapes) : null;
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
      // room for the "may throw" badge beside the title
      spec.title.length * G.titleChar + 28 + (spec.kind !== 'output' && spec.facts.escapes.length > 0 ? 70 : 0),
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
      labels.push({ at: { x: 16, y: ys[rail] + 4 }, lines: outputText[rail], rail, anchor: 'start' });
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
        rail: spec.kind === 'handler' ? 'error' : below ? (rails[rails.indexOf(hubRail) + 1] ?? 'error') : 'error',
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
    x,
    y,
    width,
    height,
    pins,
    lines,
    ...(hub ? { hub } : {}),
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

  return rail === 'error'
    ? { at: { x: mid.x, y: mid.y + 16 }, lines: carries, rail, anchor: 'middle' }
    : {
        at: { x: mid.x, y: mid.y - 7 },
        lines: [rail === 'input' ? `${types(carries)}, not accepted` : types(carries)],
        rail,
        anchor: 'middle',
      };
}

function inputSpec(carried: Carried, input: string): Spec {
  return {
    id: 'input',
    kind: 'input',
    title: 'Input',
    subtitle: input,
    writes: [],
    before: nothing(),
    after: carried,
    notes: [],
    facts: { takes: [], gives: [input], errors: [], escapes: [] },
  };
}

/**
 * What leaves the board: the value, the errors left on the error rail, and (the handlers it may
 * leave from) whether an exception can leave the run. `never ✓` only when neither can.
 */
function outputSpec(carried: Carried, escapes: string[]): Spec {
  return {
    id: 'output',
    kind: 'output',
    title: 'Output',
    subtitle:
      carried.error.length > 0
        ? 'value or errors'
        : escapes.length > 0
          ? 'no error values; may throw'
          : 'every error handled',
    writes: [],
    before: carried,
    after: nothing(),
    notes: [],
    facts: {
      takes: [],
      gives: carried.value,
      errors: carried.error.map((name) => ({ name, to: 'leaves the pipeline' })),
      escapes,
    },
  };
}

/** What the output shows beside each rail. */
function outputLines(carried: Carried, escapes: string[]): Record<Rail, string[]> {
  return {
    value: [carried.value.length > 0 ? types(carried.value) : 'no value'],
    input: [],
    error: [
      ...(carried.error.length > 0 ? carried.error : escapes.length > 0 ? ['no error values'] : ['never ✓']),
      ...(escapes.length > 0 ? [`may throw (${escapes.length})`] : []),
    ],
  };
}

const plus = (errors: string[]): string[] => errors.map((name) => `+ ${name}`);

/** The error handlers an exception can leave the run from: a plain handler itself, or ones it holds. */
function escapesOf(stage: Stage): string[] {
  if (stage.kind === 'handler' && stage.pipeline === undefined) {
    return stage.escapes ? [stage.title] : [];
  }
  const held = [...(stage.pipeline ? [stage.pipeline] : []), ...(stage.choices ?? []), ...(stage.parts ?? [])];

  return unique(held.flatMap((pipeline) => pipeline.escapes));
}

function insideOf(stage: Stage): { inside?: Inside } {
  switch (stage.kind) {
    case 'pipeline':
      return stage.pipeline ? { inside: { pipeline: stage.pipeline } } : {};
    case 'handler':
      return stage.pipeline
        ? {
            inside: {
              pipeline: stage.pipeline,
              note: `An error handler: the ${stage.pipeline.input} it takes comes in as its value. What it gives goes back on the value rail outside.`,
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
      return 'tee: passes its value on';
    case 'handler':
      return stage.pipeline
        ? `error handler: pipeline, ${count(stage.pipeline.stages.length, 'stage')}`
        : 'error handler';
    case 'pipeline':
      return `pipeline: ${count(stage.pipeline?.stages.length ?? 0, 'stage')}`;
    case 'choose':
      return `the first of ${count(stage.choices?.length ?? 0, 'choice')} accepting it`;
    case 'all':
      return `${count(stage.parts?.length ?? 0, 'part')}, combined`;
    case 'validateAll':
      return `${count(stage.parts?.length ?? 0, 'part')}, errors collected`;
    case 'each':
      return 'for each item';
    case 'validateEach':
      return 'for each item, errors collected';
  }
}
