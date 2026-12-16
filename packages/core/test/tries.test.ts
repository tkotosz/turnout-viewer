import { describe, expect, it } from 'vitest';
import {
  gherkinOf,
  lineOf,
  cellsOf,
  expectationOf,
  moved,
  movedTo,
  newStep,
  type ScenarioStep,
  scenarioOf,
  scenarioTitleOf,
  type StepDefinition,
  tableOf,
  tryFrom,
  type TryResult,
  type TryStep,
  writtenValue,
} from '../src/index.ts';

const visited: StepDefinition = {
  keyword: 'Given',
  pattern: ':name has visited :times times',
  parts: [
    { placeholder: 'name', turnip: true },
    { text: ' has visited ' },
    { placeholder: 'times', turnip: true },
    { text: ' times' },
  ],
  argument: null,
};
const visits: StepDefinition = {
  keyword: 'When',
  pattern: ':name visits',
  parts: [{ placeholder: 'name', turnip: true }, { text: ' visits' }],
  argument: null,
};
const users: StepDefinition = {
  keyword: 'Given',
  pattern: 'these users have accounts:',
  parts: [{ text: 'these users have accounts:' }],
  argument: 'table',
};
const note: StepDefinition = {
  keyword: 'When',
  pattern: '/^someone writes "([^"]*)":$/',
  parts: [{ text: 'someone writes "' }, { placeholder: '1', turnip: false }, { text: '":' }],
  argument: 'text',
};
const seen: StepDefinition = {
  keyword: 'Then',
  pattern: ':name is seen',
  parts: [{ placeholder: 'name', turnip: true }, { text: ' is seen' }],
  argument: null,
};

describe('a try, as Gherkin', () => {
  it('writes a Turnip value as it is when it is a word or a number, in quotes otherwise', () => {
    expect(writtenValue('ada', true)).toBe('ada');
    expect(writtenValue('-2.5', true)).toBe('-2.5');
    expect(writtenValue('ada@example.com', true)).toBe('"ada@example.com"');
    expect(writtenValue('analytical engine', true)).toBe('"analytical engine"');
    expect(writtenValue('', true)).toBe('""');
    expect(writtenValue('say "hi"', true)).toBe(`'say "hi"'`);
    expect(writtenValue(`it's "hi"`, true)).toBe(`"it's "hi""`);
    expect(writtenValue('two words', false)).toBe('two words');
  });

  it('puts the values in their places', () => {
    expect(lineOf({ definition: visited, values: ['ada lovelace', '2'], argument: '' })).toBe(
      '"ada lovelace" has visited 2 times',
    );
    expect(lineOf(newStep(visited))).toBe('"" has visited "" times');
    expect(lineOf({ definition: note, values: ['a note'], argument: '' })).toBe('someone writes "a note":');
  });

  it('writes the steps a line each, And for a keyword repeated, a table and a text block under their steps', () => {
    const steps = [
      { definition: visited, values: ['ada', '2'], argument: '' },
      { definition: users, values: [], argument: '  | name | email |\n\n| bob | bob@example.com |  ' },
      { definition: visits, values: ['ada'], argument: '' },
      { definition: note, values: ['hello'], argument: 'line one\n  line two' },
      { definition: visited, values: ['bob', '1'], argument: '' },
    ];

    expect(gherkinOf(steps)).toBe(
      [
        'Given ada has visited 2 times',
        'And these users have accounts:',
        '  | name | email |',
        '  | bob | bob@example.com |',
        'When ada visits',
        'And someone writes "hello":',
        '  """',
        '  line one',
        '    line two',
        '  """',
        'Given bob has visited 1 times',
      ].join('\n'),
    );
    expect(gherkinOf([])).toBe('');
  });

  it('copies a try as a scenario, indented as in a feature file', () => {
    const steps = [
      { definition: users, values: [], argument: '| name |\n| ada |' },
      { definition: visits, values: ['ada'], argument: '' },
    ];

    expect(scenarioOf('  Ada visits ', steps)).toBe(
      '  Scenario: Ada visits\n    Given these users have accounts:\n      | name |\n      | ada |\n    When ada visits\n',
    );
    expect(scenarioOf('', [])).toBe('  Scenario: …\n\n');
  });
});

