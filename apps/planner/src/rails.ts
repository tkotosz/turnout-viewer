import { OUT, type Pipeline, type Stage } from '@turnout-viewer/core';
import {
  type ClassInfo,
  type Draft,
  type DraftStage,
  type NewComponent,
  type Palette,
  type Part,
  shortTypes,
} from './draft.ts';

/**
 * The rails of a plan worked out in the browser, as stages are added: what each rail carries (the
 * value's type, the errors so far), where each error goes, and the plan as a pipeline's document
 * (`turnout.pipeline/1`'s shape, short names) for the board to draw. It works as the library's
 * export does on a pipeline: a step's value replaces the value, its errors join the error rail; a
 * handler takes the errors its input names (a class, a parent of it, an interface it implements;
 * `DomainError` takes all) and its value joins the value. It guides: PHPStan has the last word.
 */

export const DOMAIN_ERROR = 'Turnout\\Pipeline\\DomainError';
export const BROKEN_PIPE = 'Turnout\\Pipeline\\BrokenPipe';
export const NOT_ACCEPTED = 'Turnout\\Pipeline\\NotAccepted';
export const NONE_ACCEPTED = 'Turnout\\Pipeline\\NoneAccepted';
export const INVALID = 'Turnout\\Pipeline\\Invalid';

export interface Planned {
  /** the plan as a pipeline's document: what the board draws */
  pipeline: Pipeline;
  /** what is wrong on a stage, by its id: a step not taking the rail's value, a class not known */
  marks: Map<string, string[]>;
  /** what the pipeline gives (full names) */
  value: string[];
  /** the errors that leave it, BrokenPipe last when one can (full names) */
  errors: string[];
}

/** What a stage takes and gives, as the rails need it (full names). */
interface Described {
  stage: Stage;
  inputType: string;
  value: string[];
  errors: string[];
  /** a handler: the classes it takes */
  takes?: string[];
}

interface Context {
  palette: Palette;
  components: NewComponent[];
  marks: Map<string, string[]>;
}

/** The plan's rails, and the plan as a document for the board. */
export function planned(draft: Draft, palette: Palette): Planned {
  const context: Context = { palette, components: draft.components, marks: new Map() };
  const worked = railsOf(draft.name, draft.inputType, draft.stages, context);

  return {
    pipeline: worked.pipeline,
    marks: context.marks,
    value: worked.value,
    errors: [...worked.errors, ...(worked.broken ? [BROKEN_PIPE] : [])],
  };
}

interface Worked {
  pipeline: Pipeline;
  value: string[];
  /** the domain errors that leave it (no BrokenPipe) */
  errors: string[];
  broken: boolean;
}

function railsOf(name: string, inputType: string, stages: DraftStage[], context: Context): Worked {
  let value = parts(inputType);
  // each error on the error rail: the index of the stage that gave it
  let open: [number, string][] = [];
  let broken = false;
  let throws: string | null = null;
  const done: Stage[] = [];
  for (const stage of stages) {
    const described = describe(stage, value, context);
    if (stage.kind !== 'handler' && !accepts(described.inputType, value, context.palette.classes)) {
      mark(
        context,
        stage.id,
        `takes ${shortTypes(described.inputType)}, but the rail carries ${shortTypes(union(value))}`,
      );
    }
    if (stage.kind === 'tee') {
      described.value = value;
      described.stage.value = value.map(shortTypes);
    }
    const index = done.length;
    if (stage.kind === 'handler') {
      const taken = described.takes ?? [];
      const still: [number, string][] = [];
      let took = false;
      for (const [from, error] of open) {
        if (takes(taken, error, context.palette.classes)) {
          const routes = done[from]?.routes;
          if (routes !== undefined) {
            routes[shortTypes(error)] = stage.id;
          }
          took = true;
        } else {
          still.push([from, error]);
        }
      }
      const takesBroken = takes(taken, BROKEN_PIPE, context.palette.classes);
      if (!took && !(broken && takesBroken)) {
        mark(context, stage.id, `no error on the rail here is one it takes (${shortTypes(union(taken))})`);
      }
      open = still;
      if (throws === null && taken.includes(BROKEN_PIPE)) {
        throws = stage.id;
      }
      if (takesBroken) {
        broken = false;
      }
      value = distinct([...value, ...described.value]);
    } else {
      value = described.value;
    }
    broken = broken || described.stage.breaks;
    done.push(described.stage);
    open = [...open, ...described.errors.map((error): [number, string] => [index, error])];
  }
  const left: string[] = [];
  for (const [from, error] of open) {
    const routes = done[from]?.routes;
    if (routes !== undefined) {
      routes[shortTypes(error)] = OUT;
    }
    left.push(error);
  }
  const errors = distinct(left);

  return {
    pipeline: {
      name,
      inputType: shortTypes(inputType),
      value: value.map(shortTypes),
      errors: errors.map(shortTypes),
      throws,
      broken,
      stages: done,
    },
    value,
    errors,
    broken,
  };
}

