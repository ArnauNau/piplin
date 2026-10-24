// The engine says what is wrong. This adds what to write instead, when it can be told.
import type { Remark } from '../types';
import { directives } from '../instructionData';
import { normalizeRegister } from '../registers';
import { splitLine } from '../source';
import { instructions, type Mistake } from './mips';

const TOO_MANY_REGISTERS = 'There are 32 registers, $0 to $31.';
const NUMBER = /^[+-]?(\d+|0x[\da-f]+)$/i;

/** True if one added, removed, changed or swapped letter turns `a` into `b`. */
function isOneEditAway(a: string, b: string): boolean {
	if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 2) return false;
	let start = 0;
	while (start < a.length && a[start] === b[start]) start++;
	const restA = a.slice(start);
	const restB = b.slice(start);
	return (
		restA.slice(1) === restB.slice(1) ||
		restA.slice(1) === restB ||
		restA === restB.slice(1) ||
		(restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
	);
}

export function explainMistake(mistake: Mistake, line: string): Remark {
	// Names lose their quotes, so a label needs a word more: "there is no label called loop"
	const said = mistake.message.replace('label `', 'label called `');
	// If something is missing there is nothing to mark there, so it marks what comes before
	const isMissing = mistake.end <= mistake.column;
	const written = line.slice(0, mistake.column - 1).trimEnd().length;
	const plain: Remark = {
		line: mistake.line,
		from: isMissing ? Math.max(0, written - 1) : mistake.column - 1,
		to: isMissing ? Math.max(1, written) : mistake.end - 1,
		message: `${said[0].toUpperCase()}${said.slice(1)}.`.replace(/`/g, '')
	};
	const { opcode, operands } = splitLine(line);
	const at = line.slice(plain.from, plain.to);
	if (/^\$\d+$/.test(at) && !normalizeRegister(at)) {
		return { ...plain, message: TOO_MANY_REGISTERS };
	}
	if (!opcode || opcode.from !== plain.from) return plain;

	const isUpperCase = opcode.text === opcode.text.toUpperCase();
	const inCase = (text: string) => (isUpperCase ? text.toUpperCase() : text);
	const name = opcode.text.toLowerCase();
	const usage = instructions[name];

	if (name.startsWith('.')) {
		// One that exists was only used wrong, and the engine says how
		if (!mistake.message.endsWith('a directive')) return plain;
		const similar = directives.find((other) => isOneEditAway(other.name, name));
		const hint = similar ? ` Did you mean ${similar.name}?` : '';
		return { ...plain, message: `${opcode.text} isn't a supported directive.${hint}` };
	}

	if (!usage) {
		if (!mistake.message.endsWith('an instruction')) return plain;
		const similar = Object.keys(instructions).find((other) => isOneEditAway(other, name));
		const hint = similar ? ` Did you mean ${inCase(similar)}?` : '';
		return { ...plain, message: `${opcode.text} isn't a supported instruction.${hint}` };
	}

	// The engine shows how to write it only if that is what is wrong, and not where it is
	if (!mistake.message.toLowerCase().includes(usage)) return plain;

	const expected = splitLine(usage).operands;
	const shape = `${opcode.text}${usage.slice(name.length)}`;
	const last = operands.at(-1) ?? opcode;
	if (operands.length < expected.length) {
		return {
			...plain,
			to: last.to,
			message: `Missing operands. Expected ${shape}`
		};
	}
	if (operands.length > expected.length) {
		return {
			...plain,
			from: operands[expected.length].from,
			to: last.to,
			message: `Too many operands. Expected ${shape}`
		};
	}

	for (const [i, { text }] of expected.entries()) {
		const given = operands[i];
		const at = { line: mistake.line, from: given.from, to: given.to };
		if (text.startsWith('$') && !normalizeRegister(given.text)) {
			const message = /^\$\d+$/.test(given.text)
				? TOO_MANY_REGISTERS
				: NUMBER.test(given.text)
					? `This should be a register, such as $${/^\d$/.test(given.text) ? given.text : 1}.`
					: `${given.text} isn't a register. Use $0 to $31, or names like $t0.`;
			return { ...at, message };
		}
		if (NUMBER.test(text) && normalizeRegister(given.text)) {
			const other = name.replace(/i(u?)$/, '$1');
			const hint =
				other !== name && instructions[other]
					? ` To use a register, write ${inCase(other)}.`
					: '';
			return { ...at, message: `${opcode.text} needs a number here.${hint}` };
		}
	}
	return { ...plain, message: `Expected ${shape}` };
}
