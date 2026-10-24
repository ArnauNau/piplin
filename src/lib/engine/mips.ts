/**
 * Runs MIPS programs on a five-stage pipeline, and reports everything that happens in every cycle.
 *
 * `zig build web` puts this file and mips.wasm in zig-out/web. To use them:
 *
 *     const simulator = await loadSimulator(fetch('mips.wasm'));
 *     const result = simulator.run({ source: 'li $t0, 5' });
 */

export type Stage = 'fetch' | 'decode' | 'execute' | 'memory' | 'write_back';

export interface Config {
	/** The forwarding paths. Both are on by default. */
	forwarding?: { exToEx?: boolean; memToEx?: boolean };
	/** Whether decode can read a register in the cycle that writes it. On by default. */
	splitRegisterFile?: boolean;
	/** How fetch predicts branches. `never_taken` by default, which doesn't follow jumps either. */
	predictor?: 'never_taken' | 'always_taken' | 'one_bit' | 'two_bit';
	/** What `one_bit` and `two_bit` predict for a branch they haven't seen. */
	firstGuessTaken?: boolean;
	/** Where branches and jumps to a register are resolved. `execute` by default. */
	branchStage?: 'decode' | 'execute' | 'memory';
	/** How many cycles instructions take in execute, and loads and stores in memory. From 1, the default, to 255. */
	latencies?: { alu?: number; multiply?: number; divide?: number; memory?: number };
}

export interface Request {
	source: string;
	/** What the program can read from the console. */
	input?: string;
	/** Initial values, by register name, as in `$t0` or `$8`. */
	registers?: Record<string, number>;
	/** Whether loads and stores can use any address. If not, one outside the data and the stack is a fault. */
	openMemory?: boolean;
	config?: Config;
	/** Where to stop a program that doesn't end. 10,000 by default. */
	maxCycles?: number;
}

/**
 * An error in the source. Lines and columns are counted from 1, and columns count characters as
 * JavaScript strings do. `end` is the column after the last character at fault, or the same as `column` if
 * something is missing there.
 */
export interface Mistake {
	line: number;
	column: number;
	end: number;
	message: string;
}

/** An instruction of the program, as the processor runs it. One line of source can become several. */
export interface Instruction {
	address: number;
	word: number;
	line: number;
	/** As in `lw $t0, 4($sp)`. The target of a branch or a jump is its label, if it has one. */
	text: string;
	/** As in `lw`. */
	name: string;
	/** `invalid` is a word that isn't an instruction. Running it is a fault. */
	kind:
		| 'alu'
		| 'load'
		| 'store'
		| 'branch'
		| 'jump'
		| 'jump_register'
		| 'system_call'
		| 'nop'
		| 'invalid';
	/** The unit that an `alu` instruction uses in execute. Each has its own latency. */
	unit?: 'alu' | 'multiplier' | 'divider';
	/** The registers of its two operands. A shift by a number only has the second. */
	reads: [string | null, string | null];
	/** Two if the result goes to `HI` and `LO`. Never `$zero`. */
	writes: string[];
	/** Its immediate, if it has one. For loads and stores, this is the offset. */
	immediate?: number;
	/** The address that a branch or a jump goes to. */
	target?: number;
}

/**
 * An instruction in a stage. Ids are in fetch order, and in a loop the same instruction of the program
 * has a new one in every iteration.
 */
export interface Work {
	id: number;
	pc: number;
	/** Which of its cycles in this stage this is, and how many it needs. Only if it needs several. */
	step?: number;
	steps?: number;
}

/** Why an instruction couldn't leave its stage after the last cycle. `by` is the `id` it waited for. */
export type Wait =
	| {
			kind: 'data';
			by: number;
			register: string;
			/** The value wasn't ready yet, or there was no path to forward it. */
			reason: 'loading' | 'computing' | 'no_forwarding';
	  }
	/** That instruction was still in the next stage. */
	| { kind: 'occupied'; by: number }
	/** That system call hadn't run yet. */
	| { kind: 'system_call'; by: number };

export interface Waits {
	fetch?: Wait;
	decode?: Wait;
	execute?: Wait;
}

/**
 * A forwarded value. The stages are where both instructions were in this cycle, so a value from `memory`
 * was computed in execute in the last cycle, and one from `write_back` had just left memory.
 */
export interface Forward {
	register: string;
	value: number;
	from: number;
	fromStage: Stage;
	to: number;
	toStage: Stage;
}

