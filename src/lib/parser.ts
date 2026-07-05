import type { Instruction, AluOp, ParseResult, ParseError } from './types';
import { normalizeRegister, isNamedRegister } from './registers';

// R-type: opcode rd, rs1, rs2
const R_TYPE_OPS = ['ADD', 'SUB', 'MUL', 'AND', 'OR', 'XOR', 'SLT'];

// I-type: opcode rd, rs1, imm
const I_TYPE_ALU_OPS = ['ADDI', 'ANDI', 'ORI', 'XORI', 'SLTI'];

// Load: opcode rd, offset(rs1)
const LOAD_OPS = ['LW', 'LB', 'LH'];

// Store: opcode rs2, offset(rs1)
const STORE_OPS = ['SW', 'SB', 'SH'];

// Branch: opcode rs1, rs2, label
const BRANCH_OPS = ['BEQ', 'BNE', 'BLT', 'BGE'];

export const ALL_OPS = [
	...R_TYPE_OPS,
	...I_TYPE_ALU_OPS,
	...LOAD_OPS,
	...STORE_OPS,
	...BRANCH_OPS,
	'NOP'
];

// Map opcodes to ALU operations
const OPCODE_TO_ALU: Record<string, AluOp> = {
	ADD: 'add',
	ADDI: 'add',
	SUB: 'sub',
	MUL: 'mul',
	AND: 'and',
	ANDI: 'and',
	OR: 'or',
	ORI: 'or',
	XOR: 'xor',
	XORI: 'xor',
	SLT: 'slt',
	SLTI: 'slt'
};

// Section markers that programs written for other simulators start with. They change nothing here.
const IGNORED_DIRECTIVES = ['.text', '.globl', '.global'];

// What to write instead of common instructions that aren't supported
const REPLACEMENTS: Record<string, string> = {
	LI: 'ADDI rd, $0, value',
	MOVE: 'ADD rd, rs, $0',
	J: 'BEQ $0, $0, label',
	B: 'BEQ $0, $0, label',
	SUBI: 'ADDI with a negative number',
	ADDU: 'ADD',
	ADDIU: 'ADDI',
	SUBU: 'SUB',
	MULT: 'MUL rd, rs1, rs2'
};

interface Token {
	text: string;
	from: number;
	to: number;
}

interface SourceLine {
	number: number;
	text: string; // instruction without label or comment
	tokens: Token[]; // opcode and operands
	label?: string;
}

