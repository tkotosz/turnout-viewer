import { useState } from 'react';
import { type ClassInfo, type Field, fileOf, type NewType, type TypeKind } from './draft.ts';
import { TypeField } from './TypeField.tsx';

const NAME = /^[A-Z][A-Za-z0-9_]*$/;
const NAMESPACE = /^[A-Za-z_][A-Za-z0-9_]*(?:\\[A-Za-z_][A-Za-z0-9_]*)*$/;
const FIELD = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The namespace a new type goes in at first: the plan's `Data` or `Error` namespace. */
const startingNamespace = (planNamespace: string, kind: TypeKind): string =>
  `${planNamespace}\\${kind === 'error' ? 'Error' : 'Data'}`;

/**
 * A new type: a data class or a domain error, its name, its fields (a name and a type each, in
 * order), and the namespace it goes in (its folder shown: where Generate writes it).
 */
export function TypeForm({
  planNamespace,
  classes,
  taken,
  namespaces,
  onCreate,
  onCancel,
}: {
  /** the namespace of the plan's class: its `Data` and `Error` namespaces are offered first */
  planNamespace: string;
  classes: Record<string, ClassInfo>;
  /** the classes there are already (the project's, the plan's new ones): a new one is none of them */
  taken: (name: string) => boolean;
  namespaces: Record<string, string[]>;
  onCreate: (type: NewType) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<TypeKind>('data');
  const [namespace, setNamespace] = useState(startingNamespace(planNamespace, 'data'));
  const [fields, setFields] = useState<Field[]>([{ name: '', type: '' }]);
  const full = `${namespace}\\${name}`;
  const file = fileOf(full, namespaces);
  // a row left empty is no field
  const given = fields.filter((field) => field.name.trim() !== '' || field.type.trim() !== '');
  const fieldNames = given.map((field) => field.name.trim());
  const wrong = !NAME.test(name)
    ? 'A name is a class name: a capital letter, then letters, digits and _.'
    : !NAMESPACE.test(namespace)
      ? 'The namespace is names separated by \\.'
      : file === null
        ? "The namespace is outside the project's own (autoload.psr-4)."
        : taken(full)
          ? `${full} is there already.`
          : given.some((field) => !FIELD.test(field.name.trim()) || field.name.trim() === 'this')
            ? "A field's name is a variable's, without the $: letters, digits and _."
            : given.some((field) => field.type.trim() === '')
              ? 'Say the type of each field.'
              : new Set(fieldNames).size !== fieldNames.length
                ? 'Two fields have the same name.'
                : null;
  const changeKind = (next: TypeKind): void => {
    // the namespace follows the kind until it is changed by hand
    if (namespace === startingNamespace(planNamespace, kind)) {
      setNamespace(startingNamespace(planNamespace, next));
    }
    setKind(next);
  };
  const setField = (index: number, change: Partial<Field>): void =>
    setFields(fields.map((field, at) => (at === index ? { ...field, ...change } : field)));

  return (
    <form
      className="type-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (wrong === null) {
          onCreate({
            class: full,
            kind,
            fields: given.map((field) => ({ name: field.name.trim(), type: field.type.trim() })),
          });
        }
      }}
    >
      <h3>New type</h3>
      <label className="field">
        <span>Name</span>
        <input name="type-name" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      </label>
      <fieldset className="kinds">
        {(['data', 'error'] as const).map((option) => (
          <label key={option}>
            <input type="radio" name="type-kind" checked={kind === option} onChange={() => changeKind(option)} />{' '}
            {option === 'error' ? 'domain error' : 'data class'}
          </label>
        ))}
      </fieldset>
      <fieldset className="fields">
        <legend>Fields, in order</legend>
        {fields.map((field, index) => (
          <div className="type-field" key={index}>
            <label className="field">
              <span>Name</span>
              <input
                name={`field-name-${index}`}
                value={field.name}
                spellCheck={false}
                onChange={(event) => setField(index, { name: event.target.value })}
              />
            </label>
            <TypeField
              label="Type"
              name={`field-type-${index}`}
              value={field.type}
              onChange={(type) => setField(index, { type })}
              classes={classes}
            />
            <button
              type="button"
              className="remove-field"
              title="Remove this field"
              onClick={() => setFields(fields.filter((_, at) => at !== index))}
            >
              Remove
            </button>
          </div>
        ))}
        <button type="button" className="add-field" onClick={() => setFields([...fields, { name: '', type: '' }])}>
          Add a field
        </button>
      </fieldset>
      <label className="field">
        <span>Namespace</span>
        <input name="type-namespace" value={namespace} onChange={(event) => setNamespace(event.target.value)} />
      </label>
      <p className="hint">
        Written to <code>{file ?? '—'}</code> by Generate
        {kind === 'error' ? ', implementing DomainError' : ''}.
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
