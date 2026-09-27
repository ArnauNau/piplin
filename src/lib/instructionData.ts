import type { StageName } from './types';

export interface OperandDoc {
	name: string;
	desc: string;
}

export type Stages = Record<StageName, string | null>;

export interface InstructionDoc {
	name: string;
	type: 'R' | 'I' | 'J' | null; // how MIPS encodes it, unless it is a pseudo-instruction
	format: string;
	description: string;
	operation?: string;
	operands: OperandDoc[];
	example: string;
	stages: Stages | null; // what it does in each one. Null if it becomes several instructions
	becomes?: string[]; // for pseudo-instructions
	codes?: [string, string][]; // for SYSCALL, what each value of $v0 does
}

const OPERANDS: Record<string, string> = {
	rd: 'Destination register',
	rs1: 'Source register',
	rs2: 'Second source register',
	imm: 'Immediate value',
	bits: 'Shift amount, from 0 to 31',
	offset: 'Bytes to add to the address',
	label: 'Target label'
};

const FETCH = 'Fetches the instruction';

interface Extras {
	name: string;
	format?: string; // operands
	description: string;
	operation?: string;
	example: string; // operands, and a comment after #
	operands?: Record<string, string>; // where they mean something else than usual
}

function describe(
	extras: Extras,
	rest: Pick<InstructionDoc, 'type' | 'stages' | 'becomes' | 'codes'>
) {
	const { name, format = '', description, operation, example } = extras;
	const meanings = { ...OPERANDS, ...extras.operands };
	const names = [...new Set(format.match(/\w+/g) ?? [])];
	return {
		name,
		description,
		operation,
		format: `${name} ${format}`.trim(),
		example: `${name} ${example}`.trim(),
		operands: names.map((operand) => ({ name: operand, desc: meanings[operand] })),
		...rest
	};
}

const reading = (format = '') => {
	const sources = ['rs1', 'rs2'].filter((name) => format.includes(name));
	return sources.length > 0 ? `Reads ${sources.join(' and ')}` : null;
};

/** Does its work in execute. */
const calculate = (
	type: 'R' | 'I',
	work: string,
	extras: Extras,
	{ reads = reading(extras.format), writes = 'Writes rd' as string | null } = {}
): InstructionDoc =>
	describe(extras, { type, stages: { F: FETCH, D: reads, E: work, M: null, W: writes } });

const load = (what: string, extras: Omit<Extras, 'format'>): InstructionDoc =>
	describe(
		{
			...extras,
			format: 'rd, offset(rs1)',
			operands: { rs1: 'Register with the address' }
		},
		{
			type: 'I',
			stages: {
				F: FETCH,
				D: 'Reads rs1',
				E: 'Adds rs1 and offset',
				M: `Reads ${what} from that address`,
				W: 'Writes rd'
			}
		}
	);

const store = (what: string, extras: Omit<Extras, 'format'>): InstructionDoc =>
	describe(
		{
			...extras,
			format: 'rs2, offset(rs1)',
			operands: { rs1: 'Register with the address', rs2: 'Register with the value to store' }
		},
		{
			type: 'I',
			stages: {
				F: FETCH,
				D: 'Reads rs1 and rs2',
				E: 'Adds rs1 and offset',
				M: `Writes ${what} to that address`,
				W: null
			}
		}
	);

const branch = (work: string, extras: Extras, writes: string | null = null): InstructionDoc =>
	describe(extras, {
		type: 'I',
		stages: { F: FETCH, D: reading(extras.format), E: work, M: null, W: writes }
	});

/** Something the processor doesn't have: the assembler writes others in its place. */
const pseudo = (becomes: string[], extras: Extras): InstructionDoc =>
	describe(extras, { type: null, stages: null, becomes });

const COMPARE = 'Compares them, and decides whether to jump';
const COMPARE_ZERO = 'Compares it with 0, and decides whether to jump';

