import { describe, expect, it } from 'vitest';
import { libraryOf, namesIn, pipelineIn, runsIn, sameVersion, traceIn, type Read } from '../src/index.ts';

const pipeline = (name: string, version: string): Record<string, unknown> => ({
  format: 'turnout.pipeline/1',
  name,
  version,
  inputType: 'Word',
  value: ['string'],
  errors: [],
  throws: null,
  broken: false,
  stages: [],
});

const trace = (id: string, name: string, version: string): Record<string, unknown> => ({
  format: 'turnout.trace/1',
  id,
  pipeline: name,
  version,
  label: null,
  at: '2026-12-08T00:00:00+00:00',
  ms: 1,
  outcome: 'value',
  failed: false,
  input: { type: 'Word' },
  result: { type: 'string' },
  events: [],
});

const read = (file: string, data: unknown, modified = 0): Read => ({ file, modified, data });

describe('the documents given', () => {
  it('tells pipelines and traces apart by their format, wherever they are', () => {
    const library = libraryOf([
      read('/a/one.json', pipeline('Words', 'v1')),
      read('/b/deep/two.json', trace('20261208-000001-000000-aaaa', 'Words', 'v1')),
    ]);

    expect(namesIn(library)).toEqual(['Words']);
    expect(runsIn(library, 'Words').map((run) => run.id)).toEqual(['20261208-000001-000000-aaaa']);
    expect(library.skipped).toEqual([]);
  });

  it('shows the newest version of a pipeline, and lists every run newest first', () => {
    const library = libraryOf([
      read('/p/old.json', pipeline('Words', 'v1'), 1000),
      read('/p/new.json', pipeline('Words', 'v2'), 2000),
      read('/t/1.json', trace('20261208-000001-000000-aaaa', 'Words', 'v1')),
      read('/t/2.json', trace('20261208-000002-000000-bbbb', 'Words', 'v2')),
      read('/t/3.json', trace('20261208-000003-000000-cccc', 'Other', 'v9')),
    ]);

    expect(pipelineIn(library, 'Words')?.version).toBe('v2');
    expect(runsIn(library, 'Words').map((run) => [run.id, run.version])).toEqual([
      ['20261208-000002-000000-bbbb', 'v2'],
      ['20261208-000001-000000-aaaa', 'v1'],
    ]);
    expect(traceIn(library, 'Words', '20261208-000001-000000-aaaa')?.events).toEqual([]);
    expect(traceIn(library, 'Other', '20261208-000001-000000-aaaa')).toBeUndefined();
  });

  it('gives a version asked for, and says which runs have the version they ran on among the files', () => {
    const library = libraryOf([
      read('/p/old.json', pipeline('Words', 'v1'), 1000),
      read('/p/new.json', pipeline('Words', 'v2'), 2000),
      read('/t/1.json', trace('20261208-000001-000000-aaaa', 'Words', 'v1')),
      read('/t/2.json', trace('20261208-000002-000000-bbbb', 'Words', 'v2')),
      read('/t/0.json', trace('20261208-000000-000000-0000', 'Words', 'v0')),
    ]);

    expect(pipelineIn(library, 'Words', 'v1')?.version).toBe('v1');
    expect(pipelineIn(library, 'Words', 'v0')).toBeUndefined();
    expect(runsIn(library, 'Words').map((run) => [run.version, run.versionKept])).toEqual([
      ['v2', true],
      ['v1', true],
      ['v0', false],
    ]);
  });

  it('replays a run only on the version of the pipeline it ran on', () => {
    expect(sameVersion({ version: 'v2' }, { version: 'v2' })).toBe(true);
    expect(sameVersion({ version: 'v1' }, { version: 'v2' })).toBe(false);
    // written before versions: taken as the same
    expect(sameVersion({}, { version: 'v2' })).toBe(true);
  });

  it('skips what it cannot read, and says why', () => {
    const library = libraryOf([
      read('/x/settings.json', { hello: 1 }),
      read('/x/newer.json', { ...pipeline('Words', 'v1'), format: 'turnout.pipeline/2' }),
      read('/x/broken.json', null),
    ]);

    expect(namesIn(library)).toEqual([]);
    expect(library.skipped.map((skip) => skip.reason)).toEqual([
      'not a Turnout document (no format)',
      'format turnout.pipeline/2: this viewer reads turnout.pipeline/1 and turnout.trace/1',
      'not a Turnout document (no format)',
    ]);
  });
});