/** Position where the comment starts, or the length of the line. */
export function commentStart(line: string): number {
	const start = line.search(/#|\/\//);
	return start === -1 ? line.length : start;
}

export function parseProgram(code: string): ParseResult {
	const labels = new Map<string, number>();
	const errors: ParseError[] = [];
	const registerNames = new Map<string, string>();
	const source: SourceLine[] = [];

	// First pass: split lines, collect labels
	let pendingLabels: string[] = [];
	code.split('\n').forEach((fullLine, i) => {
		const number = i + 1;
		const line = fullLine.slice(0, commentStart(fullLine)).trimEnd();
		let start = 0;

		for (;;) {
			const match = line.slice(start).match(/^\s*([\w.]+)\s*:/);
			if (!match) break;
			const name = match[1];
			if (labels.has(name)) {
				const from = start + match[0].indexOf(name);
				errors.push({
					line: number,
					from,
					to: from + name.length,
					message: `The label ${name} is already used above.`
				});
			} else {
				labels.set(name, source.length);
				pendingLabels.push(name);
			}
			start += match[0].length;
		}

		const tokens: Token[] = [];
		for (const match of line.slice(start).matchAll(/[^\s,]+/g)) {
			const from = start + match.index;
			tokens.push({ text: match[0], from, to: from + match[0].length });
		}
		if (tokens.length === 0 || IGNORED_DIRECTIVES.includes(tokens[0].text.toLowerCase())) {
			return;
		}

		source.push({
			number,
			text: line.slice(start).trim().replace(/\s+/g, ' '),
			tokens,
			label: pendingLabels.length > 0 ? pendingLabels.join(': ') : undefined
		});
		pendingLabels = [];
	});

	// Second pass: parse instructions, resolve branch targets
	const instructions: Instruction[] = [];
	for (const [index, line] of source.entries()) {
		const instr = parseInstruction(line, index, labels, errors, registerNames);
		if (instr) {
			instructions.push(instr);
		}
	}

	errors.sort((a, b) => a.line - b.line || a.from - b.from);
	return { instructions, labels, errors, registerNames };
}

function parseInstruction(
	line: SourceLine,
	index: number,
	labels: Map<string, number>,
	errors: ParseError[],
	registerNames: Map<string, string>
): Instruction | null {
	const { tokens } = line;
	const opcode = tokens[0].text.toUpperCase();
	const base = { raw: line.text, index, opcode, line: line.number, label: line.label };
	let failed = false;

	const fail = (from: number, to: number, message: string) => {
		failed = true;
		errors.push({ line: line.number, from, to, message });
	};
	const failAt = (token: Token, message: string) => fail(token.from, token.to, message);

	// Checks the number of operands. `shape` is what the instruction should look like.
	const expect = (count: number, shape: string): boolean => {
		const last = tokens[tokens.length - 1];
		if (tokens.length - 1 < count) {
			fail(tokens[0].from, last.to, `Incomplete. Write it as ${shape}`);
			return false;
		}
		if (tokens.length - 1 > count) {
			fail(tokens[count + 1].from, last.to, `Too many operands. Write it as ${shape}`);
			return false;
		}
		return true;
	};

	const register = (token: Token, isLast = false): string => {
		const reg = normalizeRegister(token.text);
		if (reg) {
			if (isNamedRegister(token.text) && !registerNames.has(reg)) {
				registerNames.set(reg, token.text.toLowerCase());
			}
			return reg;
		}
		if (/^\$\d+$/.test(token.text)) {
			failAt(token, 'There are 32 registers, $0 to $31.');
		} else if (parseImmediate(token.text) !== null) {
			const immediateOp = `${opcode}I`;
			failAt(
				token,
				isLast && I_TYPE_ALU_OPS.includes(immediateOp)
					? `${opcode} needs a register here. To use a number, write ${immediateOp}.`
					: `This should be a register, such as $${/^\d$/.test(token.text) ? token.text : 1}.`
			);
		} else {
			failAt(token, `${token.text} isn't a register. Use $0 to $31, or names like $t0.`);
		}
		return '$0';
	};

	const memoryOperand = (): { rs1: string; imm: number } => {
		const last = tokens[tokens.length - 1];
		const text = tokens
			.slice(2)
			.map((t) => t.text)
			.join('');
		const match = text.match(/^([^()]*)\(([^()]*)\)$/);
		const imm = match?.[1] ? parseImmediate(match[1]) : 0;
		if (!match || imm === null) {
			fail(tokens[2].from, last.to, 'Write the address as offset(register), such as 4($2).');
			return { rs1: '$0', imm: 0 };
		}
		return { rs1: register({ text: match[2], from: tokens[2].from, to: last.to }), imm };
	};

	if (opcode === 'NOP') {
		return expect(0, 'NOP') ? { ...base, type: 'nop' } : null;
	}

	// R-type: ADD rd, rs1, rs2
	if (R_TYPE_OPS.includes(opcode)) {
		if (!expect(3, `${opcode} rd, rs1, rs2`)) return null;
		const rd = register(tokens[1]);
		const rs1 = register(tokens[2]);
		const rs2 = register(tokens[3], true);
		return failed ? null : { ...base, type: 'alu', rd, rs1, rs2, aluOp: OPCODE_TO_ALU[opcode] };
	}

	// I-type ALU: ADDI rd, rs1, imm
	if (I_TYPE_ALU_OPS.includes(opcode)) {
		if (!expect(3, `${opcode} rd, rs1, number`)) return null;
		const rd = register(tokens[1]);
		const rs1 = register(tokens[2]);
		const imm = parseImmediate(tokens[3].text);
		if (imm === null) {
			failAt(
				tokens[3],
				normalizeRegister(tokens[3].text)
					? `${opcode} needs a number here. To use a register, write ${opcode.slice(0, -1)}.`
					: `${tokens[3].text} isn't a number.`
			);
			return null;
		}
		return failed ? null : { ...base, type: 'alu', rd, rs1, imm, aluOp: OPCODE_TO_ALU[opcode] };
	}

	// Load: LW rd, offset(rs1). Store: SW rs2, offset(rs1)
	const isLoad = LOAD_OPS.includes(opcode);
	if (isLoad || STORE_OPS.includes(opcode)) {
		if (tokens.length < 3) {
			expect(2, `${opcode} ${isLoad ? 'rd' : 'rs2'}, offset(rs1)`);
			return null;
		}
		const reg = register(tokens[1]);
		const address = memoryOperand();
		if (failed) return null;
		return isLoad
			? { ...base, type: 'load', rd: reg, ...address }
			: { ...base, type: 'store', rs2: reg, ...address };
	}

	// Branch: BEQ rs1, rs2, label
	if (BRANCH_OPS.includes(opcode)) {
		if (!expect(3, `${opcode} rs1, rs2, label`)) return null;
		const rs1 = register(tokens[1]);
		const rs2 = register(tokens[2]);
		const targetLabel = tokens[3].text;
		if (!labels.has(targetLabel)) {
			failAt(tokens[3], `No line has the label ${targetLabel}:`);
		}
		return failed ? null : { ...base, type: 'branch', rs1, rs2, targetLabel };
	}

	const replacement = REPLACEMENTS[opcode];
	const similar = replacement ? undefined : ALL_OPS.find((op) => isOneEditAway(op, opcode));
	let message = `${tokens[0].text} isn't a supported instruction.`;
	if (replacement) message += ` Use ${replacement}.`;
	else if (similar) message += ` Did you mean ${similar}?`;
	failAt(tokens[0], message);
	return null;
}

function parseImmediate(text: string): number | null {
	if (!/^[+-]?(\d+|0x[\da-f]+)$/i.test(text)) return null;
	const digits = text.replace(/^[+-]/, '');
	const value = /^0x/i.test(digits) ? parseInt(digits, 16) : parseInt(digits, 10);
	return text.startsWith('-') ? -value : value;
}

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
