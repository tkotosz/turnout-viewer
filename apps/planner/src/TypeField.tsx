import { useId } from 'react';
import type { ClassInfo } from './draft.ts';

/** PHP's own types offered beside the project's classes. */
export const PHP_TYPES = ['string', 'int', 'float', 'bool', 'array', 'mixed', 'null'];

/**
 * A type, written (`Shop\Domain\Order`, `list<Shop\Domain\Item>`, `?string`), the project's
 * classes and PHP's own types offered as it is typed.
 */
export function TypeField({
  label,
  value,
  onChange,
  classes,
  only,
  name,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  classes: Record<string, ClassInfo>;
  /** which classes to offer: errors only, or none of them */
  only?: 'errors' | 'values';
  /** the field's name, for tests and forms */
  name?: string;
}) {
  const list = useId();
  const offered = Object.entries(classes)
    .filter(([, info]) => (only === 'errors' ? info.error : only === 'values' ? !info.error : true))
    .sort(([a, x], [b, y]) => Number(y.project) - Number(x.project) || a.localeCompare(b))
    .map(([name]) => name);

  return (
    <label className="field">
      <span>{label}</span>
      <input
        name={name}
        value={value}
        list={list}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id={list}>
        {[...offered, ...(only === 'errors' ? [] : PHP_TYPES)].map((type) => (
          <option key={type} value={type} />
        ))}
      </datalist>
    </label>
  );
}