/** All 32-bit values are unsigned. `value | 0` makes them signed. */
export interface Cycle {
	stages: { fetch?: Work; decode?: Work; execute?: Work; memory?: Work; writeBack?: Work };
	waits?: Waits;
	forwards?: Forward[];
	/** The branch resolved in this cycle, and whether it was predicted right. */
	branch?: { by: number; isTaken: boolean; guessedRight: boolean };
	/** Fetch was at the wrong address. The `count` instructions behind `by` are flushed after this cycle. */
	discard?: { by: number; stage: Stage; wrongPc: number; rightPc: number; count: number };
	/**
	 * An instruction failed. The `count` instructions behind it are flushed after this cycle, and the
	 * program stops when it is in write back, unless a branch before it turns out to be mispredicted. System
	 * calls and jumps to a bad address aren't here, because they stop the program at once.
	 */
	failure?: { by: number; stage: Stage; message: string; count: number };
	/** The address of a load, if nothing was ever stored there. */
	unwritten?: number;
	/** The instruction that finished execute, and the values of its `reads`. */
	executed?: { by: number; operands: [number, number] };
	/** The load or store that finished memory. */
	access?: { by: number; kind: 'load' | 'store'; address: number; size: number; value: number };
	writes?: { register: string; value: number }[];
	stored?: { address: number; bytes: number[] };
	/** What the program printed. A character that takes several cycles to print is in the last one. */
	output?: string;
}

/** Why a cycle finished no instruction. */
export type LostCause =
	| 'start'
	| 'data_hazard'
	| 'busy_execute'
	| 'busy_memory'
	| 'system_call'
	| 'control_hazard'
	| 'end';

export type Status =
	/** It reached `maxCycles`. */
	| { kind: 'running' }
	/** It needs more than `input` has. */
	| { kind: 'needs_input' }
	/** It ran past its last instruction. */
	| { kind: 'finished' }
	| { kind: 'exited'; code: number }
	/** `pc` and `line` are those of the instruction that failed, or of the jump to a bad address. */
	| { kind: 'fault'; message: string; pc: number; line?: number };

export interface Run {
	program: {
		entry: number;
		instructions: Instruction[];
		labels: { name: string; address: number }[];
	};
	/** The state before the first cycle. */
	start: { registers: Record<string, number>; data: { address: number; base64: string } };
	cycles: Cycle[];
	/** The waits of the next cycle, if the run ended with an instruction waiting. */
	nextWaits: Waits | null;
	status: Status;
	statistics: {
		cycles: number;
		instructions: number;
		branches: number;
		mispredicted: number;
		lost: Record<LostCause, number>;
	};
}

export type Result = Run | { mistakes: Mistake[] };

/**
 * Every instruction that the assembler knows, and how to write it. Uppercase works too. The ones with
 * three registers also take a number as the last operand, except `sllv`, `srlv` and `srav`. `div` and `divu`
 * also take three operands, and loads and stores also take a label as the address.
 */
