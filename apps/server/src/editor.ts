// The address the viewer opens a step's file with, in an editor.

/** The editors known by name: `{path}` is the file's whole path. */
const EDITORS: Record<string, string> = {
  vscode: 'vscode://file{path}:{line}',
  zed: 'zed://file{path}:{line}',
  phpstorm: 'phpstorm://open?file={path}&line={line}',
};

/**
 * The address opening a file at a line, `{file}` (relative to the project) and `{line}` left for
 * the viewer to fill; null for no editor, or one needing the project's folder when none is given.
 */
export function editorLink(editor: string, root: string): string | null {
  if (editor === '') {
    return null;
  }
  const address = EDITORS[editor] ?? editor;
  if (!address.includes('{line}') || (!address.includes('{path}') && !address.includes('{file}'))) {
    return null;
  }
  if (address.includes('{path}') && root === '') {
    return null;
  }

  return address.replaceAll('{path}', `${root.replace(/\/+$/, '')}/{file}`);
}