describe('a try from a scenario', () => {
  it('takes all its steps with their values, its Thens too, leaving out the lines no step defines', () => {
    const scenario: ScenarioStep[] = [
      { keyword: 'Given', text: 'ada has visited 2 times', definition: visited, values: ['ada', '2'], argument: null },
      { keyword: 'Given', text: 'these users:', definition: users, values: [], argument: '| name |' },
      { keyword: 'Given', text: 'the moon is full', definition: null, values: [], argument: null },
      { keyword: 'When', text: 'ada visits', definition: visits, values: ['ada'], argument: null },
      { keyword: 'Then', text: 'ada is seen', definition: seen, values: ['ada'], argument: null },
      { keyword: 'Then', text: 'ada is happy', definition: null, values: [], argument: null },
      { keyword: 'When', text: 'bob visits', definition: visits, values: [], argument: null },
    ];

    const { steps, leftOut } = tryFrom(scenario);

    expect(steps).toEqual([
      { definition: visited, values: ['ada', '2'], argument: '' },
      { definition: users, values: [], argument: '| name |' },
      { definition: visits, values: ['ada'], argument: '' },
      { definition: seen, values: ['ada'], argument: '' },
      { definition: visits, values: [''], argument: '' },
    ]);
    expect(leftOut.map((line) => line.text)).toEqual(['the moon is full', 'ada is happy']);
  });

  it("finds the scenario's own title in a run's label", () => {
    expect(scenarioTitleOf('Visit › Each visit is counted')).toBe('Each visit is counted');
    expect(scenarioTitleOf('Visit › A name is 1 to 50 letters (name: "")')).toBe('A name is 1 to 50 letters');
    expect(scenarioTitleOf('Visit › Counted (twice)')).toBe('Counted (twice)');
    expect(scenarioTitleOf('Counted')).toBe('Counted');
  });
});

describe('moving a step', () => {
  it('moves it up or down, and leaves the steps as they are at the ends', () => {
    expect(moved(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moved(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    const steps = ['a', 'b'];
    expect(moved(steps, 0, -1)).toBe(steps);
    expect(moved(steps, 1, 1)).toBe(steps);
  });
});

describe('moving a step by dragging', () => {
  it('moves it from its place to another, and leaves the steps as they are out of range', () => {
    expect(movedTo(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(movedTo(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    const steps = ['a', 'b'];
    expect(movedTo(steps, 0, 0)).toBe(steps);
    expect(movedTo(steps, 0, 2)).toBe(steps);
    expect(movedTo(steps, -1, 1)).toBe(steps);
  });
});

describe('a table as a grid', () => {
  it("reads a table's cells, a written pipe and backslash as they are meant", () => {
    expect(cellsOf('| name | email |\n|ada|ada@example.com|\n\n| a \\| b | c \\\\ |\nnot a row')).toEqual([
      ['name', 'email'],
      ['ada', 'ada@example.com'],
      ['a | b', 'c \\'],
    ]);
  });

  it('writes the cells back as rows, the columns lined up and short rows filled', () => {
    expect(tableOf([['name', 'email'], ['grace', 'g@x.org'], ['a|b']])).toBe(
      '| name  | email   |\n| grace | g@x.org |\n| a\\|b  |         |',
    );
    expect(cellsOf(tableOf([['a|b', 'c\\']]))).toEqual([['a|b', 'c\\']]);
    expect(tableOf([])).toBe('');
  });
});

describe("a try's expectation", () => {
  const given: TryStep = { definition: visited, values: ['ada', '2'], argument: '' };
  const when: TryStep = { definition: visits, values: ['ada'], argument: '' };
  const then: TryStep = { definition: seen, values: ['ada'], argument: '' };
  const result = (passed: boolean, steps?: TryResult['steps']): TryResult => ({
    passed,
    output: '',
    runs: [],
    pipelines: [],
    ...(steps === undefined ? {} : { steps }),
  });

  it('is none without a Then, match or not match by its Thens', () => {
    expect(expectationOf([given, when], result(true, ['passed', 'passed']))).toEqual({ kind: 'none' });
    expect(expectationOf([given, when, then], result(true, ['passed', 'passed', 'passed']))).toEqual({ kind: 'match' });
    expect(expectationOf([given, when, then], result(false, ['passed', 'passed', 'failed']))).toEqual({
      kind: 'not-match',
      step: 2,
    });
  });

  it('says which step broke before the Thens were checked, or that it cannot tell', () => {
    expect(expectationOf([given, when, then], result(false, ['passed', 'failed', 'skipped']))).toEqual({
      kind: 'broke',
      step: 1,
      outcome: 'failed',
    });
    expect(expectationOf([given, then], result(false, ['passed', 'undefined']))).toEqual({
      kind: 'broke',
      step: 1,
      outcome: 'undefined',
    });
    expect(expectationOf([given, when], result(false, []))).toEqual({ kind: 'unknown' });
    expect(expectationOf([given, when], result(false))).toEqual({ kind: 'unknown' });
  });
});
