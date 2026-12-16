import { describe, expect, it } from 'vitest';
import type { ClassInfo, Draft, DraftStage, Palette, PaletteComponent } from '../src/draft.ts';
import { accepts, BROKEN_PIPE, DOMAIN_ERROR, itemsOf, parts, planned, takes } from '../src/rails.ts';

const S = 'Shop\\Domain\\';
const info = (short: string, ancestors: string[] = [], error = false): ClassInfo => ({
  short,
  kind: 'class',
  ancestors,
  error,
  project: true,
});
const classes: Record<string, ClassInfo> = {
  [DOMAIN_ERROR]: { ...info('DomainError', [], true), kind: 'interface', project: false },
  [BROKEN_PIPE]: info('BrokenPipe', [DOMAIN_ERROR], true),
  'Turnout\\Pipeline\\NotAccepted': info('NotAccepted', [DOMAIN_ERROR], true),
  'Turnout\\Pipeline\\NoneAccepted': info('NoneAccepted', [DOMAIN_ERROR], true),
  'Turnout\\Pipeline\\Invalid': info('Invalid', [DOMAIN_ERROR], true),
  [`${S}NewOrder`]: info('NewOrder'),
  [`${S}Order`]: info('Order', [`${S}Placed`]),
  [`${S}Placed`]: { ...info('Placed'), kind: 'interface' },
  [`${S}Receipt`]: info('Receipt'),
  [`${S}EmptyOrder`]: info('EmptyOrder', [DOMAIN_ERROR, `${S}OrderProblem`], true),
  [`${S}OutOfStock`]: info('OutOfStock', [DOMAIN_ERROR, `${S}OrderProblem`], true),
  [`${S}OrderProblem`]: { ...info('OrderProblem', [DOMAIN_ERROR], true), kind: 'interface' },
  [`${S}Lost`]: info('Lost', [DOMAIN_ERROR], true),
};
const component = (name: string, inputType: string, value: string[], errors: string[] = [], breaks = false) =>
  ({
    class: `${S}${name}`,
    kind: 'component',
    title: name,
    group: 'Domain',
    inputType,
    value,
    errors,
    breaks,
  }) satisfies PaletteComponent;
const palette: Palette = {
  components: [
    component('CheckItems', `${S}NewOrder`, [`${S}NewOrder`], [`${S}EmptyOrder`]),
    component('Reserve', `${S}NewOrder`, [`${S}Order`], [`${S}OutOfStock`], true),
    component('Receive', `${S}Placed`, [`${S}Receipt`]),
    component('Answer', `${S}OrderProblem`, [`${S}Receipt`]),
    component('AnswerEmpty', `${S}EmptyOrder`, [`${S}Receipt`]),
    component('AnswerBroken', BROKEN_PIPE, [`${S}Receipt`]),
    component('Count', 'int', ['int']),
    component('Total', 'float', ['float']),
    component('Sum', 'array', ['int']),
    component('Log', `${S}Order`, ['void'], [`${S}Lost`]),
    { ...component('Same', 'T', ['T']), templates: ['T'] },
    { ...component('ShowOrder', 'string', [`${S}Order`], [`${S}Lost`], true), kind: 'pipeline' },
  ],
  classes,
  skipped: [],
};
const plan = (stages: DraftStage[], inputType = `${S}NewOrder`): Draft => ({
  name: 'Place order',
  class: 'Shop\\Application\\PlaceOrder',
  inputType,
  stages,
  components: [],
});
const step = (id: string, name: string, kind: DraftStage['kind'] = 'step'): DraftStage => ({
  id,
  kind,
  class: `${S}${name}`,
});

