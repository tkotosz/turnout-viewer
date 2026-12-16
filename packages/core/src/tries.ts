/**
 * Trying a scenario: steps picked from those the application's tests define, each placeholder a
 * field of its own, written as the Gherkin Behat runs. Only defined steps can be picked: a try
 * holds no free text but the values, and a table's or a text block's lines.
 */
import type { Pipeline } from './format.ts';
import type { Trace } from './run.ts';

export type StepKeyword = 'Given' | 'When' | 'Then';

/** A piece of a step's line: text as it is written, or a placeholder (a field). */
export type StepPart = { text: string } | { placeholder: string; turnip: boolean };

/** A step the application's tests define, as the server gives it (`/api/try/steps`). */
export interface StepDefinition {
  keyword: StepKeyword;
  /** as Behat lists it: `:name has visited :times times`, or a regex */
  pattern: string;
  /** the line, in order: text, and the placeholders between */
  parts: StepPart[];
  /** what it takes on the lines under it: a table, a text block, or nothing */
  argument: 'table' | 'text' | null;
  /** the part of the tests that defines it (a context: `Compare users`); null when not said */
  group?: string | null;
}

/** A line of a scenario, matched to its step definition (`/api/try/scenario`). */
export interface ScenarioStep {
  /** an `And` or a `But` takes the keyword of the step before it */
  keyword: StepKeyword;
  /** the line as written, without its keyword */
  text: string;
  /** null: no step defines it */
  definition: StepDefinition | null;
  /** the placeholders' values, in order */
  values: string[];
  /** its table's rows, or its text block's text */
  argument: string | null;
}

/** A step of a try: the definition picked, its placeholders' values, its table or text. */
export interface TryStep {
  definition: StepDefinition;
  /** the placeholders' values, in order */
  values: string[];
  /** a table's rows (`| name | email |`), or a text block's text; '' when it takes none */
  argument: string;
}

/** How one step of a try went, as Behat says it. */
export type StepOutcome = 'passed' | 'failed' | 'skipped' | 'undefined' | 'pending';

/** How a try went (`POST /api/try`). */
export interface TryResult {
  passed: boolean;
  /** Behat's output */
  output: string;
  /** how each step went, in the try's order; empty when the tool can't tell (absent: an older server's) */
  steps?: StepOutcome[];
  /** the runs it kept, in the order they ran */
  runs: Trace[];
  /** the pipelines they ran on (the versions they ran on) */
  pipelines: Pipeline[];
}

/** The placeholders of a step, in order. */
export function placeholdersOf(definition: StepDefinition): { placeholder: string; turnip: boolean }[] {
  return definition.parts.filter((part) => 'placeholder' in part);
}

/** A step picked, its fields empty. */
export function newStep(definition: StepDefinition): TryStep {
  return { definition, values: placeholdersOf(definition).map(() => ''), argument: '' };
}

/**
 * A value as the step's line holds it. A Turnip placeholder takes a word or a number as it is,
 * anything else in quotes (`"ada@example.com"`, `""`); a regex group's value is written as it is
 * (the quotes around it, if any, are part of the pattern's text).
 */
export function writtenValue(value: string, turnip: boolean): string {
  if (!turnip || /^-?[\w.,]+$/.test(value)) {
    return value;
  }

  return value.includes('"') && !value.includes("'") ? `'${value}'` : `"${value}"`;
}

/** The step's line, without its keyword: its text, the values in their places. */
export function lineOf(step: TryStep): string {
  let index = 0;

  return step.definition.parts
    .map((part) => ('text' in part ? part.text : writtenValue(step.values[index++] ?? '', part.turnip)))
    .join('');
}

/**
 * The try's steps as Gherkin: a step to a line, starting with its keyword (`And` when it is the
 * keyword of the step before), a table's rows and a text block on the lines under it, indented.
 */
export function gherkinOf(steps: TryStep[], indent = ''): string {
  const lines: string[] = [];
  let before: StepKeyword | null = null;
  for (const step of steps) {
    const keyword = step.definition.keyword;
    lines.push(`${indent}${keyword === before ? 'And' : keyword} ${lineOf(step)}`);
    before = keyword;
    const under = `${indent}  `;
    if (step.definition.argument === 'table') {
      const rows = step.argument
        .split('\n')
        .map((row) => row.trim())
        .filter((row) => row !== '');
      lines.push(...rows.map((row) => `${under}${row}`));
    } else if (step.definition.argument === 'text') {
      lines.push(`${under}"""`, ...step.argument.split('\n').map((line) => `${under}${line}`), `${under}"""`);
    }
  }

  return lines.join('\n');
}

