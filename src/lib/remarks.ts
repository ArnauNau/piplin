import type { Instruction, Remark } from './types';
import { normalizeRegister } from './registers';
import { splitLine } from './source';

const SCRATCH = '$1'; // $at, which belongs to the assembler

const namesScratch = (text: string) =>
	(text.match(/\$?\w+/g) ?? []).some((word) => normalizeRegister(word) === SCRATCH);

/**
 * Some instructions become several, which use $1 on the way. That is a trap for programs that
 * use it too, because its value is lost without a word.
 */
export function scratchRemarks(instructions: Instruction[], source: string): Remark[] {
	const lines = source.split('\n').map(splitLine);
	if (!lines.some(({ operands }) => operands.some(({ text }) => namesScratch(text)))) return [];

	const remarks = new Map<number, Remark>();
	for (const { line, writes } of instructions) {
		const { opcode, operands } = lines[line - 1];
		if (!opcode || !writes.includes(SCRATCH) || operands.some((o) => namesScratch(o.text))) {
			continue;
		}
		remarks.set(line, {
			line,
			from: opcode.from,
			to: opcode.to,
			message: `${opcode.text} overwrites $1, which your program uses. Use another register.`
		});
	}
	return [...remarks.values()];
}