describe('the rails of a plan', () => {
  it('carries each step value on, and gathers their errors on the error rail', () => {
    const rails = planned(plan([step('s1', 'CheckItems'), step('s2', 'Reserve')]), palette);

    expect(rails.value).toEqual([`${S}Order`]);
    expect(rails.errors).toEqual([`${S}EmptyOrder`, `${S}OutOfStock`, BROKEN_PIPE]);
    expect(rails.marks.size).toBe(0);
    expect(rails.pipeline.inputType).toBe('NewOrder');
    expect(rails.pipeline.value).toEqual(['Order']);
    expect(rails.pipeline.errors).toEqual(['EmptyOrder', 'OutOfStock']);
    expect(rails.pipeline.broken).toBe(true);
    expect(rails.pipeline.stages.map((stage) => stage.routes)).toEqual([{ EmptyOrder: 'out' }, { OutOfStock: 'out' }]);
  });

  it('gives no BrokenPipe when every step is marked NoThrow', () => {
    const rails = planned(plan([step('s1', 'CheckItems')]), palette);

    expect(rails.errors).toEqual([`${S}EmptyOrder`]);
    expect(rails.pipeline.broken).toBe(false);
  });

  it('routes an error to the first handler taking it: its class, or an interface it implements', () => {
    const rails = planned(
      plan([
        step('s1', 'CheckItems'),
        step('s2', 'Reserve'),
        step('s3', 'AnswerEmpty', 'handler'),
        step('s4', 'Answer', 'handler'),
      ]),
      palette,
    );

    expect(rails.pipeline.stages[0]?.routes).toEqual({ EmptyOrder: 's3' });
    expect(rails.pipeline.stages[1]?.routes).toEqual({ OutOfStock: 's4' });
    expect(rails.pipeline.stages[3]?.takes).toEqual(['OrderProblem']);
    // a handler's value joins the value rail
    expect(rails.value).toEqual([`${S}Order`, `${S}Receipt`]);
    expect(rails.errors).toEqual([BROKEN_PIPE]);
    expect(rails.marks.size).toBe(0);
  });

  it('takes the BrokenPipe away at a handler taking it', () => {
    const rails = planned(plan([step('s1', 'Reserve'), step('s2', 'AnswerBroken', 'handler')]), palette);

    expect(rails.errors).toEqual([`${S}OutOfStock`]);
    expect(rails.pipeline.throws).toBe('s2');
    expect(rails.pipeline.broken).toBe(false);
  });

  it('marks a handler that takes no error the rail carries there', () => {
    const rails = planned(plan([step('s1', 'AnswerEmpty', 'handler')]), palette);

    expect(rails.marks.get('s1')).toEqual(['no error on the rail here is one it takes (EmptyOrder)']);
  });

  it('marks a step whose input does not take the value on the rail', () => {
    const rails = planned(plan([step('s1', 'Count')]), palette);

    expect(rails.marks.get('s1')).toEqual(['takes int, but the rail carries NewOrder']);
  });

  it('lets a step take an interface of the value, and a tee pass the value on unchanged', () => {
    const rails = planned(plan([step('s1', 'Reserve'), step('s2', 'Log', 'tee'), step('s3', 'Receive')]), palette);

    expect(rails.marks.size).toBe(0);
    expect(rails.pipeline.stages[1]?.value).toEqual(['Order']);
    expect(rails.pipeline.stages[1]?.errors).toEqual(['Lost']);
    expect(rails.value).toEqual([`${S}Receipt`]);
  });

  it('binds a template type to the value on the rail', () => {
    const rails = planned(plan([step('s1', 'Reserve'), step('s2', 'Same')]), palette);

    expect(rails.value).toEqual([`${S}Order`]);
    expect(rails.marks.size).toBe(0);
  });

  it('places a nested pipeline as its class says it makes one', () => {
    const rails = planned(plan([step('s1', 'ShowOrder', 'pipeline')], 'string'), palette);

    expect(rails.value).toEqual([`${S}Order`]);
    expect(rails.errors).toEqual([`${S}Lost`, BROKEN_PIPE]);
    expect(rails.pipeline.stages[0]?.kind).toBe('pipeline');
  });

  it('marks a class neither the project nor the plan has', () => {
    const rails = planned(plan([step('s1', 'Gone')]), palette);

    expect(rails.marks.get('s1')?.[0]).toBe(`no class ${S}Gone in the project, nor among this plan's new ones`);
  });

  it("uses the plan's new components as it uses the project's", () => {
    const rails = planned(
      {
        ...plan([step('s1', 'Reserve'), step('s2', 'WriteReceipt')]),
        components: [
          {
            class: `${S}WriteReceipt`,
            kind: 'step',
            inputType: `${S}Order`,
            value: [`${S}Receipt`],
            errors: [],
            noThrow: true,
          },
        ],
      },
      palette,
    );

    expect(rails.value).toEqual([`${S}Receipt`]);
    expect(rails.pipeline.stages[1]?.breaks).toBe(false);
    expect(rails.marks.size).toBe(0);
  });
});

