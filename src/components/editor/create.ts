// Everything that needs CodeMirror. Loaded after the page is on screen, and never on phones.
import { EditorState, Transaction } from '@codemirror/state';
import {
	EditorView,
	drawSelection,
	highlightActiveLine,
	keymap,
	lineNumbers,
	placeholder
} from '@codemirror/view';
import {
	defaultKeymap,
	history,
	historyKeymap,
	indentLess,
	indentMore,
	isolateHistory
} from '@codemirror/commands';
import { mips } from './mips';
import { marksField, setMarks, type Marks } from './marks';

const INDENT = '    ';

const theme = EditorView.theme({
	'&': { height: '100%', fontSize: '0.8125rem', backgroundColor: 'transparent' },
	'&.cm-focused': { outline: 'none' },
	'.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
	'.cm-content': { padding: '0.5rem 0', caretColor: 'var(--text-primary)' },
	'.cm-line': { padding: '0 0.75rem 0 0.5rem' },
	'.cm-gutters': {
		backgroundColor: 'transparent',
		color: 'var(--text-tertiary)',
		border: 'none',
		fontSize: '0.6875rem'
	},
	'.cm-gutterElement': { lineHeight: '1.3rem' },
	// Room for two digits, so the text only moves once in the rare program with a hundred lines
	'.cm-lineNumbers .cm-gutterElement': { padding: '0 0.25rem 0 0.5rem', minWidth: '1.625rem' },
	'.cm-cursor': { borderLeftColor: 'var(--text-primary)', borderLeftWidth: '1.5px' },
	'.cm-activeLine': { backgroundColor: 'transparent' },
	'&.cm-focused .cm-activeLine': { backgroundColor: 'var(--row-highlight)' },
	'.cm-line.cm-grid-line': { backgroundColor: 'var(--row-highlight)' },
	'.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
		{ backgroundColor: 'var(--selection)' },
	'.cm-placeholder': { color: 'var(--text-tertiary)' },
	'.cm-error': {
		textDecoration: 'underline wavy var(--error-color)',
		textUnderlineOffset: '3px'
	},
	'.cm-warning': {
		textDecoration: 'underline wavy var(--worse)',
		textUnderlineOffset: '3px'
	},
	'.cm-line.cm-error-line': { backgroundColor: 'var(--error-bg)' },
	'.cm-tooltip': {
		backgroundColor: 'var(--bg-tertiary)',
		border: '1px solid var(--border-strong)',
		borderRadius: '4px',
		overflow: 'hidden'
	},
	'.cm-tooltip.cm-tooltip-autocomplete > ul': {
		fontFamily: 'var(--font-mono)',
		fontSize: '0.75rem',
		maxHeight: '11rem'
	},
	'.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '0.2rem 0.5rem' },
	'.cm-tooltip-autocomplete ul li[aria-selected]': {
		backgroundColor: 'var(--accent-fill)',
		color: 'white'
	},
	'.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '700' },
	'.cm-completionDetail': { fontStyle: 'normal', opacity: '0.75' }
});

export interface EditorOptions {
	parent: HTMLElement;
	code: string;
	onChange: (code: string) => void;
	onCaretLine: (line: number | null) => void;
	onLeave: () => void; // Escape was pressed with nothing left to close
}

export function createEditor(options: EditorOptions) {
	const view = new EditorView({
		parent: options.parent,
		state: EditorState.create({
			doc: options.code,
			extensions: [
				mips,
				marksField,
				lineNumbers(),
				history(),
				drawSelection(),
				highlightActiveLine(),
				EditorView.lineWrapping,
				placeholder('ADDI $1, $0, 10'),
				EditorView.contentAttributes.of({ 'aria-label': 'Program' }),
				keymap.of([
					{
						key: 'Tab',
						run: (v) => {
							if (!v.state.selection.main.empty) return indentMore(v);
							v.dispatch(v.state.replaceSelection(INDENT), { userEvent: 'input' });
							return true;
						}
					},
					{ key: 'Shift-Tab', run: indentLess },
					{
						key: 'Escape',
						run: (v) => {
							if (v.state.selection.main.empty) options.onLeave();
							return false;
						}
					},
					...defaultKeymap,
					...historyKeymap
				]),
				EditorView.updateListener.of((update) => {
					if (update.docChanged) options.onChange(update.state.doc.toString());
					if (update.selectionSet || update.docChanged || update.focusChanged) {
						const { state } = update;
						options.onCaretLine(
							update.view.hasFocus
								? state.doc.lineAt(state.selection.main.head).number
								: null
						);
					}
				}),
				theme
			]
		})
	});

	return {
		/** Replaces the whole text as one step that can be undone. */
		setCode(code: string) {
			if (code === view.state.doc.toString()) return;
			view.dispatch({
				changes: { from: 0, to: view.state.doc.length, insert: code },
				selection: { anchor: 0 },
				scrollIntoView: true,
				annotations: [isolateHistory.of('full'), Transaction.userEvent.of('input.replace')]
			});
		},
		setMarks(marks: Marks) {
			view.dispatch({ effects: setMarks.of(marks) });
		},
		goToLine(line: number) {
			const { doc } = view.state;
			const { to } = doc.line(Math.min(Math.max(line, 1), doc.lines));
			view.dispatch({ selection: { anchor: to }, scrollIntoView: true });
			view.focus();
		},
		destroy() {
			view.destroy();
		}
	};
}

export type Editor = ReturnType<typeof createEditor>;
