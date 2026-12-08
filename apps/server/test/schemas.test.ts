import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { libraryOf, PIPELINE_FORMAT, TRACE_FORMAT } from '../../../packages/core/src/library.ts';
import { schemaProblem } from '../src/schemas.ts';

const fixtures = new URL('../../../packages/core/test/', import.meta.url);
const json = (path: string): object => JSON.parse(readFileSync(new URL(path, fixtures), 'utf8')) as object;

describe('documents checked against their schemas', () => {
  it('accepts the pipelines and runs the tests use (written by the library)', () => {
    const pipelines = json('pipelines.json') as Record<string, object>;
    for (const pipeline of Object.values(pipelines)) {
      expect(schemaProblem(PIPELINE_FORMAT, pipeline)).toBeUndefined();
    }
    for (const file of readdirSync(new URL('runs/', fixtures))) {
      expect(schemaProblem(TRACE_FORMAT, json(`runs/${file}`)), file).toBeUndefined();
    }
  });

  it('skips a document of a known format that does not match, saying what is wrong', () => {
    const users = (json('pipelines.json') as Record<string, Record<string, unknown>>)['Users API'] ?? {};
    const library = libraryOf(
      [
        { file: 'pipeline.json', modified: 1, data: { ...users, version: 'v1' } },
        { file: 'run.json', modified: 1, data: { ...json('runs/created.json'), outcome: 'maybe' } },
      ],
      schemaProblem,
    );

    expect(library.pipelines.size).toBe(0);
    expect(library.traces).toHaveLength(0);
    expect(library.skipped).toEqual([
      {
        file: 'pipeline.json',
        reason: 'not a valid turnout.pipeline/1 document: /version must match pattern "^[0-9a-f]{12}$"',
      },
      {
        file: 'run.json',
        reason: 'not a valid turnout.trace/1 document: /outcome must be equal to one of the allowed values',
      },
    ]);
  });
});
