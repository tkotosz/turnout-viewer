import type { Stage } from '@turnout-viewer/core';
import type { Generated, Problem, Project } from './api.ts';
import {
  type ComponentKind,
  type Construct,
  type Draft,
  type DraftStage,
  fileOf,
  type Level,
  moved,
  isNamed,
  namespaceOf,
  type Palette,
  type Part,
  pipelineAt,
  shortName,
  shortTypes,
  snakeCase,
  stageAt,
  withStage,
  withStages,
} from './draft.ts';
import type { Planned } from './rails.ts';
import type { Shown } from './shown.ts';
import { TypeField } from './TypeField.tsx';

const CONSTRUCT_LABELS: Record<Construct, string> = {
  choose: 'choose',
  all: 'all',
  validateAll: 'validateAll',
  each: 'each',
  validateEach: 'validateEach',
  tee: 'tee (a pipeline)',
};

/**
 * The panel: what is picked on the board, and what can be done there. A stage: its types, its
 * name, moved, replaced, removed, opened. Nothing picked (or an end): the plan or the part shown.
 * And where a new stage goes: a new component, a construct, or (a click in the palette) one the
 * project has.
 */
export function Side({
  draft,
  path,
  shown,
  planned,
  marks,
  selected,
  palette,
  project,
  generated,
  rest,
  failed,
  change,
  addConstruct,
  openForm,
  openTypeForm,
  removeType,
  onReplace,
  onSelect,
  goTo,
}: {
  draft: Draft;
  path: Level[];
  shown: Shown;
  planned: Planned;
  marks: Map<string, string[]>;
  selected: string | null;
  palette: Palette;
  project: Project;
  generated: Generated | null;
  /** PHPStan's errors on no chip */
  rest: Problem[];
  failed: string | null;
  change: (edit: (draft: Draft) => Draft) => void;
  addConstruct: (kind: Construct) => void;
  openForm: (kind: ComponentKind) => void;
  openTypeForm: () => void;
  removeType: (name: string) => void;
  onReplace: (id: string) => void;
  onSelect: (id: string | null) => void;
  goTo: (path: Level[]) => void;
}) {
  const editable = generated === null;
  const here = pipelineAt(draft, path);
  const construct = stageAt(draft, path);
  const parentPath = path.slice(0, -1);
  const last = path[path.length - 1];

  return (
    <>
      {generated !== null && <GeneratedSection generated={generated} rest={rest} />}
      {failed !== null && (
        <section className="generate-failed">
          <h2>Not generated</h2>
          <p className="problem">{failed}</p>
        </section>
      )}
      {construct !== null && shown.construct !== null ? (
        <ConstructBoard
          construct={construct}
          stage={shown.construct}
          selected={selected}
          editable={editable}
          palette={palette}
          editParts={(edit) =>
            change((d) => withStage(d, parentPath, construct.id, (s) => ({ ...s, parts: edit(s.parts ?? []) })))
          }
          open={(index) => goTo([...parentPath, { stage: construct.id, part: index }])}
          onSelect={onSelect}
        />
      ) : here !== null ? (
        <>
          {(() => {
            const stage = here.stages.find((s) => s.id === selected);
            const drawn = shown.pipeline?.stages.find((s) => s.id === selected);
            if (stage !== undefined && drawn !== undefined) {
              return (
                <StageSection
                  stage={stage}
                  drawn={drawn}
                  marks={marks.get(stage.id) ?? []}
                  editable={editable}
                  palette={palette}
                  edit={(edit) => change((d) => withStage(d, path, stage.id, edit))}
                  move={(by) => change((d) => withStages(d, path, (stages) => moved(stages, stage.id, by)))}
                  remove={() => {
                    change((d) => withStages(d, path, (stages) => stages.filter((s) => s.id !== stage.id)));
                    onSelect(null);
                  }}
                  replace={() => onReplace(stage.id)}
                  open={() =>
                    goTo([
                      ...path,
                      ['choose', 'all', 'validateAll'].includes(stage.kind)
                        ? { stage: stage.id }
                        : { stage: stage.id, part: 0 },
                    ])
                  }
                />
              );
            }
            if (last?.part !== undefined) {
              const owner = stageAt(draft, [...parentPath, { stage: last.stage }]);
              const part = owner?.parts?.[last.part];

              return part === undefined ? null : (
                <PartSection
                  part={part}
                  owner={owner?.kind ?? 'each'}
                  editable={editable}
                  palette={palette}
                  edit={(edit) =>
                    change((d) =>
                      withStage(d, parentPath, last.stage, (s) => ({
                        ...s,
                        parts: (s.parts ?? []).map((p, index) => (index === last.part ? edit(p) : p)),
                      })),
                    )
                  }
                />
              );
            }

            return (
              <PlanSection
                draft={draft}
                planned={planned}
                editable={editable}
                palette={palette}
                project={project}
                edit={(edit) => change(edit)}
                openTypeForm={openTypeForm}
                removeType={removeType}
              />
            );
          })()}
          {editable && (
            <AddSection
              where={
                selected === 'input'
                  ? 'at the start'
                  : here.stages.some((s) => s.id === selected)
                    ? `after ${shown.pipeline?.stages.find((s) => s.id === selected)?.title ?? 'it'}`
                    : 'at the end'
              }
              addConstruct={addConstruct}
              openForm={openForm}
            />
          )}
        </>
      ) : null}
    </>
  );
}

