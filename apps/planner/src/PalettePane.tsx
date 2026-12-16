import { useState } from 'react';
import type { NewComponent, Palette, PaletteComponent } from './draft.ts';
import { shortTypes } from './draft.ts';

/** A class to place: one of the project's, or one of this plan's new components. */
export type Placeable = PaletteComponent | (NewComponent & { title: string; group: string; added: true });

/**
 * The palette: the project's components and pipelines grouped by namespace, with a filter, this
 * plan's new components first. A click places one on the board (after the chip picked), or puts
 * it in place of the stage being replaced.
 */
export function PalettePane({
  palette,
  added,
  onPick,
  replacing,
}: {
  palette: Palette;
  /** this plan's new components */
  added: NewComponent[];
  onPick: (component: Placeable) => void;
  replacing: boolean;
}) {
  const [filter, setFilter] = useState('');
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (component: Placeable): boolean => {
    const text = `${component.class} ${component.inputType} ${component.value.join(' ')} ${component.errors.join(' ')}`;

    return words.every((word) => text.toLowerCase().includes(word));
  };
  const placeable: Placeable[] = [
    ...added.map((component) => ({
      ...component,
      title: component.class.slice(component.class.lastIndexOf('\\') + 1),
      group: 'New in this plan',
      added: true as const,
    })),
    ...palette.components,
  ].filter(matches);
  const groups = [...new Set(placeable.map((component) => component.group))];

  return (
    <aside className="palette" aria-label="Palette">
      <h2>Palette</h2>
      <p className="hint">
        {replacing ? 'Pick the component to put in its place.' : 'Click one to place it after the chip picked.'}
      </p>
      <input
        className="palette-filter"
        placeholder="Filter: name, type…"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        aria-label="Filter the palette"
      />
      {groups.map((group) => (
        <section key={group}>
          <h3>{group}</h3>
          <ul>
            {placeable
              .filter((component) => component.group === group)
              .map((component) => (
                <li key={component.class}>
                  <button
                    className={`palette-item ${'kind' in component && component.kind === 'pipeline' ? 'is-pipeline' : ''}`}
                    data-class={component.class}
                    title={component.class}
                    onClick={() => onPick(component)}
                  >
                    <b>{component.title}</b>
                    <span>
                      {shortTypes(component.inputType)} → {shortTypes(component.value.join('|') || '—')}
                      {component.errors.length > 0 && (
                        <em className="palette-errors"> + {shortTypes(component.errors.join('|'))}</em>
                      )}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
      {placeable.length === 0 && <p className="hint">Nothing matches.</p>}
      {palette.skipped.length > 0 && (
        <details className="skipped">
          <summary>{palette.skipped.length} classes could not be read</summary>
          <ul>
            {palette.skipped.map((skipped) => (
              <li key={skipped.class}>
                <code>{skipped.class}</code>: {skipped.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </aside>
  );
}