describe('the rails of the constructs', () => {
  const part = (name: string, inputType: string, stages: DraftStage[]) => ({ name, inputType, stages });

  it('gives a choose the values of its choices, their errors but NotAccepted, and NoneAccepted', () => {
    const rails = planned(
      plan([
        {
          id: 's1',
          kind: 'choose',
          parts: [
            part('checked', `${S}NewOrder`, [step('s2', 'CheckItems')]),
            part('reserved', `${S}NewOrder`, [step('s3', 'Reserve')]),
          ],
        },
      ]),
      palette,
    );

    expect(rails.value).toEqual([`${S}NewOrder`, `${S}Order`]);
    expect(rails.errors).toEqual([`${S}EmptyOrder`, `${S}OutOfStock`, 'Turnout\\Pipeline\\NoneAccepted', BROKEN_PIPE]);
    expect(rails.pipeline.stages[0]?.choices?.map((choice) => choice.name)).toEqual(['checked', 'reserved']);
  });

  it("gives an all its parts' values by name, or the class they are made into", () => {
    const parts = [part('checked', `${S}NewOrder`, [step('s2', 'CheckItems')]), part('order', `${S}NewOrder`, [])];
    const byName = planned(plan([{ id: 's1', kind: 'all', parts }]), palette);
    const into = planned(plan([{ id: 's1', kind: 'all', parts, into: `${S}Receipt` }]), palette);

    expect(byName.value).toEqual([`array{checked: ${S}NewOrder, order: ${S}NewOrder}`]);
    expect(byName.errors).toEqual([`${S}EmptyOrder`]);
    expect(into.value).toEqual([`${S}Receipt`]);
    // making the object can throw
    expect(into.errors).toEqual([`${S}EmptyOrder`, BROKEN_PIPE]);
  });

  it("collects a validateAll's errors into an Invalid", () => {
    const rails = planned(
      plan([
        {
          id: 's1',
          kind: 'validateAll',
          parts: [
            part('checked', `${S}NewOrder`, [step('s2', 'CheckItems')]),
            part('reserved', `${S}NewOrder`, [step('s3', 'Reserve')]),
          ],
        },
      ]),
      palette,
    );

    expect(rails.errors).toEqual([`Turnout\\Pipeline\\Invalid<${S}EmptyOrder|${S}OutOfStock>`, BROKEN_PIPE]);
  });

  it('runs an each for every item: a list of their values', () => {
    const rails = planned(
      plan(
        [{ id: 's1', kind: 'each', parts: [part('item', `${S}NewOrder`, [step('s2', 'CheckItems')])] }],
        `list<${S}NewOrder>`,
      ),
      palette,
    );

    expect(rails.value).toEqual([`list<${S}NewOrder>`]);
    expect(rails.errors).toEqual([`${S}EmptyOrder`]);
    expect(rails.marks.size).toBe(0);
  });

  it('marks a part whose input does not take what the construct gives it', () => {
    const rails = planned(
      plan([{ id: 's1', kind: 'each', parts: [part('item', 'int', [])] }], `list<${S}NewOrder>`),
      palette,
    );

    expect(rails.marks.get('s1')).toEqual(['item takes int, but the items are NewOrder']);
  });

  it('passes the value on unchanged around a tee holding a pipeline', () => {
    const rails = planned(
      plan([{ id: 's1', kind: 'tee', parts: [part('check', `${S}NewOrder`, [step('s2', 'CheckItems')])] }]),
      palette,
    );

    expect(rails.value).toEqual([`${S}NewOrder`]);
    expect(rails.errors).toEqual([`${S}EmptyOrder`]);
  });
});

describe('types', () => {
  it('splits a union at its top level', () => {
    expect(parts('Invalid<A|B>|?C|array{a: int|string}')).toEqual([
      'Invalid<A|B>',
      'C',
      'null',
      'array{a: int|string}',
    ]);
  });

  it('takes what a value is, extends or implements, a union holding it, and mixed', () => {
    expect(accepts(`${S}Placed`, [`${S}Order`], classes)).toBe(true);
    expect(accepts(`${S}Receipt|${S}Order`, [`${S}Order`], classes)).toBe(true);
    expect(accepts('mixed', ['int'], classes)).toBe(true);
    expect(accepts('float', ['int'], classes)).toBe(true);
    expect(accepts('array', [`list<${S}Order>`], classes)).toBe(true);
    expect(accepts('iterable', ['array{a: int}'], classes)).toBe(true);
    expect(accepts('object', [`${S}Order`], classes)).toBe(true);
    expect(accepts('string', ['non-empty-string'], classes)).toBe(true);
    expect(accepts(`${S}Order`, [`${S}Placed`], classes)).toBe(false);
    expect(accepts('int', ['float'], classes)).toBe(false);
    expect(accepts(`${S}Order`, [`${S}Order`, 'null'], classes)).toBe(false);
  });

  it('lets a handler take an error by its class, a parent of it, or DomainError', () => {
    expect(takes([`${S}OrderProblem`], `${S}OutOfStock`, classes)).toBe(true);
    expect(takes([DOMAIN_ERROR], BROKEN_PIPE, classes)).toBe(true);
    expect(takes([], `${S}Lost`, classes)).toBe(true);
    expect(takes(['Turnout\\Pipeline\\Invalid'], `Turnout\\Pipeline\\Invalid<${S}Lost>`, classes)).toBe(true);
    expect(takes([`${S}OrderProblem`], `${S}Lost`, classes)).toBe(false);
  });

  it('reads the item of a list, an iterable, an array', () => {
    expect(itemsOf([`list<${S}Order>`, 'iterable<int>', 'array<string, array<int, bool>>', 'string'])).toEqual([
      `${S}Order`,
      'int',
      'array<int, bool>',
      'mixed',
    ]);
  });
});
