import { useState } from 'react';
import type { Project, Saved } from './api.ts';
import { type Draft, fileOf, type Palette } from './draft.ts';
import { TypeField } from './TypeField.tsx';

const CLASS = /^[A-Za-z_][A-Za-z0-9_]*(?:\\[A-Za-z_][A-Za-z0-9_]*)+$/;

/** `Place order` as a class name: `PlaceOrder`. */
function pascal(name: string): string {
  return name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() + word.slice(1))
    .join('');
}

/**
 * Where a plan starts: a new one (its name, the class it goes in, the type it takes), or a draft
 * left before, picked up again.
 */
export function NewPlan({
  project,
  palette,
  drafts,
  onStart,
  onOpen,
  onRemove,
}: {
  project: Project;
  palette: Palette;
  drafts: Saved[];
  /** a new plan started; what is wrong with it, if anything */
  onStart: (draft: Draft) => string | null;
  onOpen: (name: string) => void;
  onRemove: (name: string) => void;
}) {
  const [name, setName] = useState('');
  const [className, setClassName] = useState<string | null>(null);
  const [inputType, setInputType] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const prefix = Object.keys(project.namespaces)[0] ?? '';
  const suggested = pascal(name) === '' ? '' : `${prefix}Application\\${pascal(name)}\\${pascal(name)}`;
  const chosen = (className ?? suggested).trim();
  const file = fileOf(chosen, project.namespaces);
  const wrong =
    name.trim() === ''
      ? 'Give it a name.'
      : !CLASS.test(chosen)
        ? 'The class is a full name: Namespace\\Name.'
        : file === null
          ? "The class is outside the project's namespaces (autoload.psr-4)."
          : Object.hasOwn(palette.classes, chosen)
            ? `${chosen} is there already.`
            : inputType.trim() === ''
              ? 'Say what it takes.'
              : null;

  return (
    <div className="start">
      <form
        className="new-plan"
        onSubmit={(event) => {
          event.preventDefault();
          if (wrong === null) {
            setProblem(
              onStart({
                name: name.trim(),
                class: chosen,
                inputType: inputType.trim(),
                stages: [],
                components: [],
                types: [],
                tests: true,
              }),
            );
          }
        }}
      >
        <h2>A new plan</h2>
        <p className="hint">
          A pipeline planned on a board, then written as code by Generate: its class, and an empty class for each new
          component. Planning in <code>{project.root}</code>.
        </p>
        <label className="field">
          <span>Name</span>
          <input name="new-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Place order" />
        </label>
        <label className="field">
          <span>Class</span>
          <input
            name="new-class"
            value={chosen}
            spellCheck={false}
            onChange={(e) => setClassName(e.target.value)}
            placeholder={`${prefix}Application\\PlaceOrder\\PlaceOrder`}
          />
        </label>
        <TypeField label="Takes" name="new-input" value={inputType} onChange={setInputType} classes={palette.classes} />
        <p className="hint">
          Written to <code>{file ?? '—'}</code>.
        </p>
        {problem !== null && <p className="problem">{problem}</p>}
        {wrong !== null && name !== '' && <p className="problem">{wrong}</p>}
        <button type="submit" className="primary" disabled={wrong !== null}>
          Start planning
        </button>
      </form>
      <section className="drafts">
        <h2>Drafts</h2>
        {drafts.length === 0 ? (
          <p className="hint">
            None: a plan is kept as a draft (<code>var/planner/</code>) as the board changes, until it is generated.
          </p>
        ) : (
          <ul>
            {drafts.map((draft) => (
              <li key={draft.name}>
                <button className="open-draft" onClick={() => onOpen(draft.name)}>
                  {draft.name}
                </button>{' '}
                <span className="hint">{new Date(draft.saved * 1000).toLocaleString()}</span>{' '}
                <button className="remove-draft danger" onClick={() => onRemove(draft.name)}>
                  Discard
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
