import { useState } from 'react';
import { type ClassInfo, type ComponentKind, fileOf, type NewComponent } from './draft.ts';
import { parts } from './rails.ts';
import { TypeField } from './TypeField.tsx';

const NAME = /^[A-Z][A-Za-z0-9_]*$/;
const NAMESPACE = /^[A-Za-z_][A-Za-z0-9_]*(?:\\[A-Za-z_][A-Za-z0-9_]*)*$/;

/**
 * A new component: its name and kind, the type it takes, the value it gives, the domain errors it
 * gives, whether it is marked #[NoThrow], and the namespace it goes in (its folder shown: where
 * Generate writes it).
 */
export function ComponentForm({
  start,
  classes,
  taken,
  namespaces,
  onCreate,
  onCancel,
}: {
  start: { kind: ComponentKind; namespace: string; inputType: string };
  classes: Record<string, ClassInfo>;
  /** the classes there are already (the project's, the plan's new ones): a new one is none of them */
  taken: (name: string) => boolean;
  namespaces: Record<string, string[]>;
  onCreate: (component: NewComponent) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [namespace, setNamespace] = useState(start.namespace);
  const [kind, setKind] = useState<ComponentKind>(start.kind);
  const [inputType, setInputType] = useState(start.inputType);
  const [value, setValue] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [otherError, setOtherError] = useState('');
  const [noThrow, setNoThrow] = useState(false);
  const full = `${namespace}\\${name}`;
  const file = fileOf(full, namespaces);
  const errorClasses = Object.entries(classes)
    .filter(([, info]) => info.error && info.kind === 'class')
    .sort(([a, x], [b, y]) => Number(y.project) - Number(x.project) || a.localeCompare(b))
    .map(([className]) => className);
  const wrong = !NAME.test(name)
    ? 'A name is a class name: a capital letter, then letters, digits and _.'
    : !NAMESPACE.test(namespace)
      ? 'The namespace is names separated by \\.'
      : file === null
        ? "The namespace is outside the project's own (autoload.psr-4)."
        : taken(full)
          ? `${full} is there already.`
          : inputType.trim() === ''
            ? 'Say what it takes.'
            : kind !== 'tee' && value.trim() === ''
              ? 'Say what it gives (void when nothing).'
              : null;
  const create = (): void => {
    const extra = otherError.trim() === '' ? [] : parts(otherError);
    onCreate({
      class: full,
      kind,
      inputType: inputType.trim(),
      value: kind === 'tee' ? [] : parts(value),
      errors: [...new Set([...errors, ...extra])],
      noThrow,
    });
  };

  return (
    <form
      className="component-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (wrong === null) {
          create();
        }
      }}
    >
      <h3>New component</h3>
      <label className="field">
        <span>Name</span>
        <input name="component-name" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      </label>
      <fieldset className="kinds">
        {(['step', 'tee', 'handler'] as const).map((option) => (
          <label key={option}>
            <input type="radio" name="component-kind" checked={kind === option} onChange={() => setKind(option)} />{' '}
            {option === 'handler' ? 'error handler' : option}
          </label>
        ))}
      </fieldset>
      <TypeField
        label={kind === 'handler' ? 'Takes (the errors it handles)' : 'Takes'}
        name="component-input"
        value={inputType}
        onChange={setInputType}
        classes={classes}
        {...(kind === 'handler' ? { only: 'errors' as const } : {})}
      />
      {kind !== 'tee' && (
        <TypeField
          label="Gives"
          name="component-value"
          value={value}
          onChange={setValue}
          classes={classes}
          only="values"
        />
      )}
      <fieldset className="errors">
        <legend>Domain errors it gives</legend>
        {errorClasses.map((error) => (
          <label key={error} title={error}>
            <input
              type="checkbox"
              checked={errors.includes(error)}
              onChange={(event) =>
                setErrors(event.target.checked ? [...errors, error] : errors.filter((e) => e !== error))
              }
            />{' '}
            {classes[error]?.short ?? error}
          </label>
        ))}
        <TypeField label="Others" value={otherError} onChange={setOtherError} classes={classes} only="errors" />
      </fieldset>
      <label className="check">
        <input
          type="checkbox"
          name="component-nothrow"
          checked={noThrow}
          onChange={(e) => setNoThrow(e.target.checked)}
        />{' '}
        <code>#[NoThrow]</code>: it throws nothing
      </label>
      <label className="field">
        <span>Namespace</span>
        <input name="component-namespace" value={namespace} onChange={(event) => setNamespace(event.target.value)} />
      </label>
      <p className="hint">
        Written to <code>{file ?? '—'}</code> by Generate.
      </p>
      {wrong !== null && name !== '' && <p className="problem">{wrong}</p>}
      <div className="actions">
        <button type="submit" className="primary" disabled={wrong !== null}>
          Add it
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