/** What a stage takes and gives: its component's types, or a construct's worked out from its parts. */
function describe(stage: DraftStage, rail: string[], context: Context): Described {
  const titled = (title: string, detail: string): Pick<Stage, 'id' | 'title' | 'detail' | 'routes'> => ({
    id: stage.id,
    title: stage.name ?? title,
    detail,
    routes: {},
  });
  if (stage.class !== undefined) {
    const component = componentOf(stage.class, context);
    if (component === null) {
      mark(context, stage.id, `no class ${stage.class} in the project, nor among this plan's new ones`);
    }
    const found = component ?? { inputType: 'mixed', value: ['mixed'], errors: [], breaks: true, templates: [] };
    const bound = bind(found.templates, found.inputType, rail);
    const value = found.value.map(bound);
    const errors = found.errors.map(bound);
    const handler = stage.kind === 'handler';
    const where =
      component !== null && 'file' in component && component.file !== undefined
        ? { file: component.file, ...(component.line !== undefined ? { line: component.line } : {}) }
        : {};

    return {
      stage: {
        ...titled(shortTypes(stage.class), stage.class),
        ...where,
        kind: stage.kind === 'pipeline' ? 'pipeline' : stage.kind,
        inputType: shortTypes(bound(found.inputType)),
        value: value.map(shortTypes),
        errors: errors.map(shortTypes),
        breaks: found.breaks,
        ...(handler ? { takes: classesIn(found.inputType, context).map(shortTypes) } : {}),
        ...(component !== null && 'effects' in component && component.effects !== undefined
          ? { effects: component.effects.map(shortTypes) }
          : {}),
      },
      inputType: bound(found.inputType),
      value,
      errors,
      ...(handler ? { takes: classesIn(found.inputType, context) } : {}),
    };
  }
  const held = (stage.parts ?? []).map((part: Part) => ({
    part,
    worked: railsOf(part.name, part.inputType, part.stages, context),
  }));
  for (const { part } of held) {
    const takes = stage.kind === 'each' || stage.kind === 'validateEach' ? itemsOf(rail) : rail;
    if (!accepts(part.inputType, takes, context.palette.classes)) {
      mark(
        context,
        stage.id,
        `${part.name} takes ${shortTypes(part.inputType)}, but ${stage.kind === 'each' || stage.kind === 'validateEach' ? 'the items are' : 'the rail carries'} ${shortTypes(union(takes))}`,
      );
    }
  }
  const values = distinct(held.flatMap(({ worked }) => worked.value));
  const errors = distinct(held.flatMap(({ worked }) => worked.errors));
  const broken = held.some(({ worked }) => worked.broken);
  const first = held[0]?.worked;
  const pipelines = held.map(({ worked }) => worked.pipeline);
  const construct = (
    kind: Stage['kind'],
    inputType: string,
    value: string[],
    gives: string[],
    breaks: boolean,
    holds: Partial<Stage>,
  ): Described => ({
    stage: {
      ...titled(kind, `Pipeline::${kind}()`),
      kind,
      inputType: shortTypes(inputType),
      value: value.map(shortTypes),
      errors: gives.map(shortTypes),
      breaks,
      ...holds,
    },
    inputType,
    value,
    errors: gives,
  });
  const invalid = (from: string[]): string[] => (from.length > 0 ? [`${INVALID}<${union(from)}>`] : []);
  switch (stage.kind) {
    case 'choose':
      return construct(
        'choose',
        union(rail),
        values,
        [...errors.filter((error) => error !== NOT_ACCEPTED), NONE_ACCEPTED],
        broken,
        { choices: pipelines },
      );
    case 'all':
    case 'validateAll': {
      const shape = `array{${held.map(({ part, worked }) => `${part.name}: ${union(worked.value)}`).join(', ')}}`;
      const into = stage.into !== undefined && stage.into !== '' ? stage.into : null;

      return construct(
        stage.kind,
        union(rail),
        [into ?? shape],
        stage.kind === 'all' ? errors : invalid(errors),
        broken || into !== null,
        { parts: pipelines },
      );
    }
    case 'each':
    case 'validateEach':
      return construct(
        stage.kind,
        `iterable<${held[0]?.part.inputType ?? 'mixed'}>`,
        [`list<${union(first?.value ?? [])}>`],
        stage.kind === 'each' ? errors : invalid(errors),
        stage.kind === 'each' ? broken : true,
        pipelines[0] === undefined ? {} : { pipeline: pipelines[0] },
      );
    case 'tee':
      return construct(
        'tee',
        union(rail),
        rail,
        errors,
        broken,
        pipelines[0] === undefined ? {} : { pipeline: pipelines[0] },
      );
    default:
      mark(context, stage.id, `a ${stage.kind} names a class`);

      return construct(stage.kind, 'mixed', ['mixed'], [], true, {});
  }
}

