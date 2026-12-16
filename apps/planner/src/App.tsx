import { type Chip } from '@turnout-viewer/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BoardView } from '../../web/src/BoardView.tsx';
import { api, type Generated, type Project, type Saved } from './api.ts';
import { ComponentForm } from './ComponentForm.tsx';
import {
  type ComponentKind,
  type Construct,
  type Draft,
  type DraftStage,
  inserted,
  type Level,
  namespaceOf,
  type NewComponent,
  type NewType,
  nextId,
  type Palette,
  pipelineAt,
  slug,
  stageAt,
  withNewTypes,
  withStage,
  withStages,
} from './draft.ts';
import { NewPlan } from './NewPlan.tsx';
import { type Placeable, PalettePane } from './PalettePane.tsx';
import { Side } from './Side.tsx';
import { BROKEN_PIPE, itemsOf, parts, planned, union } from './rails.ts';
import { problemMarks, shownAt } from './shown.ts';
import { TypeForm } from './TypeForm.tsx';

/** The draft open: its file's name (`var/planner/<file>.json`) and the plan. */
interface Open {
  file: string;
  draft: Draft;
}

/** Where the new component form adds: after which stage, of the pipeline at which path. */
interface FormAt {
  path: Level[];
  after: string | null | undefined;
  kind: ComponentKind;
  inputType: string;
}

const NOTHING = (): void => {};

/**
 * The planner: a pipeline planned on a board before it is written. The project's components in
 * the palette, the plan's stages on the board (the viewer's), what is picked in the panel with
 * what can be done there; the draft kept as it changes; Generate writes the code.
 */