export const instructions: Record<string, string> = {
	add: 'add $t0, $t1, $t2',
	addu: 'addu $t0, $t1, $t2',
	sub: 'sub $t0, $t1, $t2',
	subu: 'subu $t0, $t1, $t2',
	and: 'and $t0, $t1, $t2',
	or: 'or $t0, $t1, $t2',
	xor: 'xor $t0, $t1, $t2',
	nor: 'nor $t0, $t1, $t2',
	slt: 'slt $t0, $t1, $t2',
	sltu: 'sltu $t0, $t1, $t2',
	sll: 'sll $t0, $t1, 4',
	srl: 'srl $t0, $t1, 4',
	sra: 'sra $t0, $t1, 4',
	sllv: 'sllv $t0, $t1, $t2',
	srlv: 'srlv $t0, $t1, $t2',
	srav: 'srav $t0, $t1, $t2',
	mul: 'mul $t0, $t1, $t2',
	mult: 'mult $t0, $t1',
	multu: 'multu $t0, $t1',
	div: 'div $t0, $t1',
	divu: 'divu $t0, $t1',
	mfhi: 'mfhi $t0',
	mflo: 'mflo $t0',
	mthi: 'mthi $t0',
	mtlo: 'mtlo $t0',
	addi: 'addi $t0, $t1, 4',
	addiu: 'addiu $t0, $t1, 4',
	slti: 'slti $t0, $t1, 4',
	sltiu: 'sltiu $t0, $t1, 4',
	andi: 'andi $t0, $t1, 4',
	ori: 'ori $t0, $t1, 4',
	xori: 'xori $t0, $t1, 4',
	lui: 'lui $t0, 4',
	lb: 'lb $t0, 4($t1)',
	lbu: 'lbu $t0, 4($t1)',
	lh: 'lh $t0, 4($t1)',
	lhu: 'lhu $t0, 4($t1)',
	lw: 'lw $t0, 4($t1)',
	sb: 'sb $t0, 4($t1)',
	sh: 'sh $t0, 4($t1)',
	sw: 'sw $t0, 4($t1)',
	beq: 'beq $t0, $t1, label',
	bne: 'bne $t0, $t1, label',
	blez: 'blez $t0, label',
	bgtz: 'bgtz $t0, label',
	bltz: 'bltz $t0, label',
	bgez: 'bgez $t0, label',
	bltzal: 'bltzal $t0, label',
	bgezal: 'bgezal $t0, label',
	j: 'j label',
	jal: 'jal label',
	jr: 'jr $t0',
	jalr: 'jalr $t0',
	syscall: 'syscall',
	nop: 'nop',
	move: 'move $t0, $t1',
	li: 'li $t0, 4',
	la: 'la $t0, label',
	neg: 'neg $t0, $t1',
	negu: 'negu $t0, $t1',
	not: 'not $t0, $t1',
	abs: 'abs $t0, $t1',
	rem: 'rem $t0, $t1, $t2',
	remu: 'remu $t0, $t1, $t2',
	subi: 'subi $t0, $t1, 4',
	subiu: 'subiu $t0, $t1, 4',
	seq: 'seq $t0, $t1, $t2',
	sne: 'sne $t0, $t1, $t2',
	sgt: 'sgt $t0, $t1, $t2',
	sgtu: 'sgtu $t0, $t1, $t2',
	sge: 'sge $t0, $t1, $t2',
	sgeu: 'sgeu $t0, $t1, $t2',
	sle: 'sle $t0, $t1, $t2',
	sleu: 'sleu $t0, $t1, $t2',
	b: 'b label',
	beqz: 'beqz $t0, label',
	bnez: 'bnez $t0, label',
	blt: 'blt $t0, $t1, label',
	bltu: 'bltu $t0, $t1, label',
	ble: 'ble $t0, $t1, label',
	bleu: 'bleu $t0, $t1, label',
	bgt: 'bgt $t0, $t1, label',
	bgtu: 'bgtu $t0, $t1, label',
	bge: 'bge $t0, $t1, label',
	bgeu: 'bgeu $t0, $t1, label'
};

interface Exports {
	memory: WebAssembly.Memory;
	allocate(size: number): number;
	run(request: number, size: number): number;
	answerPointer(): number;
}

// The request and the answer are arrays of 32-bit numbers, with the bytes of any text packed into them.
// src/service.zig reads the request and writes the answer, so any change to the format has to be made there
// too. Its tests check that these lists have the same names in the same order as the enums of the library.

const HEADER_SIZE = 40; // in numbers
const TEXT_START = 0x00400000;
const DATA_START = 0x10010000;

const REGISTERS =
	'zero at v0 v1 a0 a1 a2 a3 t0 t1 t2 t3 t4 t5 t6 t7 s0 s1 s2 s3 s4 s5 s6 s7 t8 t9 k0 k1 gp sp fp ra'
		.split(' ')
		.map((name) => `$${name}`)
		.concat('HI', 'LO');
const PREDICTORS = ['never_taken', 'always_taken', 'one_bit', 'two_bit'] as const;
const STAGES = ['fetch', 'decode', 'execute', 'memory', 'write_back'] as const;
const WAIT_KINDS = ['data', 'occupied', 'system_call'] as const;
const WAIT_REASONS = ['loading', 'computing', 'no_forwarding'] as const;
const KINDS = [
	'alu',
	'load',
	'store',
	'branch',
	'jump',
	'jump_register',
	'system_call',
	'nop',
	'invalid'
] as const;
const UNITS = ['alu', 'multiplier', 'divider'] as const;
const STATUSES = ['running', 'needs_input', 'exited', 'finished', 'fault'] as const;
const LOST_CAUSES = [
	'start',
	'data_hazard',
	'busy_execute',
	'busy_memory',
	'system_call',
	'control_hazard',
	'end'
] as const;

