// Every document read is checked against its format's JSON Schema (@turnout/schemas): one that
// does not match is skipped, with the first things wrong with it.

import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import pipelineSchema from '@turnout/schemas/pipeline.schema.json' with { type: 'json' };
import traceSchema from '@turnout/schemas/trace.schema.json' with { type: 'json' };
import { PIPELINE_FORMAT, type Check } from '../../../packages/core/src/library.ts';

// a value kept in full is any JSON: a union of types, which strict mode asks to be allowed
const ajv = new Ajv2020({ allErrors: true, allowUnionTypes: true });
addFormats.default(ajv);
const validators = {
  pipeline: ajv.compile(pipelineSchema),
  trace: ajv.compile(traceSchema),
};

/** How many things wrong are told, at most. */
const TOLD = 3;

export const schemaProblem: Check = (format, document) => {
  const validate = format === PIPELINE_FORMAT ? validators.pipeline : validators.trace;
  if (validate(document)) {
    return undefined;
  }
  const errors = validate.errors ?? [];
  const told = errors.slice(0, TOLD).map((error) => `${error.instancePath || '/'} ${error.message ?? 'is wrong'}`);

  return told.join('; ') + (errors.length > TOLD ? ` (and ${errors.length - TOLD} more)` : '');
};
