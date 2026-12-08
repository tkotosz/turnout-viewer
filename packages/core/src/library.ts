/**
 * The documents the viewer was started on, sorted out: the pipelines (`turnout.pipeline/1`), by
 * name and version, and the runs (`turnout.trace/1`). Each document says what it is, so where the
 * files are, and how they are named, does not matter. A file that is not one of them is skipped,
 * with the reason.
 */

import type { Pipeline } from './format.ts';
import type { Run, Trace } from './run.ts';

export const PIPELINE_FORMAT = 'turnout.pipeline/1';
export const TRACE_FORMAT = 'turnout.trace/1';

/** A file read: where it is, when it last changed (ms), and what it holds (parsed JSON). */
export interface Read {
  file: string;
  modified: number;
  data: unknown;
}

export interface Library {
  /** every version of every pipeline, by name; the newest file first */
  pipelines: Map<string, { version: string; modified: number; document: Pipeline }[]>;
  traces: Trace[];
  skipped: { file: string; reason: string }[];
}

/**
 * What is wrong with a document of a format the viewer reads, or `undefined` when nothing is. The
 * server checks a document against its format's JSON Schema; by default only its shape is looked
 * at (a name and stages; an id, a pipeline and events).
 */
export type Check = (format: typeof PIPELINE_FORMAT | typeof TRACE_FORMAT, document: object) => string | undefined;

/** Sorts the files read into pipelines, traces, and the ones skipped (with the reason). */
export function libraryOf(files: Read[], check: Check = shapeProblem): Library {
  const library: Library = { pipelines: new Map(), traces: [], skipped: [] };
  for (const { file, modified, data } of files) {
    const document = typeof data === 'object' && data !== null ? data : null;
    const format = document !== null && 'format' in document ? document.format : undefined;
    const problem =
      document !== null && (format === PIPELINE_FORMAT || format === TRACE_FORMAT)
        ? check(format, document)
        : undefined;
    if (problem !== undefined) {
      library.skipped.push({ file, reason: `not a valid ${String(format)} document: ${problem}` });
    } else if (document !== null && format === PIPELINE_FORMAT && isPipeline(document)) {
      const data = document;
      const versions = library.pipelines.get(data.name) ?? [];
      if (!versions.some((known) => known.version === data.version)) {
        versions.push({ version: data.version ?? '', modified, document: data });
      }
      library.pipelines.set(data.name, versions);
    } else if (document !== null && format === TRACE_FORMAT && isTrace(document)) {
      library.traces.push(document);
    } else {
      library.skipped.push({ file, reason: reasonFor(format) });
    }
  }
  for (const versions of library.pipelines.values()) {
    versions.sort((a, b) => b.modified - a.modified);
  }
  // newest first: a trace's id starts with the time it was recorded
  library.traces.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

  return library;
}

/** The pipelines by name, in alphabetical order. */
export function namesIn(library: Library): string[] {
  return [...library.pipelines.keys()].sort((a, b) => a.localeCompare(b));
}

/**
 * The pipeline of a name: its newest version (the file changed last), or the version asked for
 * (a run's: replayed on the board it ran on).
 */
export function pipelineIn(library: Library, name: string, version?: string): Pipeline | undefined {
  const versions = library.pipelines.get(name);

  return version === undefined
    ? versions?.[0]?.document
    : versions?.find((known) => known.version === version)?.document;
}

/** The runs of a pipeline, newest first, as the list shows them (their events left out). */
export function runsIn(library: Library, name: string): Run[] {
  return library.traces
    .filter((trace) => trace.pipeline === name)
    .map(({ id, label, at, ms, outcome, failed, result, version }) => ({
      id,
      label,
      at,
      ms,
      outcome,
      failed,
      result,
      version,
      versionKept: version === undefined || pipelineIn(library, name, version) !== undefined,
    }));
}

export function traceIn(library: Library, name: string, id: string): Trace | undefined {
  return library.traces.find((trace) => trace.pipeline === name && trace.id === id);
}

/**
 * Whether a run went through the version of the pipeline shown: a run recorded on another version
 * names stages that may no longer be where they were. Either side without a version (written
 * before versions) is taken as the same.
 */
export function sameVersion(
  run: { version?: string | undefined },
  pipeline: { version?: string | undefined },
): boolean {
  return run.version === undefined || pipeline.version === undefined || run.version === pipeline.version;
}

function reasonFor(format: unknown): string {
  if (typeof format !== 'string') {
    return 'not a Turnout document (no format)';
  }
  if (format.startsWith('turnout.pipeline/') || format.startsWith('turnout.trace/')) {
    return `format ${format}: this viewer reads ${PIPELINE_FORMAT} and ${TRACE_FORMAT}`;
  }

  return `format ${format}: not a Turnout document`;
}

/** The default check: the shape the viewer needs, without a schema. */
export function shapeProblem(
  format: typeof PIPELINE_FORMAT | typeof TRACE_FORMAT,
  document: object,
): string | undefined {
  if (format === PIPELINE_FORMAT) {
    return isPipeline(document) ? undefined : 'a pipeline has a name and stages';
  }

  return isTrace(document) ? undefined : 'a run has an id, its pipeline and its events';
}

function isPipeline(data: object): data is Pipeline {
  return 'name' in data && typeof data.name === 'string' && 'stages' in data && Array.isArray(data.stages);
}

function isTrace(data: object): data is Trace {
  return (
    'id' in data &&
    typeof data.id === 'string' &&
    'pipeline' in data &&
    typeof data.pipeline === 'string' &&
    'events' in data &&
    Array.isArray(data.events)
  );
}