function GeneratedSection({ generated, rest }: { generated: Generated; rest: Problem[] }) {
  const phpstan = generated.tools.includes('phpstan');

  return (
    <section className="generated">
      <h2>Generated</h2>
      <p>The code is written; the draft is removed. From now on the code is the pipeline.</p>
      <ul className="written">
        {generated.files.map((file) => (
          <li key={file.file}>
            <code>{file.file}</code>
          </li>
        ))}
      </ul>
      {generated.tests.length > 0 && (
        <>
          <p>Test stubs:</p>
          <ul className="written tests">
            {generated.tests.map((file) => (
              <li key={file}>
                <code>{file}</code>
              </li>
            ))}
          </ul>
        </>
      )}
      {generated.notes.length > 0 && (
        <ul className="notes">
          {generated.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <p className="tools">
        {generated.tools.length === 0
          ? 'The project has no phpcbf or PHPStan in vendor/bin: nothing was checked.'
          : `Run on them: ${generated.tools.join(', ')}.`}
      </p>
      {phpstan && (
        <p className={generated.problems.length === 0 ? 'phpstan-clean' : 'phpstan-errors'}>
          {generated.problems.length === 0
            ? 'PHPStan: no errors.'
            : `PHPStan: ${generated.problems.length} error${generated.problems.length === 1 ? '' : 's'}, on the chips (⚠).`}
        </p>
      )}
      {rest.length > 0 && (
        <ul className="problems">
          {rest.map((problem, index) => (
            <li key={index}>
              {problem.file !== null && (
                <code>
                  {problem.file}
                  {problem.line !== null ? `:${problem.line}` : ''}
                </code>
              )}{' '}
              {problem.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PlanSection({
  draft,
  planned,
  editable,
  palette,
  project,
  edit,
  openTypeForm,
  removeType,
}: {
  draft: Draft;
  planned: Planned;
  editable: boolean;
  palette: Palette;
  project: Project;
  edit: (edit: (draft: Draft) => Draft) => void;
  openTypeForm: () => void;
  removeType: (name: string) => void;
}) {
  const types = draft.types ?? [];
  return (
    <section className="plan">
      <h2>{draft.name}</h2>
      <p className="kind">The plan: a pipeline, written by Generate.</p>
      {editable && (
        <>
          <label className="field">
            <span>Name</span>
            <input
              name="plan-name"
              value={draft.name}
              onChange={(e) => edit((d) => ({ ...d, name: e.target.value }))}
            />
          </label>
          <label className="field">
            <span>Class</span>
            <input
              name="plan-class"
              value={draft.class}
              spellCheck={false}
              onChange={(e) => edit((d) => ({ ...d, class: e.target.value.trim() }))}
            />
          </label>
          <TypeField
            label="Takes"
            name="plan-input"
            value={draft.inputType}
            onChange={(inputType) => edit((d) => ({ ...d, inputType }))}
            classes={palette.classes}
          />
        </>
      )}
      <dl>
        <dt>Written to</dt>
        <dd>
          <code>{fileOf(draft.class, project.namespaces) ?? "outside the project's namespaces"}</code>
        </dd>
        <dt>Gives</dt>
        <dd>
          <code>{shortTypes(planned.value.join('|') || 'never')}</code>
        </dd>
        <dt>Errors leaving it</dt>
        <dd>
          <code>{shortTypes(planned.errors.join('|') || 'never')}</code>
        </dd>
      </dl>
      {(editable || types.length > 0) && (
        <section className="new-types">
          <h3>New types in this plan</h3>
          {types.length === 0 && <p className="hint">None yet: a data class or a domain error the plan needs.</p>}
          <ul>
            {types.map((type) => {
              const inUse = isNamed(draft, type.class);

              return (
                <li key={type.class} data-type={type.class}>
                  <span title={type.class}>
                    <b className={type.kind === 'error' ? 'error-type' : undefined}>{shortName(type.class)}</b>
                    {type.kind === 'error' ? ' (domain error)' : ''}
                    {type.fields.length > 0 && (
                      <code>
                        {' '}
                        ({type.fields.map((field) => `${shortTypes(field.type)} $${field.name}`).join(', ')})
                      </code>
                    )}
                  </span>
                  {editable && (
                    <button
                      className="remove-type"
                      disabled={inUse}
                      title={inUse ? 'The plan names it: take it out of the plan first' : 'Remove it'}
                      onClick={() => removeType(type.class)}
                    >
                      Remove
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {editable && (
            <button className="new-type" onClick={openTypeForm}>
              New type…
            </button>
          )}
        </section>
      )}
      <TestsSection draft={draft} project={project} editable={editable} edit={edit} />
    </section>
  );
}

/** Whether Generate writes the plan's test stubs, and which: what the project has allows them. */
function TestsSection({
  draft,
  project,
  editable,
  edit,
}: {
  draft: Draft;
  project: Project;
  editable: boolean;
  edit: (edit: (draft: Draft) => Draft) => void;
}) {
  const useCase = shortName(draft.class);
  const isUseCase = useCase !== '' && useCase === shortName(namespaceOf(draft.class));
  const tests = project.tests;
  const context =
    tests.namespace === null ? null : fileOf(`${tests.namespace}Application\\${useCase}Context`, tests.folders);
  const feature = !isUseCase
    ? `No feature: ${useCase} is not a use case (a class named as its namespace's last part).`
    : !tests.behat
      ? 'No feature: the project has no behat.php with a LastResult in its tests.'
      : `features/${snakeCase(useCase)}.feature and ${context ?? 'its context'}, added to behat.php.`;
  const unit =
    draft.components.length === 0
      ? null
      : !tests.phpunit
        ? 'No unit tests: the project has no PHPUnit.'
        : tests.namespace === null
          ? 'No unit tests: the project names no namespace for its tests.'
          : 'A unit test for each new component, marked incomplete.';

  return (
    <section className="test-stubs">
      <h3>Test stubs</h3>
      <label className="check">
        <input
          type="checkbox"
          name="plan-tests"
          checked={draft.tests === true}
          disabled={!editable}
          onChange={(event) => {
            const checked = event.target.checked;
            edit((d) => ({ ...d, tests: checked }));
          }}
        />{' '}
        Write test stubs
      </label>
      {draft.tests === true && (
        <ul className="hint">
          <li>{feature}</li>
          {unit !== null && <li>{unit}</li>}
        </ul>
      )}
    </section>
  );
}

function StageSection({
  stage,
  drawn,
  marks,
  editable,
  palette,
  edit,
  move,
  remove,
  replace,
  open,
}: {
  stage: DraftStage;
  drawn: Stage;
  marks: string[];
  editable: boolean;
  palette: Palette;
  edit: (edit: (stage: DraftStage) => DraftStage) => void;
  move: (by: -1 | 1) => void;
  remove: () => void;
  replace: () => void;
  open: () => void;
}) {
  const component = palette.components.find((c) => c.class === stage.class);

  return (
    <section className="stage-picked">
      <h2>{drawn.title}</h2>
      <p className="kind">
        {stage.kind === 'pipeline' ? 'a nested pipeline' : stage.kind}
        {stage.class !== undefined && (
          <>
            {' '}
            · <code>{stage.class}</code>
          </>
        )}
      </p>
      {component?.file !== undefined && (
        <p className="where-line">
          <code>
            {component.file}:{component.line}
          </code>
        </p>
      )}
      {marks.length > 0 && (
        <ul className="marks">
          {marks.map((mark, index) => (
            <li key={index}>⚠ {mark}</li>
          ))}
        </ul>
      )}
      <dl>
        <dt>Takes</dt>
        <dd>
          <code>{stage.kind === 'handler' ? (drawn.takes ?? []).join(' | ') : drawn.inputType}</code>
        </dd>
        <dt>Gives</dt>
        <dd>
          <code>{drawn.value.join(' | ') || '—'}</code>
        </dd>
        <dt>Errors</dt>
        <dd>
          <code>{[...drawn.errors, ...(drawn.breaks ? ['⚡ BrokenPipe'] : [])].join(' | ') || 'none'}</code>
        </dd>
      </dl>
      {editable && (
        <>
          <label className="field">
            <span>Name (optional)</span>
            <input
              name="stage-name"
              value={stage.name ?? ''}
              placeholder={drawn.title}
              onChange={(e) => {
                const name = e.target.value;
                edit((s) => named(s, name));
              }}
            />
          </label>
          {(stage.kind === 'step' || stage.kind === 'tee') && stage.class !== undefined && (
            <label className="field">
              <span>Placed as</span>
              <select
                name="stage-kind"
                value={stage.kind}
                onChange={(e) => edit((s) => ({ ...s, kind: e.target.value === 'tee' ? 'tee' : 'step' }))}
              >
                <option value="step">a step: its value goes on</option>
                <option value="tee">a tee: the value goes on unchanged</option>
              </select>
            </label>
          )}
          {(stage.kind === 'all' || stage.kind === 'validateAll') && (
            <TypeField
              label="Into (a class made of the parts' values, by name; empty: none)"
              name="stage-into"
              value={stage.into ?? ''}
              onChange={(into) => edit((s) => madeInto(s, into.trim()))}
              classes={palette.classes}
              only="values"
            />
          )}
          <div className="actions">
            <button onClick={() => move(-1)} title="Move it one place earlier">
              ◀ Earlier
            </button>
            <button onClick={() => move(1)} title="Move it one place later">
              Later ▶
            </button>
            {stage.class !== undefined && <button onClick={replace}>Replace…</button>}
            {stage.parts !== undefined && <button onClick={open}>Open</button>}
            <button className="danger" onClick={remove}>
              Remove
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function PartSection({
  part,
  owner,
  editable,
  palette,
  edit,
}: {
  part: Part;
  owner: DraftStage['kind'];
  editable: boolean;
  palette: Palette;
  edit: (edit: (part: Part) => Part) => void;
}) {
  return (
    <section className="part">
      <h2>{part.name}</h2>
      <p className="kind">
        {owner === 'choose'
          ? 'a choice of a choose'
          : owner === 'all' || owner === 'validateAll'
            ? `a part of an ${owner}: its value under its name`
            : owner === 'tee'
              ? 'the pipeline of a tee'
              : `the pipeline an ${owner} runs for every item`}
      </p>
      {editable && (
        <>
          <label className="field">
            <span>Name</span>
            <input name="part-name" value={part.name} onChange={(e) => edit((p) => ({ ...p, name: e.target.value }))} />
          </label>
          <TypeField
            label="Takes"
            name="part-input"
            value={part.inputType}
            onChange={(inputType) => edit((p) => ({ ...p, inputType }))}
            classes={palette.classes}
          />
        </>
      )}
    </section>
  );
}

function ConstructBoard({
  construct,
  stage,
  selected,
  editable,
  palette,
  editParts,
  open,
  onSelect,
}: {
  construct: DraftStage;
  stage: Stage;
  selected: string | null;
  editable: boolean;
  palette: Palette;
  editParts: (edit: (parts: Part[]) => Part[]) => void;
  open: (index: number) => void;
  onSelect: (id: string | null) => void;
}) {
  const parts = construct.parts ?? [];
  const index = selected !== null && /^[cp]\d+$/.test(selected) ? Number(selected.slice(1)) : null;
  const part = index === null ? undefined : parts[index];
  const word = construct.kind === 'choose' ? 'choice' : 'part';

  return (
    <section className="construct">
      <h2>{stage.title}</h2>
      <p className="kind">
        {construct.kind === 'choose'
          ? 'The choices are tried in order: the first accepting the input gives its value.'
          : 'Every part takes the same input; their values come together by name.'}
      </p>
      {part !== undefined && index !== null ? (
        <>
          <h3>
            {word} {index + 1}: {part.name}
          </h3>
          {editable && (
            <>
              <label className="field">
                <span>Name</span>
                <input
                  name="part-name"
                  value={part.name}
                  onChange={(e) =>
                    editParts((all) => all.map((p, at) => (at === index ? { ...p, name: e.target.value } : p)))
                  }
                />
              </label>
              <TypeField
                label="Takes"
                name="part-input"
                value={part.inputType}
                onChange={(inputType) =>
                  editParts((all) => all.map((p, at) => (at === index ? { ...p, inputType } : p)))
                }
                classes={palette.classes}
              />
            </>
          )}
          <div className="actions">
            <button onClick={() => open(index)}>Open</button>
            {editable && (
              <>
                <button
                  onClick={() => editParts((all) => swap(all, index, index - 1))}
                  disabled={index === 0}
                  title="Move it up"
                >
                  ▲
                </button>
                <button
                  onClick={() => editParts((all) => swap(all, index, index + 1))}
                  disabled={index === parts.length - 1}
                  title="Move it down"
                >
                  ▼
                </button>
                <button
                  className="danger"
                  disabled={parts.length === 1}
                  onClick={() => {
                    editParts((all) => all.filter((_, at) => at !== index));
                    onSelect(null);
                  }}
                >
                  Remove
                </button>
              </>
            )}
          </div>
        </>
      ) : (
        <p className="hint">Pick a {word} to change it; double-click it to add its steps.</p>
      )}
      {editable && (
        <div className="actions">
          <button
            className="add-part"
            onClick={() =>
              editParts((all) => [
                ...all,
                { name: `${word}${all.length + 1}`, inputType: all[0]?.inputType ?? 'mixed', stages: [] },
              ])
            }
          >
            Add a {word}
          </button>
        </div>
      )}
    </section>
  );
}

function AddSection({
  where,
  addConstruct,
  openForm,
}: {
  where: string;
  addConstruct: (kind: Construct) => void;
  openForm: (kind: ComponentKind) => void;
}) {
  return (
    <section className="add">
      <h3>Add {where}</h3>
      <p className="hint">A component of the project: click it in the palette. Or:</p>
      <div className="actions">
        <button className="new-step" onClick={() => openForm('step')}>
          New step…
        </button>
        <button className="new-tee" onClick={() => openForm('tee')}>
          New tee…
        </button>
        <button className="new-handler" onClick={() => openForm('handler')}>
          New error handler…
        </button>
      </div>
      <div className="actions constructs">
        {(Object.keys(CONSTRUCT_LABELS) as Construct[]).map((kind) => (
          <button key={kind} className={`add-${kind}`} onClick={() => addConstruct(kind)}>
            {CONSTRUCT_LABELS[kind]}
          </button>
        ))}
      </div>
    </section>
  );
}

function swap<T>(list: T[], from: number, to: number): T[] {
  const a = list[from];
  const b = list[to];
  if (a === undefined || b === undefined) {
    return list;
  }

  return list.map((item, index) => (index === from ? b : index === to ? a : item));
}

/** A stage with the name it is given; none: the name its class or kind gives it. */
function named(stage: DraftStage, name: string): DraftStage {
  const copy = { ...stage };
  if (name === '') {
    delete copy.name;
  } else {
    copy.name = name;
  }

  return copy;
}

/** An all with the class its values are made into; none: their values by name. */
function madeInto(stage: DraftStage, into: string): DraftStage {
  const copy = { ...stage };
  if (into === '') {
    delete copy.into;
  } else {
    copy.into = into;
  }

  return copy;
}
