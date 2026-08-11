import { StateEffect, StateField, type Extension, type Range, type Text } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import type { ParseError } from '$lib/types';

/** What the rest of the page marks in the text. Lines are 1-based. */
export interface Marks {
	errors: ParseError[];
	activeLine: number | null; // the instruction pointed at in the grid
}

export const setMarks = StateEffect.define<Marks>();

const errorText = Decoration.mark({ class: 'cm-error' });
const errorLine = Decoration.line({ class: 'cm-error-line' });
const activeLine = Decoration.line({ class: 'cm-grid-line' });

function decorate(doc: Text, marks: Marks): DecorationSet {
	const ranges: Range<Decoration>[] = [];
	if (marks.activeLine !== null && marks.activeLine <= doc.lines) {
		ranges.push(activeLine.range(doc.line(marks.activeLine).from));
	}
	for (const error of marks.errors) {
		if (error.line > doc.lines) continue;
		const line = doc.line(error.line);
		const from = Math.min(line.from + error.from, line.to);
		const to = Math.min(line.from + error.to, line.to);
		ranges.push(errorLine.range(line.from));
		if (from < to) ranges.push(errorText.range(from, to));
	}
	return Decoration.set(ranges, true);
}

export const marksField: Extension = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update(decorations, transaction) {
		for (const effect of transaction.effects) {
			if (effect.is(setMarks)) return decorate(transaction.newDoc, effect.value);
		}
		return decorations.map(transaction.changes);
	},
	provide: (field) => EditorView.decorations.from(field)
});