const all: InstructionDoc[] = [
	// Arithmetic
	calculate('R', 'Adds rs1 and rs2', {
		name: 'ADD',
		format: 'rd, rs1, rs2',
		description: 'Adds rs1 and rs2 and stores the result in rd. Stops on overflow.',
		operation: 'R[rd] ← R[rs1] + R[rs2]',
		example: '$1, $2, $3  # $1 = $2 + $3'
	}),
	calculate('R', 'Adds rs1 and rs2', {
		name: 'ADDU',
		format: 'rd, rs1, rs2',
		description: 'Like ADD, but ignores overflow.',
		operation: 'R[rd] ← R[rs1] + R[rs2]',
		example: '$1, $2, $3  # $1 = $2 + $3'
	}),
	calculate('I', 'Adds rs1 and imm', {
		name: 'ADDI',
		format: 'rd, rs1, imm',
		description: 'Adds imm to rs1 and stores the result in rd. Stops on overflow.',
		operation: 'R[rd] ← R[rs1] + imm',
		example: '$1, $2, 10  # $1 = $2 + 10'
	}),
	calculate('I', 'Adds rs1 and imm', {
		name: 'ADDIU',
		format: 'rd, rs1, imm',
		description: 'Like ADDI, but ignores overflow.',
		operation: 'R[rd] ← R[rs1] + imm',
		example: '$1, $2, 10  # $1 = $2 + 10'
	}),
	calculate('R', 'Subtracts rs2 from rs1', {
		name: 'SUB',
		format: 'rd, rs1, rs2',
		description: 'Subtracts rs2 from rs1 and stores the result in rd. Stops on overflow.',
		operation: 'R[rd] ← R[rs1] - R[rs2]',
		example: '$1, $2, $3  # $1 = $2 - $3'
	}),
	calculate('R', 'Subtracts rs2 from rs1', {
		name: 'SUBU',
		format: 'rd, rs1, rs2',
		description: 'Like SUB, but ignores overflow.',
		operation: 'R[rd] ← R[rs1] - R[rs2]',
		example: '$1, $2, $3  # $1 = $2 - $3'
	}),
	calculate('R', 'Multiplies rs1 by rs2', {
		name: 'MUL',
		format: 'rd, rs1, rs2',
		description: 'Multiplies rs1 by rs2 and stores the low 32 bits of the result in rd.',
		operation: 'R[rd] ← R[rs1] × R[rs2]',
		example: '$1, $2, $3  # $1 = $2 * $3'
	}),
	calculate(
		'R',
		'Multiplies rs1 by rs2',
		{
			name: 'MULT',
			format: 'rs1, rs2',
			description:
				'Multiplies rs1 by rs2. The result has 64 bits: the low half goes to LO and the high half to HI.',
			operation: 'HI:LO ← R[rs1] × R[rs2]',
			example: '$2, $3  # LO = $2 * $3'
		},
		{ writes: 'Writes HI and LO' }
	),
	calculate(
		'R',
		'Multiplies rs1 by rs2',
		{
			name: 'MULTU',
			format: 'rs1, rs2',
			description: 'Like MULT, but unsigned.',
			operation: 'HI:LO ← R[rs1] × R[rs2]',
			example: '$2, $3  # LO = $2 * $3'
		},
		{ writes: 'Writes HI and LO' }
	),
	calculate(
		'R',
		'Divides rs1 by rs2',
		{
			name: 'DIV',
			format: 'rs1, rs2',
			description:
				'Divides rs1 by rs2. LO gets the quotient, and HI the remainder. Written with three registers, it also moves the quotient to the first one.',
			operation: 'LO ← R[rs1] ÷ R[rs2], HI ← remainder',
			example: '$2, $3  # LO = $2 / $3, HI = $2 % $3'
		},
		{ writes: 'Writes HI and LO' }
	),
	calculate(
		'R',
		'Divides rs1 by rs2',
		{
			name: 'DIVU',
			format: 'rs1, rs2',
			description: 'Like DIV, but unsigned.',
			operation: 'LO ← R[rs1] ÷ R[rs2], HI ← remainder',
			example: '$2, $3  # LO = $2 / $3, HI = $2 % $3'
		},
		{ writes: 'Writes HI and LO' }
	),
	calculate(
		'R',
		'Passes HI through',
		{
			name: 'MFHI',
			format: 'rd',
			description:
				'Copies HI to rd: the remainder of a division, or the upper half of a product.',
			operation: 'R[rd] ← HI',
			example: '$1  # $1 = HI'
		},
		{ reads: 'Reads HI' }
	),
	calculate(
		'R',
		'Passes LO through',
		{
			name: 'MFLO',
			format: 'rd',
			description:
				'Copies LO to rd: the quotient of a division, or the lower half of a product.',
			operation: 'R[rd] ← LO',
			example: '$1  # $1 = LO'
		},
		{ reads: 'Reads LO' }
	),
	calculate(
		'R',
		'Passes rs1 through',
		{
			name: 'MTHI',
			format: 'rs1',
			description: 'Copies rs1 to HI.',
			operation: 'HI ← R[rs1]',
			example: '$1  # HI = $1'
		},
		{ writes: 'Writes HI' }
	),
	calculate(
		'R',
		'Passes rs1 through',
		{
			name: 'MTLO',
			format: 'rs1',
			description: 'Copies rs1 to LO.',
			operation: 'LO ← R[rs1]',
			example: '$1  # LO = $1'
		},
		{ writes: 'Writes LO' }
	),

	// Logic and comparisons
	calculate('R', 'ANDs the bits of rs1 and rs2', {
		name: 'AND',
		format: 'rd, rs1, rs2',
		description: 'Bitwise AND of rs1 and rs2. A bit of rd is 1 if it is in both.',
		operation: 'R[rd] ← R[rs1] & R[rs2]',
		example: '$1, $2, $3  # $1 = $2 & $3'
	}),
	calculate('I', 'ANDs the bits of rs1 and imm', {
		name: 'ANDI',
		format: 'rd, rs1, imm',
		description: 'Bitwise AND of rs1 and a number. It is used to keep only some bits.',
		operation: 'R[rd] ← R[rs1] & imm',
		example: '$1, $2, 0xFF  # $1 = $2 & 0xFF'
	}),
	calculate('R', 'ORs the bits of rs1 and rs2', {
		name: 'OR',
		format: 'rd, rs1, rs2',
		description: 'Bitwise OR of rs1 and rs2. A bit of rd is 1 if it is in either of them.',
		operation: 'R[rd] ← R[rs1] | R[rs2]',
		example: '$1, $2, $3  # $1 = $2 | $3'
	}),
	calculate('I', 'ORs the bits of rs1 and imm', {
		name: 'ORI',
		format: 'rd, rs1, imm',
		description: 'Bitwise OR of rs1 and a number.',
		operation: 'R[rd] ← R[rs1] | imm',
		example: '$1, $2, 15  # $1 = $2 | 15'
	}),
	calculate('R', 'XORs the bits of rs1 and rs2', {
		name: 'XOR',
		format: 'rd, rs1, rs2',
		description: 'Bitwise XOR of rs1 and rs2. A bit of rd is 1 if it is in only one of them.',
		operation: 'R[rd] ← R[rs1] ^ R[rs2]',
		example: '$1, $2, $3  # $1 = $2 ^ $3'
	}),
	calculate('I', 'XORs the bits of rs1 and imm', {
		name: 'XORI',
		format: 'rd, rs1, imm',
		description: 'Bitwise XOR of rs1 and a number. It is used to flip some bits.',
		operation: 'R[rd] ← R[rs1] ^ imm',
		example: '$1, $2, 1  # $1 = $2 ^ 1'
	}),
	calculate('R', 'NORs the bits of rs1 and rs2', {
		name: 'NOR',
		format: 'rd, rs1, rs2',
		description: 'Bitwise NOR of rs1 and rs2. A bit of rd is 1 if it is in neither of them.',
		operation: 'R[rd] ← ~(R[rs1] | R[rs2])',
		example: '$1, $2, $3  # $1 = ~($2 | $3)'
	}),
	calculate('R', 'Compares rs1 with rs2', {
		name: 'SLT',
		format: 'rd, rs1, rs2',
		description: 'Set on Less Than. Sets rd to 1 if rs1 < rs2, otherwise 0.',
		operation: 'R[rd] ← (R[rs1] < R[rs2]) ? 1 : 0',
		example: '$1, $2, $3  # if $2 < $3 then $1 = 1 else $1 = 0'
	}),
	calculate('I', 'Compares rs1 with imm', {
		name: 'SLTI',
		format: 'rd, rs1, imm',
		description: 'Set on Less Than Immediate. Sets rd to 1 if rs1 < imm, otherwise 0.',
		operation: 'R[rd] ← (R[rs1] < imm) ? 1 : 0',
		example: '$1, $2, 10  # if $2 < 10 then $1 = 1 else $1 = 0'
	}),
	calculate('R', 'Compares rs1 with rs2', {
		name: 'SLTU',
		format: 'rd, rs1, rs2',
		description: 'Like SLT, but unsigned.',
		operation: 'R[rd] ← (R[rs1] < R[rs2]) ? 1 : 0',
		example: '$1, $2, $3  # if $2 < $3 then $1 = 1 else $1 = 0'
	}),
	calculate('I', 'Compares rs1 with imm', {
		name: 'SLTIU',
		format: 'rd, rs1, imm',
		description: 'Like SLTI, but unsigned.',
		operation: 'R[rd] ← (R[rs1] < imm) ? 1 : 0',
		example: '$1, $2, 10  # if $2 < 10 then $1 = 1 else $1 = 0'
	}),

	// Shifts
	calculate('R', 'Shifts rs1 left', {
		name: 'SLL',
		format: 'rd, rs1, bits',
		description:
			'Shift Left Logical. Moves the bits of rs1 to the left, which multiplies by 2 for each one.',
		operation: 'R[rd] ← R[rs1] << bits',
		example: '$1, $2, 2  # $1 = $2 * 4'
	}),
	calculate('R', 'Shifts rs1 right', {
		name: 'SRL',
		format: 'rd, rs1, bits',
		description:
			'Shift Right Logical. Moves the bits of rs1 to the right and fills the space with zeros.',
		operation: 'R[rd] ← R[rs1] >>> bits',
		example: '$1, $2, 4  # $1 = $2 >>> 4'
	}),
	calculate('R', 'Shifts rs1 right', {
		name: 'SRA',
		format: 'rd, rs1, bits',
		description:
			'Shift Right Arithmetic. Moves the bits of rs1 to the right and keeps its sign, which divides by 2 for each one.',
		operation: 'R[rd] ← R[rs1] >> bits',
		example: '$1, $2, 2  # $1 = $2 / 4'
	}),
	calculate('R', 'Shifts rs1 left', {
		name: 'SLLV',
		format: 'rd, rs1, rs2',
		description: 'Like SLL, but the shift amount is in rs2.',
		operation: 'R[rd] ← R[rs1] << R[rs2]',
		example: '$1, $2, $3  # $1 = $2 << $3'
	}),
	calculate('R', 'Shifts rs1 right', {
		name: 'SRLV',
		format: 'rd, rs1, rs2',
		description: 'Like SRL, but the shift amount is in rs2.',
		operation: 'R[rd] ← R[rs1] >>> R[rs2]',
		example: '$1, $2, $3  # $1 = $2 >>> $3'
	}),
	calculate('R', 'Shifts rs1 right', {
		name: 'SRAV',
		format: 'rd, rs1, rs2',
		description: 'Like SRA, but the shift amount is in rs2.',
		operation: 'R[rd] ← R[rs1] >> R[rs2]',
		example: '$1, $2, $3  # $1 = $2 >> $3'
	}),
	calculate('I', 'Shifts imm left by 16', {
		name: 'LUI',
		format: 'rd, imm',
		description:
			'Load Upper Immediate. Puts imm in the upper 16 bits of rd and zeros in the rest. Follow it with ORI to load any 32-bit value.',
		operation: 'R[rd] ← imm << 16',
		example: '$1, 0x1001  # $1 = 0x10010000'
	}),

	// Memory
	load('a word', {
		name: 'LW',
		description: 'Loads a word (4 bytes) from memory at address rs1 + offset into rd.',
		operation: 'R[rd] ← Mem[R[rs1] + offset]',
		example: '$1, 4($2)  # $1 = Memory[$2 + 4]'
	}),
	load('a half-word', {
		name: 'LH',
		description:
			'Loads a half-word (2 bytes) from memory at address rs1 + offset into rd, keeping its sign.',
		operation: 'R[rd] ← Mem[R[rs1] + offset]',
		example: '$1, 2($2)  # $1 = Memory[$2 + 2]'
	}),
	load('a half-word', {
		name: 'LHU',
		description: 'Like LH, but unsigned.',
		operation: 'R[rd] ← Mem[R[rs1] + offset]',
		example: '$1, 2($2)  # $1 = Memory[$2 + 2]'
	}),
	load('a byte', {
		name: 'LB',
		description: 'Loads a byte from memory at address rs1 + offset into rd, keeping its sign.',
		operation: 'R[rd] ← Mem[R[rs1] + offset]',
		example: '$1, 0($2)  # $1 = Memory[$2 + 0]'
	}),
	load('a byte', {
		name: 'LBU',
		description: 'Like LB, but unsigned. The usual way to read text.',
		operation: 'R[rd] ← Mem[R[rs1] + offset]',
		example: '$1, 0($2)  # $1 = Memory[$2 + 0]'
	}),
	store('rs2', {
		name: 'SW',
		description: 'Stores rs2, a word (4 bytes), into memory at address rs1 + offset.',
		operation: 'Mem[R[rs1] + offset] ← R[rs2]',
		example: '$1, 8($2)  # Memory[$2 + 8] = $1'
	}),
	store('half of rs2', {
		name: 'SH',
		description:
			'Stores the low half-word (2 bytes) of rs2 into memory at address rs1 + offset.',
		operation: 'Mem[R[rs1] + offset] ← R[rs2]',
		example: '$1, 2($2)  # Memory[$2 + 2] = $1'
	}),
	store('a byte of rs2', {
		name: 'SB',
		description: 'Stores the low byte of rs2 into memory at address rs1 + offset.',
		operation: 'Mem[R[rs1] + offset] ← R[rs2]',
		example: '$1, 0($2)  # Memory[$2 + 0] = $1'
	}),

	// Branches
	branch(COMPARE, {
		name: 'BEQ',
		format: 'rs1, rs2, label',
		description: 'Branch if Equal. Jumps to label if rs1 == rs2.',
		operation: 'if (R[rs1] == R[rs2]) PC ← label',
		example: '$1, $2, loop'
	}),
	branch(COMPARE, {
		name: 'BNE',
		format: 'rs1, rs2, label',
		description: 'Branch if Not Equal. Jumps to label if rs1 != rs2.',
		operation: 'if (R[rs1] != R[rs2]) PC ← label',
		example: '$1, $2, exit'
	}),
	branch(COMPARE_ZERO, {
		name: 'BLEZ',
		format: 'rs1, label',
		description: 'Branch if Less than or Equal to Zero. Jumps to label if rs1 <= 0.',
		operation: 'if (R[rs1] <= 0) PC ← label',
		example: '$1, exit'
	}),
	branch(COMPARE_ZERO, {
		name: 'BGTZ',
		format: 'rs1, label',
		description: 'Branch if Greater Than Zero. Jumps to label if rs1 > 0.',
		operation: 'if (R[rs1] > 0) PC ← label',
		example: '$1, loop'
	}),
	branch(COMPARE_ZERO, {
		name: 'BLTZ',
		format: 'rs1, label',
		description: 'Branch if Less Than Zero. Jumps to label if rs1 < 0.',
		operation: 'if (R[rs1] < 0) PC ← label',
		example: '$1, negative'
	}),
	branch(COMPARE_ZERO, {
		name: 'BGEZ',
		format: 'rs1, label',
		description: 'Branch if Greater than or Equal to Zero. Jumps to label if rs1 >= 0.',
		operation: 'if (R[rs1] >= 0) PC ← label',
		example: '$1, positive'
	}),
	branch(
		COMPARE_ZERO,
		{
			name: 'BLTZAL',
			format: 'rs1, label',
			description:
				'Branch if Less Than Zero, And Link. Like BLTZ, and saves the return address in $ra.',
			operation: 'R[$ra] ← next, if (R[rs1] < 0) PC ← label',
			example: '$1, function'
		},
		'Writes $ra'
	),
	branch(
		COMPARE_ZERO,
		{
			name: 'BGEZAL',
			format: 'rs1, label',
			description:
				'Branch if Greater than or Equal to Zero, And Link. Like BGEZ, and saves the return address in $ra.',
			operation: 'R[$ra] ← next, if (R[rs1] >= 0) PC ← label',
			example: '$1, function'
		},
		'Writes $ra'
	),

	// Jumps and the system
	describe(
		{
			name: 'J',
			format: 'label',
			description:
				'Jumps to label. What was fetched after it is flushed, unless the predictor has seen this jump before.',
			operation: 'PC ← label',
			example: 'loop'
		},
		{ type: 'J', stages: { F: FETCH, D: 'Jumps to label', E: null, M: null, W: null } }
	),
	describe(
		{
			name: 'JAL',
			format: 'label',
			description:
				'Jump And Link. Calls a function: jumps to label and saves the return address in $ra.',
			operation: 'R[$ra] ← next, PC ← label',
			example: 'function  # JR $ra comes back here'
		},
		{ type: 'J', stages: { F: FETCH, D: 'Jumps to label', E: null, M: null, W: 'Writes $ra' } }
	),
	describe(
		{
			name: 'JR',
			format: 'rs1',
			description:
				'Jumps to the address in rs1. JR $ra returns from a function, or ends the main program.',
			operation: 'PC ← R[rs1]',
			example: '$ra  # return'
		},
		{
			type: 'R',
			stages: { F: FETCH, D: 'Reads rs1', E: 'Jumps to that address', M: null, W: null }
		}
	),
	describe(
		{
			name: 'JALR',
			format: 'rs1',
			description:
				'Calls the function whose address is in rs1 and saves the return address in $ra.',
			operation: 'R[$ra] ← next, PC ← R[rs1]',
			example: '$2'
		},
		{
			type: 'R',
			stages: {
				F: FETCH,
				D: 'Reads rs1',
				E: 'Jumps to that address',
				M: null,
				W: 'Writes $ra'
			}
		}
	),
	describe(
		{
			name: 'SYSCALL',
			description: 'Makes a system call. $v0 selects which one.',
			example: ''
		},
		{
			type: 'R',
			stages: { F: FETCH, D: null, E: null, M: null, W: 'Runs the system call' },
			codes: [
				['1', 'Print the integer in $a0'],
				['4', 'Print the string at address $a0'],
				['5', 'Read an integer into $v0'],
				['8', 'Read a string to address $a0, of up to $a1 bytes'],
				['9', 'Reserve $a0 bytes, and put their address in $v0'],
				['10', 'End the program'],
				['11', 'Print the character in $a0'],
				['12', 'Read a character into $v0'],
				['17', 'End the program with the code in $a0'],
				['34', 'Print $a0 in hexadecimal'],
				['35', 'Print $a0 in binary'],
				['36', 'Print $a0 as unsigned']
			]
		}
	),
	describe(
		{ name: 'NOP', description: 'No OPeration. Does nothing.', example: '' },
		{ type: null, stages: { F: FETCH, D: null, E: null, M: null, W: null } }
	),

	// Pseudo-instructions
	pseudo(['ADDIU rd, $0, imm'], {
		name: 'LI',
		format: 'rd, imm',
		description:
			'Load Immediate. Puts imm in rd. If it needs more than 16 bits, it expands to LUI and ORI instead.',
		operation: 'R[rd] ← imm',
		example: '$2, 10  # $2 = 10'
	}),
	pseudo(['LUI rd, address', 'ORI rd, rd, address'], {
		name: 'LA',
		format: 'rd, label',
		description: 'Load Address. Puts the address of a label in rd.',
		operation: 'R[rd] ← address of label',
		example: '$4, message',
		operands: { label: 'Label of the data' }
	}),
	pseudo(['ADDU rd, rs1, $0'], {
		name: 'MOVE',
		format: 'rd, rs1',
		description: 'Copies rs1 to rd.',
		operation: 'R[rd] ← R[rs1]',
		example: '$2, $3  # $2 = $3'
	}),
	pseudo(['SUB rd, $0, rs1'], {
		name: 'NEG',
		format: 'rd, rs1',
		description: 'Changes the sign of rs1. Stops on overflow.',
		operation: 'R[rd] ← -R[rs1]',
		example: '$2, $3  # $2 = -$3'
	}),
	pseudo(['SUBU rd, $0, rs1'], {
		name: 'NEGU',
		format: 'rd, rs1',
		description: 'Like NEG, but ignores overflow.',
		operation: 'R[rd] ← -R[rs1]',
		example: '$2, $3  # $2 = -$3'
	}),
	pseudo(['NOR rd, rs1, $0'], {
		name: 'NOT',
		format: 'rd, rs1',
		description: 'Flips all the bits of rs1.',
		operation: 'R[rd] ← ~R[rs1]',
		example: '$2, $3  # $2 = ~$3'
	}),
	pseudo(['SRA $at, rs1, 31', 'XOR rd, rs1, $at', 'SUBU rd, rd, $at'], {
		name: 'ABS',
		format: 'rd, rs1',
		description: 'Absolute value: rs1 without its sign.',
		operation: 'R[rd] ← |R[rs1]|',
		example: '$2, $3  # $2 = |$3|'
	}),
	pseudo(['DIV rs1, rs2', 'MFHI rd'], {
		name: 'REM',
		format: 'rd, rs1, rs2',
		description: 'Remainder of dividing rs1 by rs2.',
		operation: 'R[rd] ← R[rs1] % R[rs2]',
		example: '$2, $3, $4  # $2 = $3 % $4'
	}),
	pseudo(['DIVU rs1, rs2', 'MFHI rd'], {
		name: 'REMU',
		format: 'rd, rs1, rs2',
		description: 'Like REM, but unsigned.',
		operation: 'R[rd] ← R[rs1] % R[rs2]',
		example: '$2, $3, $4  # $2 = $3 % $4'
	}),
	pseudo(['ADDI rd, rs1, -imm'], {
		name: 'SUBI',
		format: 'rd, rs1, imm',
		description: 'Subtracts imm from rs1 and stores the result in rd. Stops on overflow.',
		operation: 'R[rd] ← R[rs1] - imm',
		example: '$2, $3, 1  # $2 = $3 - 1'
	}),
	pseudo(['ADDIU rd, rs1, -imm'], {
		name: 'SUBIU',
		format: 'rd, rs1, imm',
		description: 'Like SUBI, but ignores overflow.',
		operation: 'R[rd] ← R[rs1] - imm',
		example: '$2, $3, 1  # $2 = $3 - 1'
	}),
	...(
		[
			['SEQ', '==', 'equal to', ['SUBU rd, rs1, rs2', 'SLTIU rd, rd, 1']],
			['SNE', '!=', 'different from', ['SUBU rd, rs1, rs2', 'SLTU rd, $0, rd']],
			['SGT', '>', 'greater than', ['SLT rd, rs2, rs1']],
			['SGE', '>=', 'greater than or equal to', ['SLT rd, rs1, rs2', 'XORI rd, rd, 1']],
			['SLE', '<=', 'less than or equal to', ['SLT rd, rs2, rs1', 'XORI rd, rd, 1']]
		] as [string, string, string, string[]][]
	).flatMap(([name, symbol, words, becomes]) => {
		const make = (isUnsigned: boolean) =>
			pseudo(isUnsigned ? becomes.map((text) => text.replace('SLT ', 'SLTU ')) : becomes, {
				name: isUnsigned ? `${name}U` : name,
				format: 'rd, rs1, rs2',
				description: isUnsigned
					? `Like ${name}, but unsigned.`
					: `Sets rd to 1 if rs1 is ${words} rs2, otherwise 0.`,
				operation: `R[rd] ← (R[rs1] ${symbol} R[rs2]) ? 1 : 0`,
				example: `$2, $3, $4  # if $3 ${symbol} $4 then $2 = 1 else $2 = 0`
			});
		// being equal has nothing to do with the sign
		return name === 'SEQ' || name === 'SNE' ? [make(false)] : [make(false), make(true)];
	}),
	pseudo(['BEQ $0, $0, label'], {
		name: 'B',
		format: 'label',
		description:
			'Jumps to label, always. Unlike J, it is a branch: it has to be predicted, and it is resolved later.',
		operation: 'PC ← label',
		example: 'loop'
	}),
	pseudo(['BEQ rs1, $0, label'], {
		name: 'BEQZ',
		format: 'rs1, label',
		description: 'Branch if Equal to Zero. Jumps to label if rs1 == 0.',
		operation: 'if (R[rs1] == 0) PC ← label',
		example: '$2, exit'
	}),
	pseudo(['BNE rs1, $0, label'], {
		name: 'BNEZ',
		format: 'rs1, label',
		description: 'Branch if Not Equal to Zero. Jumps to label if rs1 != 0.',
		operation: 'if (R[rs1] != 0) PC ← label',
		example: '$2, loop'
	}),
	...(
		[
			['BLT', '<', 'Less Than', 'SLT $at, rs1, rs2', 'BNE'],
			['BLE', '<=', 'Less than or Equal', 'SLT $at, rs2, rs1', 'BEQ'],
			['BGT', '>', 'Greater Than', 'SLT $at, rs2, rs1', 'BNE'],
			['BGE', '>=', 'Greater or Equal', 'SLT $at, rs1, rs2', 'BEQ']
		] as const
	).flatMap(([name, symbol, words, compare, jump]) =>
		[false, true].map((isUnsigned) =>
			pseudo(
				[isUnsigned ? compare.replace('SLT', 'SLTU') : compare, `${jump} $at, $0, label`],
				{
					name: isUnsigned ? `${name}U` : name,
					format: 'rs1, rs2, label',
					description: isUnsigned
						? `Like ${name}, but unsigned.`
						: `Branch if ${words}. Jumps to label if rs1 ${symbol} rs2. It overwrites $1, which is also called $at.`,
					operation: `if (R[rs1] ${symbol} R[rs2]) PC ← label`,
					example: '$3, $4, loop'
				}
			)
		)
	)
];

