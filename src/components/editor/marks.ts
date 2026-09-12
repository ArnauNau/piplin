import { StateEffect, StateField, type Extension, type Range, type Text } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import type { Remark } from '$lib/types';

/** What the rest of the page marks in the text. Lines are 1-based. */
export interface Marks {
	errors: Remark[];
	warnings: Remark[];
	activeLine: number | null; // the instruction pointed at in the grid
}

export const setMarks = StateEffect.define<Marks>();

const errorText = Decoration.mark({ class: 'cm-error' });
const errorLine = Decoration.line({ class: 'cm-error-line' });
const warningText = Decoration.mark({ class: 'cm-warning' });
const activeLine = Decoration.line({ class: 'cm-grid-line' });

function decorate(doc: Text, marks: Marks): DecorationSet {
	const ranges: Range<Decoration>[] = [];
	if (marks.activeLine !== null && marks.activeLine <= doc.lines) {
		ranges.push(activeLine.range(doc.line(marks.activeLine).from));
	}
	const underline = ({ line: number, from, to }: Remark, decoration: Decoration) => {
		if (number > doc.lines) return;
		const line = doc.line(number);
		const start = Math.min(line.from + from, line.to);
		const end = Math.min(line.from + to, line.to);
		if (start < end) ranges.push(decoration.range(start, end));
	};
	for (const error of marks.errors) {
		if (error.line <= doc.lines) ranges.push(errorLine.range(doc.line(error.line).from));
		underline(error, errorText);
	}
	for (const warning of marks.warnings) underline(warning, warningText);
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
