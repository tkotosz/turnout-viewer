/**
 * A plan on the board, before it is code: the planner's own format, kept as a draft (JSON, in the
 * project's `var/planner/`) and sent to be generated. Types are as written in PHP, classes by
 * their full names (the board shows them short).
 */

/** A class the project has, as the planner's server found it by scanning. */
export interface PaletteComponent {
  class: string;
  /** `pipeline`: a class making one (its `__invoke()` takes nothing), placed as a nested pipeline */
  kind: 'component' | 'pipeline';
  title: string;
  /** its namespace, the project's own prefix left out (`Application\PlaceOrder\Component`) */
  group: string;
  file?: string;
  line?: number;
  inputType: string;
  value: string[];
  errors: string[];
  /** whether a BrokenPipe can come out of it (not marked NoThrow) */
  breaks: boolean;
  effects?: string[];
  templates?: string[];
}

/** A class named in the project's types: what it extends and implements. */
export interface ClassInfo {
  short: string;
  kind: 'class' | 'interface' | 'enum';
  ancestors: string[];
  /** a domain error */
  error: boolean;
  /** found in the project's own namespaces */
  project: boolean;
}

export interface Palette {
  components: PaletteComponent[];
  classes: Record<string, ClassInfo>;
  skipped: { class: string; reason: string }[];
}

export type ComponentKind = 'step' | 'tee' | 'handler';

/** A component the plan adds: its class is written by Generate. */
export interface NewComponent {
  class: string;
  kind: ComponentKind;
  inputType: string;
  value: string[];
  errors: string[];
  noThrow: boolean;
}

export type TypeKind = 'data' | 'error';

/** A field of a new type: its name (`$name`, without the `$`) and its type. */
export interface Field {
  name: string;
  type: string;
}

/** A type the plan adds, a data class or a domain error: its class is written by Generate. */
export interface NewType {
  class: string;
  kind: TypeKind;
  fields: Field[];
}

export type StageKind =
  'step' | 'tee' | 'handler' | 'pipeline' | 'choose' | 'all' | 'validateAll' | 'each' | 'validateEach';

/** The constructs: stages holding pipelines of their own (a tee may hold one too). */
export const CONSTRUCTS = ['choose', 'all', 'validateAll', 'each', 'validateEach', 'tee'] as const;
export type Construct = (typeof CONSTRUCTS)[number];

export interface DraftStage {
  /** unique in the draft: the board's chip id */
  id: string;
  kind: StageKind;
  /** a step, tee or handler: the component's class; a nested pipeline: the class making it */
  class?: string;
  /** the name it is given (`pipe($step, 'Name')`) */
  name?: string;
  /** a construct's pipelines (a choose's choices, an all's parts by name, an each's one) */
  parts?: Part[];
  /** an all or validateAll: the class their values are made into */
  into?: string;
}

/** A pipeline a construct holds: `Pipeline::for(<inputType>, '<name>')` and its stages. */
export interface Part {
  name: string;
  inputType: string;
  stages: DraftStage[];
}

export interface Draft {
  /** the pipeline's name (`Pipeline::for(…, '<name>')`) */
  name: string;
  /** the class making it, by its full name */
  class: string;
  inputType: string;
  stages: DraftStage[];
  components: NewComponent[];
  /** the new types it defines, each written by Generate */
  types?: NewType[];
  /** whether Generate writes its test stubs too (a use case's feature and context, unit tests) */
  tests?: boolean;
}

/**
 * Where on the draft a board is: the stages opened from the top, each with the pipeline it holds
 * (a construct's part, by its index), or none for a choose's or an all's own board.
 */
export interface Level {
  stage: string;
  part?: number;
}

/** A name made a draft's file name: `Place order` is `place-order`. */
export function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'plan'
  );
}

/** An id no stage of the draft has yet. */
export function nextId(draft: Draft): string {
  let most = 0;
  const walk = (stages: DraftStage[]): void => {
    for (const stage of stages) {
      most = Math.max(most, Number(stage.id.replace(/^s/, '')) || 0);
      (stage.parts ?? []).forEach((part) => walk(part.stages));
    }
  };
  walk(draft.stages);

  return `s${most + 1}`;
}

/** The pipeline a level path leads to: the draft's own, or a construct's part; null at a construct's own board. */
export function pipelineAt(draft: Draft, path: Level[]): { inputType: string; stages: DraftStage[] } | null {
  let pipeline: { inputType: string; stages: DraftStage[] } = draft;
  for (const level of path) {
    const stage = pipeline.stages.find((s) => s.id === level.stage);
    if (stage === undefined) {
      return null;
    }
    const part = level.part === undefined ? undefined : stage.parts?.[level.part];
    if (part === undefined) {
      return null;
    }
    pipeline = part;
  }

  return pipeline;
}

/** The stage a level path ends at (a construct whose own board is shown), or null. */
export function stageAt(draft: Draft, path: Level[]): DraftStage | null {
  const last = path[path.length - 1];
  const parent = last === undefined ? null : pipelineAt(draft, path.slice(0, -1));

  return parent?.stages.find((stage) => stage.id === last?.stage) ?? null;
}