/** The first bit of each field of `CycleFlags`. */
const BIT = {
	fetch: 0,
	decode: 1,
	execute: 2,
	memory: 3,
	writeBack: 4,
	waits: 5,
	forwards: 8,
	branch: 11,
	executed: 12,
	access: 13,
	discard: 14,
	unwritten: 15,
	writes: 16,
	stored: 18,
	output: 19,
	failure: 20
};

function indexOfRegister(name: string): number {
	const bare = name.replace(/^\$+/, '').toLowerCase();
	const index = /^\d{1,2}$/.test(bare)
		? Number(bare)
		: REGISTERS.indexOf(`$${bare === 's8' ? 'fp' : bare}`);
	if (index < 0 || index > 31) throw new Error(`there is no register ${name}`);
	return index;
}

function check(what: string, value: number, min: number, max: number): number {
	if (!Number.isInteger(value) || value < min || value > max) {
		throw new Error(`${what} has to be a whole number from ${min} to ${max}`);
	}
	return value;
}

function encode({ source, input = '', registers = {}, ...rest }: Request): Uint8Array {
	const { openMemory = false, maxCycles = 10_000, config = {} } = rest;
	const { forwarding = {}, latencies = {}, predictor = 'never_taken' } = config;
	const texts = [source, input].map((text) => new TextEncoder().encode(text));

	const bytes = new Uint8Array(HEADER_SIZE * 4 + texts[0].length + texts[1].length);
	const header = new Uint32Array(bytes.buffer, 0, HEADER_SIZE);
	header[0] = texts[0].length;
	header[1] = texts[1].length;
	header[2] = check('maxCycles', maxCycles, 0, 0xffffffff);
	[
		forwarding.exToEx ?? true,
		forwarding.memToEx ?? true,
		config.splitRegisterFile ?? true,
		config.firstGuessTaken ?? false,
		openMemory
	].forEach((flag, i) => (header[3] |= Number(flag) << i));
	header[4] = check('predictor', PREDICTORS.indexOf(predictor), 0, PREDICTORS.length - 1);
	header[5] = check('branchStage', STAGES.indexOf(config.branchStage ?? 'execute') - 1, 0, 2);
	const { alu = 1, multiply = 1, divide = 1, memory = 1 } = latencies;
	[alu, multiply, divide, memory].forEach(
		(cycles, i) => (bytes[24 + i] = check('a latency', cycles, 1, 255))
	);
	for (const [name, value] of Object.entries(registers)) {
		const index = indexOfRegister(name);
		if (!Number.isInteger(value) || value < -0x80000000 || value > 0xffffffff) {
			throw new Error(`the value of ${name} doesn't fit in 32 bits`);
		}
		header[7] |= 1 << index;
		header[8 + index] = value;
	}
	bytes.set(texts[0], HEADER_SIZE * 4);
	bytes.set(texts[1], HEADER_SIZE * 4 + texts[0].length);
	return bytes;
}

/** Reads an answer in order. */
class Reader {
	private at = 0;
	private readonly decoder = new TextDecoder();

	constructor(private readonly words: Uint32Array) {}

	next(): number {
		return this.words[this.at++];
	}

	bytes(): Uint8Array {
		const size = this.next();
		const start = this.words.byteOffset + this.at * 4;
		this.at += (size + 3) >> 2;
		return new Uint8Array(this.words.buffer, start, size);
	}

	text(): string {
		return this.decoder.decode(this.bytes());
	}

	/** A loop, because `Array.from` is several times slower. */
	several<T>(count: number, read: (this: Reader, index: number) => T): T[] {
		const items: T[] = [];
		for (let i = 0; i < count; i++) items.push(read.call(this, i));
		return items;
	}

	list<T>(read: (this: Reader, index: number) => T): T[] {
		return this.several(this.next(), read);
	}

	result(): Result {
		if (this.next() === 1) {
			return {
				mistakes: this.list(() => ({
					line: this.next(),
					column: this.next(),
					end: this.next(),
					message: this.text()
				}))
			};
		}
		return {
			program: {
				entry: this.next(),
				instructions: this.list(this.instruction),
				labels: this.list(() => {
					const address = this.next();
					return { name: this.text(), address };
				})
			},
			start: {
				registers: Object.fromEntries(REGISTERS.map((name) => [name, this.next()])),
				data: { address: DATA_START, base64: toBase64(this.bytes()) }
			},
			cycles: this.cycles(),
			nextWaits: this.waits(this.next()) ?? null,
			status: this.status(),
			statistics: {
				cycles: this.next(),
				instructions: this.next(),
				branches: this.next(),
				mispredicted: this.next(),
				lost: Object.fromEntries(
					LOST_CAUSES.map((cause) => [cause, this.next()])
				) as Record<LostCause, number>
			}
		};
	}

