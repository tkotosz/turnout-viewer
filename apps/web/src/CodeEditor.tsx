import { phpLanguage } from '@codemirror/lang-php';
import { LanguageSupport } from '@codemirror/language';
import { EditorState, Prec } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, keymap } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';

interface Props {
  /** the code: changed from outside (a piece picked up), the editor shows it */
  value: string;
  onChange: (code: string) => void;
  /** Ctrl+Enter (⌘+Enter) */
  onRun: () => void;
  /** Ctrl+S (⌘+S) */
  onSave: () => void;
}

/**
 * The scratchpad's code editor: CodeMirror, PHP highlighted from the first line (code as typed at
 * the shell's prompt, no `<?php`). Loaded on its own, only when the scratchpad is opened.
 */
export default function CodeEditor({ value, onChange, onRun, onSave }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // the editor is made once: its keys and its listener call what the props say now
  const handlers = useRef({ onChange, onRun, onSave });
  useEffect(() => {
    handlers.current = { onChange, onRun, onSave };
  });

  useEffect(() => {
    if (host.current === null) {
      return;
    }
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        extensions: [
          basicSetup,
          // plain PHP from the first line, without the HTML around a template (and its languages)
          new LanguageSupport(phpLanguage.configure({ top: 'Program' })),
          oneDark,
          // before the default keys (Mod-Enter inserts a blank line there)
          Prec.highest(
            keymap.of([
              { key: 'Mod-Enter', run: () => (handlers.current.onRun(), true) },
              { key: 'Mod-s', preventDefault: true, run: () => (handlers.current.onSave(), true) },
            ]),
          ),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              handlers.current.onChange(update.state.doc.toString());
            }
          }),
          EditorView.contentAttributes.of({ 'aria-label': 'The code' }),
        ],
      }),
    });
    view.current = editor;
    editor.focus();

    return () => {
      view.current = null;
      editor.destroy();
    };
  }, []);

  // the code set from outside (at first, or a piece picked up): shown, unless it is what is shown
  useEffect(() => {
    const editor = view.current;
    if (editor !== null && editor.state.doc.toString() !== value) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    }
  }, [value]);

  return <div className="code-editor" ref={host} />;
}
