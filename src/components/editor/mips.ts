import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import {
	acceptCompletion,
	autocompletion,
	closeCompletion,
	moveCompletionSelection,
	type CompletionContext,
	type CompletionResult
} from '@codemirror/autocomplete';
import { keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { commentStart } from '$lib/source';
import { directives, instructionDocs } from '$lib/instructionData';

const language = StreamLanguage.define<{ seenOpcode: boolean }>({
	name: 'mips',
	startState: () => ({ seenOpcode: false }),
	token(stream, state) {
		if (stream.sol()) state.seenOpcode = false;
		if (stream.eatSpace()) return null;
		if (stream.match(/^(#|\/\/).*/)) return 'comment';
		if (!state.seenOpcode) {
			if (stream.match(/^[\w.$]+\s*:/)) return 'labelName';
			if (stream.match(/^[\w.]+/)) {
				state.seenOpcode = true;
				return 'keyword';
			}
		}
		if (stream.match(/^"(\\.|[^"\\])*"?/)) return 'string';
		if (stream.match(/^(\$\w+|[rx]([12]?\d|3[01])\b)/i)) return 'variableName';
		if (stream.match(/^[+-]?(0x[\da-f]+|\d+)\b/i)) return 'number';
		if (stream.match(/^[\w.]+/)) return 'labelName';
		stream.next();
		return null;
	},
	languageData: { commentTokens: { line: '#' } }
});

const highlighting = HighlightStyle.define([
	{ tag: tags.comment, color: 'var(--text-tertiary)' },
	{ tag: tags.keyword, fontWeight: '600' },
	{ tag: tags.labelName, color: 'var(--accent-light)' },
	{ tag: [tags.number, tags.string], color: 'var(--text-secondary)' }
]);

const opcodeOptions = Object.values(instructionDocs).map((doc) => ({
	label: doc.name,
	detail: doc.format.slice(doc.name.length).trim()
}));
const directiveOptions = directives.map(({ name, format }) => ({
	label: name,
	detail: format.slice(name.length).trim()
}));
const lowercaseOptions = opcodeOptions.map((o) => ({ ...o, label: o.label.toLowerCase() }));

/** What comes before a label, which is the last operand: b x, beqz $1, x, beq $1, $2, x, la $1, x */
const LABEL_OPERAND =
	/\b(?:(?:j|jal|b)\s+|(?:la|b\w*z(?:al)?)\s+[^\s,]+[\s,]+|b(?:eq|ne|[lg][te]u?)\s+[^\s,]+[\s,]+[^\s,]+[\s,]+)([\w.]*)$/i;

/** True when the only thing left to suggest is what is already written. */
function isComplete(typed: string, names: string[]): boolean {
	const matches = names.filter((name) => name.startsWith(typed));
	return matches.length === 1 && matches[0] === typed;
}

function complete(context: CompletionContext): CompletionResult | null {
	const line = context.state.doc.lineAt(context.pos);
	const before = line.text.slice(0, context.pos - line.from);
	if (commentStart(before) < before.length) return null;

	const directive = before.match(/^(?:\s*[\w.]+\s*:)*\s*(\.[a-z]*)$/i);
	if (directive) {
		const names = directiveOptions.map((option) => option.label);
		return isComplete(directive[1], names)
			? null
			: { from: context.pos - directive[1].length, options: directiveOptions };
	}

	const opcode = before.match(/^(?:\s*[\w.]+\s*:)*\s*([a-z]+)$/i);
	if (opcode) {
		const typed = opcode[1];
		const options = typed === typed.toLowerCase() ? lowercaseOptions : opcodeOptions;
		const names = options.map((option) => option.label);
		return isComplete(typed, names) ? null : { from: context.pos - typed.length, options };
	}

	const target = before.match(LABEL_OPERAND);
	if (target) {
		const labels = context.state.doc.toString().matchAll(/^\s*([\w.]+)\s*:/gm);
		const names = [...new Set([...labels].map((match) => match[1]))];
		if (isComplete(target[1], names)) return null;
		return {
			from: context.pos - target[1].length,
			options: names.map((label) => ({ label }))
		};
	}
	return null;
}

export const mips = [
	language,
	syntaxHighlighting(highlighting),
	autocompletion({
		override: [complete],
		defaultKeymap: false,
		icons: false,
		interactionDelay: 0,
		activateOnTypingDelay: 0
	}),
	// Enter always starts a new line. Only Tab accepts a suggestion.
	keymap.of([
		{ key: 'ArrowDown', run: moveCompletionSelection(true) },
		{ key: 'ArrowUp', run: moveCompletionSelection(false) },
		{ key: 'Escape', run: closeCompletion },
		{ key: 'Tab', run: acceptCompletion }
	])
];
