import type { Draft, Palette } from './draft.ts';

/** What the planner's server answered: its JSON, or what it said was wrong. */
export type Answered<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

async function answered<T>(response: Response): Promise<Answered<T>> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error =
      typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : response.statusText;

    return { ok: false, status: response.status, error };
  }

  return { ok: true, data: body as T };
}

const get = async <T>(url: string): Promise<Answered<T>> => answered<T>(await fetch(url));

const post = async <T>(url: string, body: unknown): Promise<Answered<T>> =>
  answered<T>(
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  );

export interface Project {
  root: string;
  /** each namespace prefix (`Shop\`) and its folders, relative to the project */
  namespaces: Record<string, string[]>;
  /** what it has for test stubs */
  tests: {
    /** its tests' namespace (`Shop\Tests\`), autoload-dev's first */
    namespace: string | null;
    /** its tests' namespaces and their folders */
    folders: Record<string, string[]>;
    /** a behat.php and a LastResult: a use case's feature and context */
    behat: boolean;
    /** PHPUnit: a unit test for each new component */
    phpunit: boolean;
  };
}

export interface Saved {
  name: string;
  /** a Unix time */
  saved: number;
}

export interface Problem {
  file: string | null;
  line: number | null;
  message: string;
}

export interface Generated {
  /** the files written, relative to the project, by class: the pipeline's first */
  files: { class: string; file: string }[];
  /** the project's tools run on them: phpcbf, phpstan */
  tools: string[];
  problems: Problem[];
  /** the line each stage is written at in the pipeline's file, by its id */
  lines: Record<string, number>;
  /** the test stubs written, relative to the project */
  tests: string[];
  /** a stub not written and why; behat.php added to */
  notes: string[];
}

export const api = {
  project: () => get<Project>('/api/project'),
  palette: () => get<Palette>('/api/palette'),
  drafts: () => get<Saved[]>('/api/drafts'),
  draft: (name: string) => get<Draft>(`/api/draft?name=${encodeURIComponent(name)}`),
  save: (name: string, draft: Draft) => post<Saved[]>('/api/draft', { name, draft }),
  remove: (name: string) => post<Saved[]>('/api/draft/remove', { name }),
  generate: (name: string, plan: Draft, value: string[], errors: string[]) =>
    post<Generated>('/api/generate', { name, plan, value, errors }),
};