/** The draft with the stages of the pipeline at a path changed. */
export function withStages(draft: Draft, path: Level[], change: (stages: DraftStage[]) => DraftStage[]): Draft {
  const [level, ...rest] = path;
  if (level === undefined) {
    return { ...draft, stages: change(draft.stages) };
  }
  const inPart = (part: Part): Part => {
    const shadow = withStages({ ...draft, stages: part.stages }, rest, change);

    return { ...part, stages: shadow.stages };
  };

  return {
    ...draft,
    stages: draft.stages.map((stage) =>
      stage.id === level.stage && level.part !== undefined
        ? { ...stage, parts: (stage.parts ?? []).map((part, index) => (index === level.part ? inPart(part) : part)) }
        : stage,
    ),
  };
}

/** The draft with one stage of the pipeline at a path changed. */
export function withStage(draft: Draft, path: Level[], id: string, change: (stage: DraftStage) => DraftStage): Draft {
  return withStages(draft, path, (stages) => stages.map((stage) => (stage.id === id ? change(stage) : stage)));
}

/** A stage put in after another (null: at the start; undefined: at the end). */
export function inserted(stages: DraftStage[], stage: DraftStage, after: string | null | undefined): DraftStage[] {
  if (after === undefined) {
    return [...stages, stage];
  }
  const at = after === null ? 0 : stages.findIndex((s) => s.id === after) + 1;

  return [...stages.slice(0, at), stage, ...stages.slice(at)];
}

/** A stage moved one place earlier (-1) or later (1). */
export function moved(stages: DraftStage[], id: string, by: -1 | 1): DraftStage[] {
  const from = stages.findIndex((s) => s.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= stages.length) {
    return stages;
  }
  const result = [...stages];
  const [stage] = result.splice(from, 1);

  return stage === undefined ? stages : [...result.slice(0, to), stage, ...result.slice(to)];
}

/** Every class the draft's stages name, nested ones too. */
export function classesNamed(draft: Draft): string[] {
  const named = new Set<string>();
  const walk = (stages: DraftStage[]): void => {
    for (const stage of stages) {
      if (stage.class !== undefined) {
        named.add(stage.class);
      }
      (stage.parts ?? []).forEach((part) => walk(part.stages));
    }
  };
  walk(draft.stages);

  return [...named];
}

/** A class's short name: `Shop\Domain\Order` is `Order`. */
export function shortName(name: string): string {
  return name.slice(name.lastIndexOf('\\') + 1);
}

/** A class's namespace: `Shop\Domain\Order` is `Shop\Domain`. */
export function namespaceOf(name: string): string {
  const at = name.lastIndexOf('\\');

  return at < 0 ? '' : name.slice(0, at);
}

/** Every class named in a type written with short names: `list<Shop\Domain\Order>` is `list<Order>`. */
export function shortTypes(type: string): string {
  return type.replace(/\\?(?:[A-Za-z_][A-Za-z0-9_]*\\)+([A-Za-z_][A-Za-z0-9_]*)/g, '$1');
}

/**
 * The file a class is written in by the project's namespaces (autoload.psr-4), relative to the
 * project; null outside them. As the server finds it.
 */
export function fileOf(name: string, namespaces: Record<string, string[]>): string | null {
  const prefix = Object.keys(namespaces)
    .filter((p) => name.startsWith(p))
    .sort((a, b) => b.length - a.length)[0];
  if (prefix === undefined) {
    return null;
  }
  const folder = namespaces[prefix]?.[0] ?? '.';
  const path = `${name.slice(prefix.length).replaceAll('\\', '/')}.php`;

  return folder === '.' ? path : `${folder}/${path}`;
}

/** The interface every domain error implements. */
export const DOMAIN_ERROR = 'Turnout\\Pipeline\\DomainError';

/**
 * The palette with the plan's new types among the project's classes: offered in every type field
 * and known to the rails (a domain error is one).
 */
export function withNewTypes(palette: Palette, types: NewType[]): Palette {
  if (types.length === 0) {
    return palette;
  }
  const classes = { ...palette.classes };
  for (const type of types) {
    classes[type.class] = {
      short: shortName(type.class),
      kind: 'class',
      ancestors: type.kind === 'error' ? [DOMAIN_ERROR] : [],
      error: type.kind === 'error',
      project: true,
    };
  }

  return { ...palette, classes };
}

/** Whether a class is named in a type as written: `list<Shop\Order>` names `Shop\Order`, not `Shop\OrderLine`. */
export function names(type: string, name: string): boolean {
  return type.split(/[^A-Za-z0-9_\\]+/).some((part) => part.replace(/^\\/, '') === name);
}

/**
 * Whether the draft names a class anywhere but in its own definition: a stage, a type a pipeline
 * or a part takes, an all's into, a new component's types, a new type's fields.
 */
export function isNamed(draft: Draft, name: string): boolean {
  const inStages = (stages: DraftStage[]): boolean =>
    stages.some(
      (stage) =>
        stage.class === name ||
        stage.into === name ||
        (stage.parts ?? []).some((part) => names(part.inputType, name) || inStages(part.stages)),
    );

  return (
    names(draft.inputType, name) ||
    inStages(draft.stages) ||
    draft.components.some((component) =>
      [component.inputType, ...component.value, ...component.errors].some((type) => names(type, name)),
    ) ||
    (draft.types ?? []).some((type) => type.class !== name && type.fields.some((field) => names(field.type, name)))
  );
}

/** `PlaceOrder` as `place_order`: a feature's file name, as the server names it. */
export function snakeCase(name: string): string {
  return name.replace(/(?<!^)[A-Z]/g, (letter) => `_${letter}`).toLowerCase();
}