/** A class of the palette, or one of the plan's new components, as the rails need it. */
function componentOf(
  name: string,
  context: Context,
): {
  inputType: string;
  value: string[];
  errors: string[];
  breaks: boolean;
  templates: string[];
  file?: string;
  line?: number;
  effects?: string[];
} | null {
  const found = context.palette.components.find((component) => component.class === name);
  if (found !== undefined) {
    return { ...found, templates: found.templates ?? [] };
  }
  const made = context.components.find((component) => component.class === name);

  return made === undefined
    ? null
    : {
        inputType: made.inputType,
        value: made.kind === 'tee' ? [] : made.value,
        errors: made.errors,
        breaks: !made.noThrow,
        templates: [],
      };
}

/**
 * A component's template types bound: one taking `T` takes the rail's value, and gives it where
 * it gives `T`; any other template stays `mixed`.
 */
function bind(templates: string[], inputType: string, rail: string[]): (type: string) => string {
  if (templates.length === 0) {
    return (type) => type;
  }
  const bound = new Map(templates.map((name) => [name, name === inputType.trim() ? union(rail) : 'mixed']));

  return (type) => type.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (name) => bound.get(name) ?? name);
}

function mark(context: Context, id: string, problem: string): void {
  context.marks.set(id, [...(context.marks.get(id) ?? []), problem]);
}

const distinct = (names: string[]): string[] => [...new Set(names)];

/** Types as written in PHP: a union; nothing is `never`. */
export function union(names: string[]): string {
  return names.length > 0 ? names.join('|') : 'never';
}

/** The parts of a union at its top level (`Invalid<A|B>|C`: two), `?X` as `X` and `null`. */
export function parts(type: string): string[] {
  const found: string[] = [];
  let part = '';
  let depth = 0;
  for (const char of `${type}|`) {
    depth += '<{('.includes(char) ? 1 : '>})'.includes(char) ? -1 : 0;
    if (char === '|' && depth === 0) {
      const trimmed = part.trim().replace(/^\\/, '');
      if (trimmed.startsWith('?')) {
        found.push(trimmed.slice(1).replace(/^\\/, ''), 'null');
      } else if (trimmed !== '') {
        found.push(trimmed);
      }
      part = '';
    } else {
      part += char;
    }
  }

  return distinct(found);
}

/** A type's class or type without its arguments: `Invalid<A>` is `Invalid`, `list<A>` is `list`. */
export function base(part: string): string {
  const at = part.search(/[<{]/);

  return (at < 0 ? part : part.slice(0, at)).trim();
}

/** The classes a type names at its top level (a handler's input: the errors it takes). */
function classesIn(type: string, context: Context): string[] {
  return parts(type)
    .map(base)
    .filter((name) => Object.hasOwn(context.palette.classes, name));
}

/** Whether a class is another, or extends or implements it. */
export function isA(name: string, parent: string, classes: Record<string, ClassInfo>): boolean {
  return name === parent || (classes[name]?.ancestors.includes(parent) ?? false);
}

/** Whether a handler taking these classes takes an error (none, or DomainError: every error). */
export function takes(taken: string[], error: string, classes: Record<string, ClassInfo>): boolean {
  return taken.length === 0 || taken.includes(DOMAIN_ERROR) || taken.some((name) => isA(base(error), name, classes));
}

const ARRAYS = ['array', 'list', 'non-empty-list', 'non-empty-array'];

/**
 * Whether a type a step takes takes every value the rail carries: the same type, a parent class
 * or interface of it, a union holding it, `mixed`; an array or list for `array`, any of those for
 * `iterable`, an int for `float`, a class for `object`. Arguments of generic types are not
 * compared: PHPStan does that.
 */
export function accepts(inputType: string, rail: string[], classes: Record<string, ClassInfo>): boolean {
  const takes = parts(inputType);
  if (takes.includes('mixed') || rail.length === 0) {
    return true;
  }

  return rail.every((value) =>
    takes.some((taken) => {
      const [is, wants] = [base(value), base(taken)];
      if (value === taken || is === wants) {
        return true;
      }
      if (Object.hasOwn(classes, is)) {
        return wants === 'object' || isA(is, wants, classes);
      }
      const isArray = ARRAYS.includes(is) || value.startsWith('array{');

      return (
        (isArray && wants === 'array') ||
        ((isArray || is === 'iterable') && wants === 'iterable') ||
        (is === 'int' && wants === 'float') ||
        (is.endsWith('-string') && wants === 'string') ||
        (is.endsWith('-int') && wants === 'int')
      );
    }),
  );
}

/** What an each takes for each item of the rail's value: `X` of a `list<X>` (or `iterable<X>`, `array<K, X>`). */
export function itemsOf(rail: string[]): string[] {
  return distinct(
    rail.map((value) => {
      const match = /^(?:list|non-empty-list|iterable|array|non-empty-array)<(.+)>$/.exec(value);
      if (match === null) {
        return 'mixed';
      }
      // array<K, V>: the value is the last argument
      let depth = 0;
      let at = -1;
      const inner = match[1] ?? '';
      for (const [index, char] of [...inner].entries()) {
        depth += '<{('.includes(char) ? 1 : '>})'.includes(char) ? -1 : 0;
        if (char === ',' && depth === 0) {
          at = index;
        }
      }

      return inner.slice(at + 1).trim();
    }),
  );
}
