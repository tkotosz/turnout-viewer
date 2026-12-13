// The viewer's own types against the ones generated from the JSON Schemas (the Composer package
// tkotosz/turnout-schemas): checked by `tsc -b` (npm run check), nothing to run. A document the schema accepts is one the
// viewer reads; what the viewer gives on (a pipeline, a run) is what the schema describes.

import type {
  Event as SchemaEvent,
  Pipeline as SchemaPipeline,
  PipelineDocument,
  Stage as SchemaStage,
  Summary,
  TraceDocument,
} from '@turnout/schemas/types';
import type { Pipeline, Stage } from '../src/format.ts';
import type { Trace, TraceEvent, Value } from '../src/run.ts';

/** `true` when A can be used where B is expected. */
type Fits<A, B> = [A] extends [B] ? true : false;
type Holds<T extends true> = T;

// a document of either format, and what a pipeline holds, read as the viewer's types
export type Checked = [
  Holds<Fits<PipelineDocument, Pipeline>>,
  Holds<Fits<SchemaPipeline, Pipeline>>,
  Holds<Fits<SchemaStage, Stage>>,
  Holds<Fits<TraceDocument, Trace>>,
  Holds<Fits<SchemaEvent, TraceEvent>>,
  Holds<Fits<Summary, Value>>,
  // and the other way: nothing the viewer's types allow that the schemas do not describe
  Holds<Fits<Stage, SchemaStage>>,
  Holds<Fits<TraceEvent, SchemaEvent>>,
  Holds<Fits<Omit<Pipeline, 'format' | 'version'>, SchemaPipeline>>,
];