/** The try as a scenario to paste into a feature file: indented as one, under its title. */
export function scenarioOf(title: string, steps: TryStep[]): string {
  return `  Scenario: ${title.trim() === '' ? '…' : title.trim()}\n${gherkinOf(steps, '    ')}\n`;
}

/**
 * A scenario's steps as a try: all of them, with their values, its `Then`s too (the whole
 * scenario, its expectations to change as well as its input); a line no step defines is left out
 * (given back, to say so).
 */
export function tryFrom(scenario: ScenarioStep[]): { steps: TryStep[]; leftOut: ScenarioStep[] } {
  const steps: TryStep[] = [];
  const leftOut: ScenarioStep[] = [];
  for (const line of scenario) {
    if (line.definition === null) {
      leftOut.push(line);
    } else {
      const definition = line.definition;
      steps.push({
        definition,
        values: placeholdersOf(definition).map((_, index) => line.values[index] ?? ''),
        argument: line.argument ?? '',
      });
    }
  }

  return { steps, leftOut };
}

/** The scenario's own title in a run's label (`Visit › Counted (name: "ada")`: `Counted`). */
export function scenarioTitleOf(label: string): string {
  const scenario = label.includes(' › ') ? label.slice(label.indexOf(' › ') + 3) : label;

  return scenario.replace(/ \(\w+: .*\)$/, '');
}

/** The steps with one moved up (-1) or down (1); as they were when it can't go further. */
export function moved<T>(steps: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (to < 0 || to >= steps.length || index < 0 || index >= steps.length) {
    return steps;
  }
  const next = [...steps];
  [next[index], next[to]] = [next[to] as T, next[index] as T];

  return next;
}

/** The cells of a table's rows (`| name | email |`): a list per row; `\|` is a `|` in a cell. */
export function cellsOf(table: string): string[][] {
  return table
    .split('\n')
    .map((row) => row.trim())
    .filter((row) => row.startsWith('|'))
    .map((row) => {
      const cells: string[] = [];
      let cell = '';
      for (let at = 1; at < row.length; at++) {
        const character = row[at] as string;
        if (character === '\\' && (row[at + 1] === '|' || row[at + 1] === '\\')) {
          cell += row[at + 1];
          at++;
        } else if (character === '|') {
          cells.push(cell.trim());
          cell = '';
        } else {
          cell += character;
        }
      }
      if (cell.trim() !== '') {
        cells.push(cell.trim());
      }

      return cells;
    });
}

/** A table's rows from its cells, each column as wide as its widest cell; short rows filled. */
export function tableOf(cells: string[][]): string {
  const written = cells.map((row) => row.map((cell) => cell.replaceAll('\\', '\\\\').replaceAll('|', '\\|')));
  const columns = Math.max(0, ...written.map((row) => row.length));
  const widths = Array.from({ length: columns }, (_, column) =>
    Math.max(...written.map((row) => (row[column] ?? '').length)),
  );

  return written
    .map((row) => `| ${widths.map((width, column) => (row[column] ?? '').padEnd(width)).join(' | ')} |`)
    .join('\n');
}

/**
 * What a try's expectations said, apart from how its runs ended: `none` with no `Then`, `match`
 * or `not-match` by its `Then`s, `broke` when a `Given` or a `When` (or a `Then` no step defines)
 * kept the `Then`s from being checked, `unknown` when it failed and the tool can't say where.
 */
export type Expectation =
  | { kind: 'none' }
  | { kind: 'match' }
  | { kind: 'not-match'; step: number }
  | { kind: 'broke'; step: number; outcome: StepOutcome }
  | { kind: 'unknown' };

export function expectationOf(steps: TryStep[], result: TryResult): Expectation {
  const outcomes = result.steps ?? [];
  const wrong = outcomes.findIndex((outcome) => outcome !== 'passed' && outcome !== 'skipped');
  const hasThen = steps.some((step) => step.definition.keyword === 'Then');
  if (wrong >= 0) {
    const outcome = outcomes[wrong] as StepOutcome;
    const keyword = steps[wrong]?.definition.keyword;

    return keyword === 'Then' && outcome === 'failed'
      ? { kind: 'not-match', step: wrong }
      : { kind: 'broke', step: wrong, outcome };
  }
  if (!result.passed) {
    return { kind: 'unknown' };
  }

  return hasThen ? { kind: 'match' } : { kind: 'none' };
}

/** A step definition's group as the picker names it: `Steps` when the tool names none. */
export function groupOf(definition: StepDefinition): string {
  return definition.group ?? 'Steps';
}

/** The steps with one moved from a place to another (dragged): as they were when out of range. */
export function movedTo<T>(steps: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= steps.length || to < 0 || to >= steps.length) {
    return steps;
  }
  const next = [...steps];
  const [step] = next.splice(from, 1);
  next.splice(to, 0, step as T);

  return next;
}
