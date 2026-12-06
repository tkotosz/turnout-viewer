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
  /** the error handlers an exception can leave the run from (not marked NoThrow), also nested ones */
  escapes: string[];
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
  /** an exception can leave the run from it: a handler not marked NoThrow, or one it holds */
  escapes: boolean;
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