export const instructionDocs: Record<string, InstructionDoc> = Object.fromEntries(
	all.map((doc) => [doc.name, doc])
);

export interface OpGroup {
	title: string;
	ops: string[];
}

/** All the instructions, with those that work alike together. */
export const OP_GROUPS: OpGroup[] = [
	{
		title: 'Arithmetic',
		ops: 'ADD ADDU ADDI ADDIU SUB SUBU MUL MULT MULTU DIV DIVU MFHI MFLO MTHI MTLO'.split(' ')
	},
	{
		title: 'Logic and comparisons',
		ops: 'AND ANDI OR ORI XOR XORI NOR SLT SLTI SLTU SLTIU'.split(' ')
	},
	{ title: 'Shifts', ops: 'SLL SRL SRA SLLV SRLV SRAV LUI'.split(' ') },
	{ title: 'Memory', ops: 'LW LH LHU LB LBU SW SH SB'.split(' ') },
	{ title: 'Branches', ops: 'BEQ BNE BLEZ BGTZ BLTZ BGEZ BLTZAL BGEZAL'.split(' ') },
	{ title: 'Jumps and system', ops: 'J JAL JR JALR SYSCALL NOP'.split(' ') },
	{
		title: 'Pseudo-instructions',
		ops: (
			'LI LA MOVE NEG NEGU NOT ABS REM REMU SUBI SUBIU SEQ SNE SGT SGTU SGE SGEU SLE SLEU ' +
			'B BEQZ BNEZ BLT BLTU BLE BLEU BGT BGTU BGE BGEU'
		).split(' ')
	}
];