	private instruction(index: number): Instruction {
		const word = this.next();
		const line = this.next();
		const what = this.next();
		const registers = this.next();
		const number = this.next();
		const text = this.text();

		const kind = KINDS[what & 0xff];
		const register = (shift: number): string | undefined =>
			REGISTERS[(registers >>> shift) & 0xff];
		const written = register(16);
		const second = register(24);
		const instruction: Instruction = {
			address: TEXT_START + index * 4,
			word,
			line,
			text,
			name: text.split(' ', 1)[0],
			kind,
			reads: [register(0) ?? null, register(8) ?? null],
			writes:
				written === undefined ? [] : second === undefined ? [written] : [written, second]
		};
		if (kind === 'alu') instruction.unit = UNITS[(what >> 8) & 0xff];
		if (what >> 16) {
			if (kind === 'branch' || kind === 'jump') instruction.target = number;
			else instruction.immediate = number | 0;
		}
		return instruction;
	}

	private cycles(): Cycle[] {
		// A program can print the bytes of one character in different cycles.
		const output = new TextDecoder('utf-8', { ignoreBOM: true });
		let printed: Cycle | undefined;
		// An instruction has the same object in every cycle, except in the stages where it needs several.
		const works: Work[] = [];
		const cycles = this.list(() => {
			const flags = this.next();
			const stages: Cycle['stages'] = {};
			if (flags & (1 << BIT.fetch)) stages.fetch = this.work(works);
			if (flags & (1 << BIT.decode)) stages.decode = this.work(works);
			if (flags & (1 << BIT.execute)) stages.execute = this.work(works);
			if (flags & (1 << BIT.memory)) stages.memory = this.work(works);
			if (flags & (1 << BIT.writeBack)) stages.writeBack = this.work(works);
			const cycle: Cycle = { stages };
			const waits = this.waits((flags >> BIT.waits) & 7);
			if (waits) cycle.waits = waits;
			const forwards = (flags >> BIT.forwards) & 7;
			if (forwards) cycle.forwards = this.several(forwards, this.forward);
			if (flags & (1 << BIT.branch)) {
				const word = this.next();
				cycle.branch = {
					by: word >>> 2,
					isTaken: (word & 2) !== 0,
					guessedRight: (word & 1) !== 0
				};
			}
			if (flags & (1 << BIT.executed)) {
				cycle.executed = { by: this.next(), operands: [this.next(), this.next()] };
			}
			if (flags & (1 << BIT.access)) {
				const by = this.next();
				const address = this.next();
				const what = this.next();
				const kind = what & 1 ? 'store' : 'load';
				cycle.access = { by, kind, address, size: what >> 1, value: this.next() };
			}
			if (flags & (1 << BIT.discard)) {
				const by = this.next();
				const what = this.next();
				cycle.discard = {
					by,
					stage: STAGES[what & 0xff],
					wrongPc: this.next(),
					rightPc: this.next(),
					count: what >> 8
				};
			}
			if (flags & (1 << BIT.unwritten)) cycle.unwritten = this.next();
			const writes = (flags >> BIT.writes) & 3;
			if (writes) cycle.writes = this.several(writes, this.write);
			if (flags & (1 << BIT.stored)) {
				cycle.stored = { address: this.next(), bytes: Array.from(this.bytes()) };
			}
			if (flags & (1 << BIT.output)) {
				const text = output.decode(this.bytes(), { stream: true });
				if (text) cycle.output = text;
				printed = cycle;
			}
			if (flags & (1 << BIT.failure)) {
				const by = this.next();
				const what = this.next();
				const stage = STAGES[what & 0xff];
				cycle.failure = { by, stage, message: this.text(), count: what >> 8 };
			}
			return cycle;
		});
		const rest = output.decode();
		if (printed && rest) printed.output = (printed.output ?? '') + rest;
		return cycles;
	}

	private work(works: Work[]): Work {
		const word = this.next();
		const id = word >>> 1;
		const steps = word & 1 ? this.next() : 0;
		// Ids are in fetch order, so a new instruction always has the next one.
		if (id === works.length) works.push({ id, pc: this.next() });
		const work = works[id];
		return steps ? { ...work, step: steps & 0xff, steps: steps >> 8 } : work;
	}

