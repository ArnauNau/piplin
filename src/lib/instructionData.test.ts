import { describe, it, expect } from 'bun:test';
import { run } from './engine/testing';
import { instructions } from './engine/mips';
import { COMMON_OPS, directives, instructionDocs, OP_GROUPS } from './instructionData';
import { explainCell } from './explain';

const names = (texts: string[]) => texts.map((text) => text.split(' ')[0]);

/** An instruction written as its docs say, in a program where it works. */
function example(name: string) {
	const { format } = instructionDocs[name];
	const values: Record<string, string> = {
		rd: '$8',
		rs: '$9',
		rt: '$10',
		imm: '4',
		shamt: '4',
		offset: '4',
		label: 'here'
	};
	const text = format.replace(/\b(rd|rs|rt|imm|shamt|offset|label)\b/g, (word) => values[word]);
	return `LI $9, 0x10010000\nLI $10, 3\nLI $2, 1\n${text}\nNOP\nhere: NOP\n.data\n.word 7, 300`;
}

describe('Instruction docs', () => {
	it('cover everything the engine knows, once', () => {
		const known = Object.keys(instructions).map((name) => name.toUpperCase());
		expect(Object.keys(instructionDocs).sort()).toEqual(known.sort());
		expect(OP_GROUPS.flatMap(({ ops }) => ops).sort()).toEqual(known);
		for (const name of COMMON_OPS.flat()) expect(known).toContain(name);
	});

	it('are right about how to write each one, and what it becomes', () => {
		for (const [name, doc] of Object.entries(instructionDocs)) {
			const rows = run(example(name)).instructions.filter(({ line }) => line === 4);
			const real = rows.map((row) => row.name.toUpperCase());
			// one that isn't a pseudo-instruction is itself, and the others are what they say
			if (!doc.becomes) expect(real).toEqual([name]);
			else expect(real).toEqual(names(doc.becomes));
			expect(doc.stages === null).toBe(doc.becomes !== undefined);
			for (const { desc } of doc.operands) expect(desc).toBeTruthy();
		}
	});

	it('use the names of the MIPS manual', () => {
		const formats = 'ADD ADDI SLL SLLV LUI LW SW BEQ BLEZ MULT MFHI JR'
			.split(' ')
			.map((name) => instructionDocs[name].format);
		expect(formats).toEqual([
			'ADD rd, rs, rt',
			'ADDI rt, rs, imm',
			'SLL rd, rt, shamt',
			'SLLV rd, rt, rs',
			'LUI rt, imm',
			'LW rt, offset(rs)',
			'SW rt, offset(rs)',
			'BEQ rs, rt, label',
			'BLEZ rs, label',
			'MULT rs, rt',
			'MFHI rd',
			'JR rs'
		]);
	});

	it('name the registers that each stage uses', () => {
		const stages = (name: string) => [
			instructionDocs[name].stages?.D,
			instructionDocs[name].stages?.W
		];
		expect(stages('ADD')).toEqual(['Reads rs and rt', 'Writes rd']);
		expect(stages('ADDI')).toEqual(['Reads rs', 'Writes rt']);
		expect(stages('SLL')).toEqual(['Reads rt', 'Writes rd']);
		expect(stages('LUI')).toEqual([null, 'Writes rt']);
		expect(stages('MULT')).toEqual(['Reads rs and rt', 'Writes HI and LO']);
	});

	it('have an explanation in every cell', () => {
		for (const name of Object.keys(instructionDocs)) {
			const result = run(example(name));
			for (const { executionId, start, timeline } of result.trace) {
				timeline.forEach((_, i) => {
					const cell = explainCell(result, executionId, start + i);
					const text = JSON.stringify(cell?.lines);
					expect(cell?.lines.length).toBeGreaterThan(0);
					expect(text).not.toMatch(/undefined|NaN|null/);
				});
			}
		}
	});

	it('list system calls that exist', () => {
		const codes = instructionDocs.SYSCALL.codes?.map(([code]) => code) ?? [];
		expect(codes).toHaveLength(12);
		for (const code of codes) {
			const argument = code === '9' ? 'LI $a0, 8' : 'LA $a0, x';
			const program = `${argument}\nLI $a1, 4\nLI $v0, ${code}\nSYSCALL\n.data\nx: .word 0`;
			expect(run(program, { input: '7' }).status.kind).not.toBe('fault');
		}
		expect(run('LI $v0, 99\nSYSCALL').status.kind).toBe('fault');
	});

	it('describe directives that exist', () => {
		for (const { name, format } of directives) {
			const code = name === '.eqv' ? `${format}\nNOP` : `NOP\n.data\n${format}`;
			expect(run(code).instructions).toHaveLength(1);
		}
	});
});