export function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [palette, setPalette] = useState<Palette | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Saved[]>([]);
  const [open, setOpen] = useState<Open | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState<string>('saved');
  const [path, setPath] = useState<Level[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [form, setForm] = useState<FormAt | null>(null);
  const [typeForm, setTypeForm] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // the draft the address names when the page is opened (the address changes as drafts open)
  const [asked] = useState(() => new URLSearchParams(window.location.search).get('draft'));

  const scan = useCallback(async (): Promise<void> => {
    const answer = await api.palette();
    if (answer.ok) {
      setPalette(answer.data);
    } else {
      setRefused(answer.error);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const [projectAnswer, draftsAnswer] = await Promise.all([api.project(), api.drafts()]);
      if (!projectAnswer.ok) {
        setRefused(projectAnswer.error);

        return;
      }
      setProject(projectAnswer.data);
      setDrafts(draftsAnswer.ok ? draftsAnswer.data : []);
      await scan();
      if (asked !== null) {
        const draft = await api.draft(asked);
        if (draft.ok) {
          setOpen({ file: asked, draft: draft.data });
        }
      }
    })();
  }, [scan, asked]);

  // the draft kept as it changes (not while it is written as code, nor after)
  useEffect(() => {
    if (open === null || !dirty || generated !== null) {
      return;
    }
    const timer = setTimeout(() => {
      void api.save(open.file, open.draft).then((answer) => {
        setSaving(answer.ok ? 'saved' : `not saved: ${answer.error}`);
        if (answer.ok) {
          setDrafts(answer.data);
        }
      });
    }, 300);

    return () => clearTimeout(timer);
  }, [open, dirty, generated]);

  // the address says which draft is open: a reload opens it again
  useEffect(() => {
    if (palette === null) {
      // still loading: the draft the address names is opened first
      return;
    }
    const query = open === null || generated !== null ? '' : `?draft=${encodeURIComponent(open.file)}`;
    window.history.replaceState(null, '', `/${query}`);
  }, [open, generated, palette]);

  const change = useCallback((edit: (draft: Draft) => Draft): void => {
    setOpen((current) => (current === null ? current : { ...current, draft: edit(current.draft) }));
    setDirty(true);
    setSaving('saving…');
  }, []);

  // the project's classes and the plan's new types: what type fields offer and the rails know
  const known = useMemo(
    () => (palette === null || open === null ? palette : withNewTypes(palette, open.draft.types ?? [])),
    [palette, open],
  );
  const plannedNow = useMemo(
    () => (open === null || known === null ? null : planned(open.draft, known)),
    [open, known],
  );
  const shown = useMemo(() => (plannedNow === null ? null : shownAt(plannedNow.pipeline, path)), [plannedNow, path]);
  const fromPhpstan = useMemo(
    () => (generated === null || open === null ? null : problemMarks(generated, open.draft)),
    [generated, open],
  );
  const marks = useMemo(() => {
    const all = new Map(plannedNow?.marks ?? []);
    for (const [id, said] of fromPhpstan?.marks ?? []) {
      all.set(id, [...(all.get(id) ?? []), ...said]);
    }

    return all;
  }, [plannedNow, fromPhpstan]);

  const goTo = (to: Level[]): void => {
    setPath(to);
    setSelected(null);
    setReplacing(null);
    setForm(null);
    setTypeForm(false);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || (event.target instanceof HTMLElement && event.target.closest('input, select'))) {
        return;
      }
      if (replacing !== null || form !== null || typeForm) {
        setReplacing(null);
        setForm(null);
        setTypeForm(false);
      } else if (path.length > 0) {
        goTo(path.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKey);

    return () => window.removeEventListener('keydown', onKey);
  }, [path, replacing, form, typeForm]);

  if (refused !== null) {
    return (
      <div className="app">
        <header className="bar">
          <b className="brand">Turnout planner</b>
        </header>
        <p className="empty problem">{refused}</p>
      </div>
    );
  }
  if (project === null || palette === null || known === null) {
    return <p className="empty">Loading…</p>;
  }

  const here = open === null ? null : pipelineAt(open.draft, path);
  const construct = open === null ? null : stageAt(open.draft, path);
  /** Where a new stage goes: after the stage picked, at the start (the input picked), or at the end. */
  const after: string | null | undefined =
    selected === 'input'
      ? null
      : here?.stages.some((stage) => stage.id === selected)
        ? (selected ?? undefined)
        : undefined;
  /** What the rails carry where a new stage goes. */
  const railHere = (): { value: string[]; errors: string[] } => {
    if (open === null || here === null) {
      return { value: [], errors: [] };
    }
    const until =
      after === undefined ? here.stages.length : after === null ? 0 : here.stages.findIndex((s) => s.id === after) + 1;
    const worked = planned({ ...open.draft, inputType: here.inputType, stages: here.stages.slice(0, until) }, known);

    return { value: worked.value, errors: worked.errors };
  };
  const add = (stage: DraftStage): void => {
    change((draft) => withStages(draft, path, (stages) => inserted(stages, stage, after)));
    setSelected(stage.id);
  };
  const kindOf = (component: Placeable): DraftStage['kind'] => {
    if ('added' in component) {
      return component.kind;
    }
    if (component.kind === 'pipeline') {
      return 'pipeline';
    }

    // a component taking domain errors only is a handler
    return parts(component.inputType).every((type) => known.classes[type]?.error === true) ? 'handler' : 'step';
  };
  const pick = (component: Placeable): void => {
    if (open === null || generated !== null || here === null) {
      return;
    }
    if (replacing !== null) {
      change((draft) =>
        withStage(draft, path, replacing, (stage) => ({ ...stage, class: component.class, kind: kindOf(component) })),
      );
      setSelected(replacing);
      setReplacing(null);

      return;
    }
    add({ id: nextId(open.draft), kind: kindOf(component), class: component.class });
  };
  const addConstruct = (kind: Construct): void => {
    if (open === null) {
      return;
    }
    const { value } = railHere();
    const each = kind === 'each' || kind === 'validateEach';
    const inputType = each ? union(itemsOf(value)) : value.length > 0 ? union(value) : 'mixed';
    const name = {
      choose: 'choice1',
      all: 'part1',
      validateAll: 'part1',
      each: 'item',
      validateEach: 'item',
      tee: 'tee',
    }[kind];
    add({ id: nextId(open.draft), kind, parts: [{ name, inputType, stages: [] }] });
  };
  const openForm = (kind: ComponentKind): void => {
    setTypeForm(false);
    const { value, errors } = railHere();
    setForm({
      path,
      after,
      kind,
      inputType: kind === 'handler' ? union(errors.filter((error) => error !== BROKEN_PIPE)) : union(value),
    });
  };
  const created = (component: NewComponent): void => {
    if (open === null || form === null) {
      return;
    }
    const stage: DraftStage = { id: nextId(open.draft), kind: component.kind, class: component.class };
    change((draft) => ({
      ...withStages(draft, form.path, (stages) => inserted(stages, stage, form.after)),
      components: [...draft.components, component],
    }));
    setSelected(stage.id);
    setForm(null);
  };
  const addType = (type: NewType): void => {
    change((draft) => ({ ...draft, types: [...(draft.types ?? []), type] }));
    setTypeForm(false);
  };
  const removeType = (name: string): void => {
    change((draft) => ({ ...draft, types: (draft.types ?? []).filter((type) => type.class !== name) }));
  };
  /** A class there is already: the project's, or one of the plan's new components or types. */
  const taken = (name: string): boolean =>
    open !== null &&
    (Object.hasOwn(known.classes, name) ||
      Object.hasOwn(palette.classes, name) ||
      open.draft.components.some((component) => component.class === name) ||
      (open.draft.types ?? []).some((type) => type.class === name));
  const onOpen = (chip: Chip): void => {
    if (open === null) {
      return;
    }
    if (construct !== null) {
      const index = Number(chip.id.slice(1));
      if (/^[cp]\d+$/.test(chip.id)) {
        goTo([...path.slice(0, -1), { stage: construct.id, part: index }]);
      }

      return;
    }
    const stage = here?.stages.find((s) => s.id === chip.id);
    if (stage?.parts === undefined || stage.parts.length === 0) {
      return;
    }
    goTo([
      ...path,
      ['choose', 'all', 'validateAll'].includes(stage.kind) ? { stage: stage.id } : { stage: stage.id, part: 0 },
    ]);
  };
  const generate = async (): Promise<void> => {
    if (open === null || plannedNow === null) {
      return;
    }
    setGenerating(true);
    setFailed(null);
    const answer = await api.generate(open.file, open.draft, plannedNow.value, plannedNow.errors);
    setGenerating(false);
    if (!answer.ok) {
      setFailed(answer.error);

      return;
    }
    setGenerated(answer.data);
    setDrafts((saved) => saved.filter((draft) => draft.name !== open.file));
    void scan();
  };
  const close = (): void => {
    setOpen(null);
    setGenerated(null);
    setFailed(null);
    setDirty(false);
    goTo([]);
    void api.drafts().then((answer) => answer.ok && setDrafts(answer.data));
  };
  const startPlan = (draft: Draft): string | null => {
    const file = slug(draft.name);
    if (drafts.some((saved) => saved.name === file)) {
      return `A draft named ${file} is there already: open it, or give another name.`;
    }
    setOpen({ file, draft });
    setDirty(true);
    goTo([]);

    return null;
  };
  const openDraft = async (name: string): Promise<void> => {
    const answer = await api.draft(name);
    if (answer.ok) {
      setOpen({ file: name, draft: answer.data });
      setDirty(false);
      setSaving('saved');
      goTo([]);
    }
  };
  const removeDraft = async (name: string): Promise<void> => {
    const answer = await api.remove(name);
    if (answer.ok) {
      setDrafts(answer.data);
    }
  };

  return (
    <div className="app planner">
      <header className="bar">
        <b className="brand">Turnout planner</b>
        {open !== null && (
          <>
            <span className="plan-name">{open.draft.name}</span>
            <span className="saving" data-saving={saving}>
              {generated !== null ? 'generated: the draft is removed' : `draft ${open.file}: ${saving}`}
            </span>
            {generated === null && (
              <button className="generate primary" disabled={generating} onClick={() => void generate()}>
                {generating ? 'Generating…' : 'Generate'}
              </button>
            )}
            <button className="close-plan" onClick={close}>
              {generated === null ? 'Close' : 'Plan another'}
            </button>
          </>
        )}
        <button className="rescan" onClick={() => void scan()} title="Scan the project's classes again">
          Scan again
        </button>
      </header>
      {open !== null && shown !== null && (
        <nav className="crumbs" aria-label="Where you are">
          {shown.crumbs.map((crumb, index) =>
            index < shown.crumbs.length - 1 ? (
              <span key={index}>
                <button onClick={() => goTo(crumb.to)}>{crumb.title}</button>
                <i>›</i>
              </span>
            ) : (
              <b key={index}>{crumb.title}</b>
            ),
          )}
          {shown.board.note !== undefined && <em className="note">{shown.board.note}</em>}
          {replacing !== null && (
            <em className="note replacing">Pick the component to put in its place (Esc: keep it)</em>
          )}
        </nav>
      )}
      <main className="work">
        <PalettePane
          palette={palette}
          added={generated === null ? (open?.draft.components ?? []) : []}
          onPick={pick}
          replacing={replacing !== null}
        />
        <div className="stage">
          {open === null || shown === null ? (
            <NewPlan
              project={project}
              palette={palette}
              drafts={drafts}
              onStart={startPlan}
              onOpen={(name) => void openDraft(name)}
              onRemove={(name) => void removeDraft(name)}
            />
          ) : (
            <BoardView
              board={shown.board}
              selected={shown.board.chips.find((chip) => chip.id === selected) ?? null}
              onSelect={(chip) => setSelected(chip?.id ?? null)}
              onOpen={onOpen}
              ran={null}
              carried={null}
              current={null}
              stepping={false}
              pickedWire={null}
              onPickWire={NOTHING}
              marks={marks}
            />
          )}
        </div>
        {open !== null && shown !== null && plannedNow !== null && (
          <aside className="panel side">
            {typeForm ? (
              <TypeForm
                planNamespace={namespaceOf(open.draft.class)}
                classes={known.classes}
                taken={taken}
                namespaces={project.namespaces}
                onCreate={addType}
                onCancel={() => setTypeForm(false)}
              />
            ) : form !== null ? (
              <ComponentForm
                start={{
                  kind: form.kind,
                  namespace: `${namespaceOf(open.draft.class)}\\Component`,
                  inputType: form.inputType,
                }}
                classes={known.classes}
                taken={taken}
                namespaces={project.namespaces}
                onCreate={created}
                onCancel={() => setForm(null)}
              />
            ) : (
              <Side
                draft={open.draft}
                path={path}
                shown={shown}
                planned={plannedNow}
                marks={marks}
                selected={selected}
                palette={known}
                project={project}
                generated={generated}
                rest={fromPhpstan?.rest ?? []}
                failed={failed}
                change={change}
                addConstruct={addConstruct}
                openForm={openForm}
                openTypeForm={() => {
                  setForm(null);
                  setTypeForm(true);
                }}
                removeType={removeType}
                onReplace={(id) => setReplacing(id)}
                onSelect={setSelected}
                goTo={goTo}
              />
            )}
          </aside>
        )}
      </main>
    </div>
  );
}
