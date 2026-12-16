import { describe, expect, it } from 'vitest';
import {
  classesNamed,
  type Draft,
  fileOf,
  inserted,
  moved,
  nextId,
  pipelineAt,
  shortTypes,
  slug,
  stageAt,
  withStages,
} from '../src/draft.ts';

const draft: Draft = {
  name: 'Place order',
  class: 'Shop\\Application\\PlaceOrder',
  inputType: 'Shop\\NewOrder',
  stages: [
    { id: 's1', kind: 'step', class: 'Shop\\Check' },
    {
      id: 's2',
      kind: 'choose',
      parts: [
        { name: 'a', inputType: 'Shop\\NewOrder', stages: [{ id: 's7', kind: 'step', class: 'Shop\\Reserve' }] },
        { name: 'b', inputType: 'Shop\\NewOrder', stages: [] },
      ],
    },
  ],
  components: [],
};

describe('a draft', () => {
  it('is kept under its name made a file name', () => {
    expect(slug('Place an order!')).toBe('place-an-order');
    expect(slug('***')).toBe('plan');
  });

  it('gives a new stage an id no stage has, nested ones counted', () => {
    expect(nextId(draft)).toBe('s8');
  });

  it("finds the pipeline at a path: the plan's, a construct's part, none at a construct's own board", () => {
    expect(pipelineAt(draft, [])?.stages.length).toBe(2);
    expect(pipelineAt(draft, [{ stage: 's2', part: 0 }])?.stages[0]?.id).toBe('s7');
    expect(pipelineAt(draft, [{ stage: 's2' }])).toBeNull();
    expect(stageAt(draft, [{ stage: 's2' }])?.kind).toBe('choose');
  });

  it("changes the stages of a construct's part", () => {
    const changed = withStages(draft, [{ stage: 's2', part: 1 }], (stages) =>
      inserted(stages, { id: 's8', kind: 'step', class: 'Shop\\Log' }, undefined),
    );

    expect(pipelineAt(changed, [{ stage: 's2', part: 1 }])?.stages.map((s) => s.id)).toEqual(['s8']);
    expect(pipelineAt(changed, [{ stage: 's2', part: 0 }])?.stages.map((s) => s.id)).toEqual(['s7']);
    expect(classesNamed(changed)).toEqual(['Shop\\Check', 'Shop\\Reserve', 'Shop\\Log']);
  });

  it('puts a stage in at the start, after another, or at the end, and moves it', () => {
    const s9 = { id: 's9', kind: 'step' as const, class: 'Shop\\X' };

    expect(inserted(draft.stages, s9, null).map((s) => s.id)).toEqual(['s9', 's1', 's2']);
    expect(inserted(draft.stages, s9, 's1').map((s) => s.id)).toEqual(['s1', 's9', 's2']);
    expect(inserted(draft.stages, s9, undefined).map((s) => s.id)).toEqual(['s1', 's2', 's9']);
    expect(moved(draft.stages, 's2', -1).map((s) => s.id)).toEqual(['s2', 's1']);
    expect(moved(draft.stages, 's2', 1).map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('writes a class in the file its namespace gives', () => {
    const namespaces = { 'Shop\\': ['src'], 'Shop\\Legacy\\': ['lib'] };

    expect(fileOf('Shop\\Application\\PlaceOrder', namespaces)).toBe('src/Application/PlaceOrder.php');
    expect(fileOf('Shop\\Legacy\\Old', namespaces)).toBe('lib/Old.php');
    expect(fileOf('Other\\Thing', namespaces)).toBeNull();
  });

  it('shortens the classes a type names', () => {
    expect(shortTypes('list<Shop\\Domain\\Order>|\\Shop\\Lost')).toBe('list<Order>|Lost');
  });
});