/** The ones that most programs are made of. */
export const COMMON_OPS: string[][] = [
	['ADD', 'SUB', 'MUL', 'DIV', 'AND', 'OR', 'XOR'],
	['SLT', 'SLL', 'SRL', 'SRA', 'MFHI', 'MFLO', 'LUI'],
	['ADDI', 'ANDI', 'ORI', 'XORI', 'SLTI', 'LI', 'MOVE'],
	['LW', 'SW', 'LB', 'SB', 'LH', 'SH', 'LA'],
	['BEQ', 'BNE', 'BLT', 'BGE', 'BLE', 'BGT', 'J'],
	['JAL', 'JR', 'SYSCALL', 'NOP']
];

export interface DirectiveDoc {
	name: string;
	format: string;
	description: string;
}

export const directives: DirectiveDoc[] = [
	{
		name: '.data',
		format: '.data',
		description: 'What follows is data, in memory from 0x10010000.'
	},
	{ name: '.text', format: '.text', description: 'What follows is instructions.' },
	{ name: '.word', format: '.word 1, 2, 3', description: 'Numbers of 4 bytes, or labels.' },
	{ name: '.half', format: '.half 1, 2, 3', description: 'Numbers of 2 bytes.' },
	{ name: '.byte', format: '.byte 1, 2, 3', description: 'Numbers of 1 byte.' },
	{
		name: '.asciiz',
		format: '.asciiz "text"',
		description: 'String that ends with a zero, for SYSCALL 4.'
	},
	{ name: '.ascii', format: '.ascii "text"', description: 'String without a zero at the end.' },
	{ name: '.space', format: '.space 40', description: 'Leaves that many bytes at 0.' },
	{
		name: '.align',
		format: '.align 2',
		description: 'Skips to an address that is a multiple of 2 to that power.'
	},
	{ name: '.eqv', format: '.eqv SIZE 10', description: 'Gives a name to a number.' },
	{ name: '.globl', format: '.globl main', description: 'Accepted, but not needed here.' }
];
