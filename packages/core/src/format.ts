/**
 * A pipeline as the PHP side exports it: its stages in order, with both tracks already worked
 * out. The viewer draws what it is given; it does no type reasoning.
 */

export type StageKind =
  'step' | 'tee' | 'handler' | 'pipeline' | 'choose' | 'all' | 'each' | 'validateAll' | 'validateEach';

export interface Pipeline {
  name: string;
  /** the type it takes */
  input: string;
  /** the types it gives on the value track */
  value: string[];
  /** the domain errors that leave it (taken by none of its handlers) */
  errors: string[];
  /** the id of the handler taking BrokenPipe (an exception thrown by any step), if any */
  throws: string | null;
  /** whether a BrokenPipe can leave it */
  broken: boolean;
  stages: Stage[];
}

export interface Stage {
  /** unique in an export; not contiguous */
  id: string;
  kind: StageKind;
  /** what people read: a class's short name, a closure's types, a construct's name */
  title: string;
  /** a class, or a closure with its file and line */
  detail: string;
  input: string;
  value: string[];
  errors: string[];
  /** each error → the id of the handler after the stage that takes it, or `out` */
  routes: Record<string, string>;
  /** an exception in it becomes a BrokenPipe (not marked NoThrow, or something it holds does) */
  breaks: boolean;
  /** a handler: the errors it takes */
  takes?: string[];
  /** `pipeline`, `each`, `validateEach`: the pipeline it runs (per item, for the latter two) */
  pipeline?: Pipeline;
  /** `choose`: the pipelines it tries, in order */
  choices?: Pipeline[];
  /** `all`, `validateAll`: the pipelines it runs, in order */
  parts?: Pipeline[];
  /** `all`, `validateAll`: the function combining the parts' values */
  combine?: Combine;
}

export interface Combine {
  title: string;
  detail: string;
  value: string[];
  errors: string[];
  /** its exception becomes a BrokenPipe (not marked NoThrow) */
  breaks: boolean;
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
    ...(stage.combine !== undefined ? { combine: { ...stage.combine, breaks: false } } : {}),
  };
}
