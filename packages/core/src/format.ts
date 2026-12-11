/**
 * A pipeline as the PHP side exports it: its stages in order, with both tracks already worked
 * out. The viewer draws what it is given; it does no type reasoning.
 */

export type StageKind =
  'step' | 'tee' | 'handler' | 'pipeline' | 'choose' | 'all' | 'each' | 'validateAll' | 'validateEach' | 'answering';

export interface Pipeline {
  /** `turnout.pipeline/1` (a document); nested pipelines have none */
  format?: string;
  name: string;
  /** a hash of the pipeline: the same for the same pipeline, another when it changes (a document) */
  version?: string;
  /** the type it takes */
  inputType: string;
  /** the types it gives on the value track */
  value: string[];
  /** the domain errors that leave it (taken by none of its handlers) */
  errors: string[];
  /** the id of the handler taking BrokenPipe (an exception thrown by any step), if any */
  throws: string | null;
  /** whether a BrokenPipe can leave it */
  broken: boolean;
  stages: Stage[];
  /** a pipeline a class made: the class, by its full name */
  madeBy?: string;
  /** where its maker's `__invoke()` is written: the file, relative to the project (or its name only) */
  file?: string;
  line?: number;
  /** a document: what its type names stand for, by short name (see TypeInfo) */
  types?: Record<string, TypeInfo>;
}

/** A class a document's type names stand for: what the panel shows about a type. */
export interface TypeInfo {
  /** its full name */
  name: string;
  kind: 'class' | 'interface' | 'enum';
  /** where it is written: the file, relative to the project */
  file?: string;
  line?: number;
  /** the first sentence of its doc comment */
  summary?: string;
  /** a class: its public properties and their types */
  fields?: { name: string; type: string }[];
  /** an enum: its cases */
  cases?: string[];
}

/** The classes a type as written names that the table knows, in the order written (`Negotiated<Matched<array{}>>`: both). */
export function typesIn(type: string, table: Record<string, TypeInfo> | undefined): TypeInfo[] {
  if (table === undefined) {
    return [];
  }
  const names = [...new Set(type.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [])];

  return names.flatMap((name) => (Object.hasOwn(table, name) && table[name] !== undefined ? [table[name]] : []));
}

export interface Stage {
  /** unique in an export; not contiguous */
  id: string;
  kind: StageKind;
  /** what people read: a class's short name, a closure's types, a construct's name */
  title: string;
  /** its class by its full name, its function or method, or a closure with its file's name and line */
  detail: string;
  /** where it is written: the file, relative to the project (or its name only) */
  file?: string;
  line?: number;
  /** the type it takes */
  inputType: string;
  value: string[];
  errors: string[];
  /** each error → the id of the handler after the stage that takes it, or `out` */
  routes: Record<string, string>;
  /** an exception in it becomes a BrokenPipe (not marked NoThrow, or something it holds does) */
  breaks: boolean;
  /** a handler: the errors it takes */
  takes?: string[];
  /** a step, tee or handler marked #[Effects]: the effects it yields (progress reports, questions) */
  effects?: string[];
  /** `pipeline`, `each`, `validateEach`, `answering`, and a `tee` or `handler` given a pipeline: the pipeline it runs (per item, for `each` and `validateEach`) */
  pipeline?: Pipeline;
  /** `answering`: what makes the answers its pipeline's questions get first (a class, a function, a closure) */
  answers?: string;
  /** `choose`: the pipelines it tries, in order */
  choices?: Pipeline[];
  /** `all`, `validateAll`: the pipelines it runs, in order, each under its name (`name`); its value is theirs by name */
  parts?: Pipeline[];
}

/** Where an error goes when no handler after its stage takes it. */
export const OUT = 'out';

const BROKEN_PIPE = 'BrokenPipe';

/**
 * A pipeline drawn without exceptions: no stage breaks, no BrokenPipe on any rail, and the
 * handlers taking BrokenPipe alone left out (one taking other errors too keeps those). For reading
 * the domain flow by itself; what it leaves out is still there.
 */
export function withoutBroken(pipeline: Pipeline): Pipeline {
  return {
    ...pipeline,
    errors: pipeline.errors.filter((error) => error !== BROKEN_PIPE),
    throws: null,
    broken: false,
    stages: pipeline.stages
      .filter((stage) => !(stage.kind === 'handler' && stage.takes?.length === 1 && stage.takes[0] === BROKEN_PIPE))
      .map(stageWithoutBroken),
  };
}

function stageWithoutBroken(stage: Stage): Stage {
  return {
    ...stage,
    errors: stage.errors.filter((error) => error !== BROKEN_PIPE),
    routes: Object.fromEntries(Object.entries(stage.routes).filter(([error]) => error !== BROKEN_PIPE)),
    breaks: false,
    ...(stage.takes !== undefined ? { takes: stage.takes.filter((error) => error !== BROKEN_PIPE) } : {}),
    ...(stage.pipeline !== undefined ? { pipeline: withoutBroken(stage.pipeline) } : {}),
    ...(stage.choices !== undefined ? { choices: stage.choices.map(withoutBroken) } : {}),
    ...(stage.parts !== undefined ? { parts: stage.parts.map(withoutBroken) } : {}),
  };
}
