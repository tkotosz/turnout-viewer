import { describe, expect, it } from 'vitest';
import { railColor } from '../src/BoardView';

describe('railColor', () => {
  it('colors a value rail by its scalar type', () => {
    expect(railColor('value', ['string'])).toBe('var(--t-string)');
    expect(railColor('value', ['User'])).toBe('var(--t-other)');
  });

  it('reads through a list or an iterable of a scalar', () => {
    expect(railColor('value', ['list<int>'])).toBe('var(--t-int)');
    expect(railColor('value', ['iterable<string>'])).toBe('var(--t-string)');
    expect(railColor('value', ['iterable<User>'])).toBe('var(--t-other)');
  });

  it('keeps the input grey and errors red', () => {
    expect(railColor('input', ['string'])).toBe('var(--muted)');
    expect(railColor('error', ['string'])).toBe('var(--bad)');
  });
});