	private waits(flags: number): Waits | undefined {
		if (!flags) return undefined;
		const waits: Waits = {};
		if (flags & (1 << BIT.fetch)) waits.fetch = this.wait();
		if (flags & (1 << BIT.decode)) waits.decode = this.wait();
		if (flags & (1 << BIT.execute)) waits.execute = this.wait();
		return waits;
	}

	private wait(): Wait {
		const what = this.next();
		const kind = WAIT_KINDS[what & 0xff];
		const by = this.next();
		if (kind !== 'data') return { kind, by };
		return {
			kind,
			by,
			register: REGISTERS[what >> 16],
			reason: WAIT_REASONS[(what >> 8) & 0xff]
		};
	}

	private write(): { register: string; value: number } {
		return { register: REGISTERS[this.next()], value: this.next() };
	}

	private forward(): Forward {
		const what = this.next();
		return {
			register: REGISTERS[what & 0xff],
			value: this.next(),
			from: this.next(),
			fromStage: STAGES[(what >> 8) & 0xff],
			to: this.next(),
			toStage: STAGES[what >> 16]
		};
	}

	private status(): Status {
		const kind = STATUSES[this.next()];
		if (kind === 'exited') return { kind, code: this.next() };
		if (kind !== 'fault') return { kind };
		const pc = this.next();
		const line = this.next();
		const message = this.text();
		return line ? { kind, message, pc, line } : { kind, message, pc };
	}
}

/** Columns are bytes in the engine. This makes them positions of the text, as JavaScript has it. */
function toTextColumns(mistakes: Mistake[], source: string): Mistake[] {
	const lines = source.split('\n');
	const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
	return mistakes.map((mistake) => {
		const bytes = new TextEncoder().encode(lines[mistake.line - 1]);
		const toText = (column: number) => decoder.decode(bytes.subarray(0, column - 1)).length + 1;
		return { ...mistake, column: toText(mistake.column), end: toText(mistake.end) };
	});
}

function toBase64(bytes: Uint8Array): string {
	let text = '';
	for (const byte of bytes) text += String.fromCharCode(byte);
	return btoa(text);
}

export class Simulator {
	private instance: Exports | null = null;

	constructor(private readonly module: WebAssembly.Module) {}

	/** Runs a program from start to end. The same request always gives the same result. */
	run(request: Request): Result {
		const bytes = encode(request);
		this.instance ??= new WebAssembly.Instance(this.module).exports as unknown as Exports;
		const mips = this.instance;
		try {
			// WebAssembly numbers are signed, and addresses are not.
			const pointer = mips.allocate(bytes.length) >>> 0;
			if (pointer === 0) throw new Error('not enough memory');
			new Uint8Array(mips.memory.buffer, pointer, bytes.length).set(bytes);
			const size = mips.run(pointer, bytes.length) >>> 0;
			if (size === 0) throw new Error('not enough memory');
			const answer = mips.answerPointer() >>> 0;
			const result = new Reader(new Uint32Array(mips.memory.buffer, answer, size)).result();
			if (!('mistakes' in result)) return result;
			return { mistakes: toTextColumns(result.mistakes, request.source) };
		} catch (error) {
			// Its memory can be corrupt, so the next call starts with a new instance.
			this.instance = null;
			throw error;
		}
	}
}

/** Compiles the contents of mips.wasm, or a response with them. */
export async function loadSimulator(
	wasm: BufferSource | Response | Promise<Response>
): Promise<Simulator> {
	const source = await wasm;
	const bytes = source instanceof Response ? await source.arrayBuffer() : source;
	return new Simulator(await WebAssembly.compile(bytes));
}

/** The registers after this many cycles, by name. 0 gives the initial ones. */
export function registersAt(run: Run, cycle: number): Record<string, number> {
	const registers = { ...run.start.registers };
	for (const { writes } of run.cycles.slice(0, cycle)) {
		for (const { register, value } of writes ?? []) registers[register] = value;
	}
	return registers;
}

/** The bytes in memory after this many cycles, by address. Missing addresses are 0. */
export function memoryAt(run: Run, cycle: number): Map<number, number> {
	const memory = new Map<number, number>();
	const { address, base64 } = run.start.data;
	[...atob(base64)].forEach((byte, i) => memory.set(address + i, byte.charCodeAt(0)));
	for (const { stored } of run.cycles.slice(0, cycle)) {
		stored?.bytes.forEach((byte, i) => memory.set(stored.address + i, byte));
	}
	return memory;
}
