import { describe, expect, it } from 'vitest';
import { editorLink } from '../src/editor.ts';

describe('the address opening a file in the editor', () => {
  it('is none unless an editor is given', () => {
    expect(editorLink('', '/work/app')).toBeNull();
  });

  it('knows a few editors by name, the file made whole with the project folder', () => {
    expect(editorLink('vscode', '/work/app/')).toBe('vscode://file/work/app/{file}:{line}');
    expect(editorLink('zed', '/work/app')).toBe('zed://file/work/app/{file}:{line}');
    expect(editorLink('phpstorm', '/work/app')).toBe('phpstorm://open?file=/work/app/{file}&line={line}');
  });

  it('takes any address with its places, and refuses one it cannot fill', () => {
    expect(editorLink('editor://{file}#{line}', '')).toBe('editor://{file}#{line}');
    expect(editorLink('notepad', '/work/app')).toBeNull();
    expect(editorLink('vscode', ''), 'a whole path needs the project folder').toBeNull();
  });
});
