import { describe, it, expect } from 'bun:test';
import { parseProgram } from './parser';
import { EXAMPLES } from './examples';

const messages = (code: string) => parseProgram(code).errors.map((e) => e.message);

describe('Parser', () => {
	it('accepts every example', () => {
		for (const example of EXAMPLES) {
			expect(messages(example.code)).toEqual([]);
		}
	});

	it('reads register names and numbers as the same registers', () => {
		const { instructions, errors, registerNames } = parseProgram(
			'ADD $t0, $zero, $ra\nADD r8, x0, $31\nADD $S8, $fp, $sp'
		);
		expect(errors).toEqual([]);
		expect(instructions[0]).toMatchObject({ rd: '$8', rs1: '$0', rs2: '$31' });
		expect(instructions[1]).toMatchObject({ rd: '$8', rs1: '$0', rs2: '$31' });
		expect(instructions[2]).toMatchObject({ rd: '$30', rs1: '$30', rs2: '$29' });
		expect(registerNames.get('$8')).toBe('$t0');
		expect(registerNames.get('$2')).toBeUndefined();
	});

	it('rejects what is not a register, and says where', () => {
		const [error] = parseProgram('NOP\n  ADD $1, foo, $2 # note').errors;
		expect(error).toMatchObject({ line: 2, from: 10, to: 13 });
		expect(messages('ADD $32, $1, $1')[0]).toContain('32 registers');
		expect(messages('ADD $1, $2, 5')[0]).toContain('write ADDI');
		expect(messages('ADDI $1, $2, $3')[0]).toContain('write ADD.');
	});

	it('rejects damaged numbers and the wrong number of operands', () => {
		expect(messages('ADDI $1, $0, 12abc')).toHaveLength(1);
		expect(messages('ADD $1, $2')[0]).toContain('ADD rd, rs1, rs2');
		expect(messages('ADD $1, $2, $3, $4')[0]).toContain('Too many');
		expect(messages('NOP $1')[0]).toContain('Too many');
		expect(messages('LW $1')[0]).toContain('offset(rs1)');
		expect(messages('LW $1, 4($2)x')).toHaveLength(1);
		expect(messages('LW $1, $2')).toHaveLength(1);
	});

	it('reads hexadecimal and negative values', () => {
		const { instructions } = parseProgram(
			'ADDI $1, $0, 0x10\nADDI $1, $0, -5\nLW $1, 0x20($2)\nLW $1, -4 ($2)\nLW $1, ($2)'
		);
		expect(instructions.map((i) => i.imm)).toEqual([16, -5, 32, -4, 0]);
	});

	it('requires branch targets to exist, forwards or backwards', () => {
		expect(messages('BEQ $0, $0, nowhere')[0]).toContain('nowhere');
		expect(messages('a: BEQ $0, $0, b\nb: BNE $0, $0, a')).toEqual([]);
		expect(messages('a: NOP\na: NOP')[0]).toContain('already used');
	});

	it('shows a label on its own line with the next instruction', () => {
		const { instructions, labels } = parseProgram('NOP\nloop: // start\n\n# note\nNOP\nend:');
		expect(instructions[1].label).toBe('loop');
		expect(labels.get('loop')).toBe(1);
		expect(labels.get('end')).toBe(2);
	});

	it('keeps the source line of each instruction', () => {
		const { instructions } = parseProgram('# title\nNOP\n\nx: NOP // y');
		expect(instructions.map((i) => i.line)).toEqual([2, 4]);
		expect(instructions[1].raw).toBe('NOP');
	});

	it('ignores section markers and helps with unsupported instructions', () => {
		expect(messages('.text\n.globl main\nmain: NOP')).toEqual([]);
		expect(messages('li $1, 5')[0]).toContain('ADDI');
		expect(messages('ADDD $1, $2, $3')[0]).toContain('Did you mean ADD?');
		expect(messages('syscall')[0]).toBe("syscall isn't a supported instruction.");
	});
});
