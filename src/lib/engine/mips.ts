/**
 * Runs MIPS programs on a five-stage pipeline, and tells everything that happened in every cycle.
 *
 * `zig build web` puts this file and the WebAssembly one it needs in zig-out/web. To use them:
 *
 *     const simulator = await loadSimulator(fetch('mips.wasm'));
 *     const result = simulator.run({ source: 'li $t0, 5' });
 */

export type Stage = 'fetch' | 'decode' | 'execute' | 'memory' | 'write_back';

export interface Config {
	/** The ways for a result to go straight to an instruction that needs it. Both are on by default. */
	forwarding?: { exToEx?: boolean; memToEx?: boolean };
	/** Whether decode can read a register in the cycle that writes it. It can by default. */
	splitRegisterFile?: boolean;
	/** How fetch guesses where branches go. `never_taken` by default, which does not follow jumps either. */
	predictor?: 'never_taken' | 'always_taken' | 'one_bit' | 'two_bit';
	/** What `one_bit` and `two_bit` say about a branch they have not seen. */
	firstGuessTaken?: boolean;
	/** Where branches, and jumps to a register, find out where to go. `execute` by default. */
	branchStage?: 'decode' | 'execute' | 'memory';
	/** How many cycles, from 1 to 255, instructions take in execute, and loads and stores in memory. */
	latencies?: { alu?: number; multiply?: number; divide?: number; memory?: number };
}

export interface Request {
	source: string;
	/** What the program can read from the console. */
	input?: string;
	/** Values to start with, by the name of the register, as in `$t0` or `$8`. */
	registers?: Record<string, number>;
	/** Whether the program can use any address. If not, one outside its data and stack stops it. */
	openMemory?: boolean;
	config?: Config;
	/** When to give up on a program that does not end. 10,000 by default. */
	maxCycles?: number;
}

/**
 * Something wrong with the source. Lines and columns are counted from 1. `end` is the column after the
 * last character at fault, and the same as `column` if something is missing there.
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
	/** As in `lw $t0, 4($sp)`, with labels for the places it goes to. */
	text: string;
	/** As in `lw`. */
	name: string;
	/** `invalid` is a word that is not an instruction. It stops the program if it gets to run. */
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
	/** What does the work in execute, for `alu`. Each has its own latency. */
	unit?: 'alu' | 'multiplier' | 'divider';
	/** The registers of its first and second operand. A shift by a number has only the second. */
	reads: [string | null, string | null];
	/** Two for the instructions that leave their result in `HI` and `LO`. `$zero` is never here. */
	writes: string[];
	/** The number in it, if it has one. For loads and stores, it is what to add to the address. */
	immediate?: number;
	/** The address that a branch or a jump goes to. */
	target?: number;
}

/**
 * An instruction in a stage. Its `id` counts the instructions in the order they were fetched, so the
 * same instruction of the program gets a new one in every iteration of a loop.
 */
export interface Work {
	id: number;
	pc: number;
	/** Which cycle of its work this is, and how many there are. Only there if they are several. */
	step?: number;
	steps?: number;
}

/** Why an instruction could not leave a stage after the cycle before. `by` is the `id` of the culprit. */
export type Wait =
	| {
			kind: 'data';
			by: number;
			register: string;
			/** The value was not there yet, or it was and there was no way to forward it. */
			reason: 'loading' | 'computing' | 'no_forwarding';
	  }
	/** That instruction was still in the next stage. */
	| { kind: 'occupied'; by: number }
	/** That system call had not run yet. */
	| { kind: 'system_call'; by: number };

export interface Waits {
	fetch?: Wait;
	decode?: Wait;
	execute?: Wait;
}

/**
 * A value that went straight to an instruction. The stages are where both were in this cycle: a value
 * from `memory` had just been computed in execute, and one from `write_back` had just left memory.
 */
export interface Forward {
	register: string;
	value: number;
	from: number;
	fromStage: Stage;
	to: number;
	toStage: Stage;
}

/** Every value of 32 bits is between 0 and 4294967295. `value | 0` gives it with its sign. */
export interface Cycle {
	stages: { fetch?: Work; decode?: Work; execute?: Work; memory?: Work; writeBack?: Work };
	waits?: Waits;
	forwards?: Forward[];
	/** The branch that found out in this cycle where it goes, and whether fetch had gone there. */
	branch?: { by: number; isTaken: boolean; guessedRight: boolean };
	/** Fetch had gone to the wrong place. The `count` instructions behind are not there in the next cycle. */
	discard?: { by: number; stage: Stage; wrongPc: number; rightPc: number; count: number };
	/** The address a load has read, if nothing was ever stored there. */
	unwritten?: number;
	/** The instruction that finished in execute, and what it worked with, in the order of `reads`. */
	executed?: { by: number; operands: [number, number] };
	/** The load or store that finished in memory. */
	access?: { by: number; kind: 'load' | 'store'; address: number; size: number; value: number };
	writes?: { register: string; value: number }[];
	stored?: { address: number; bytes: number[] };
	/** What the program printed. */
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
	/** It wants to read more than there is in `input`. */
	| { kind: 'needs_input' }
	/** It went past its last instruction. */
	| { kind: 'finished' }
	| { kind: 'exited'; code: number }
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
	/** The waits of the cycle after the last one, if there would be one. */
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
 * Every instruction the assembler knows, and how to write it. Names can be in capitals too. The ones
 * that take three registers also take a number as the last one, `div` and `divu` can have three
 * registers, and loads and stores can have a label as their address.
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

// The request and the answer are 32-bit numbers in a row, with the bytes of a text packed into them.
// src/service.zig reads one and writes the other, so what changes here has to change there. The names
// are in the order of the numbers they stand for.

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
const KINDS = 'alu load store branch jump jump_register system_call nop invalid'.split(
	' '
) as Instruction['kind'][];
const UNITS = ['alu', 'multiplier', 'divider'] as const;
const STATUSES = ['running', 'needs_input', 'exited', 'finished', 'fault'] as const;
const LOST_CAUSES =
	'start data_hazard busy_execute busy_memory system_call control_hazard end'.split(
		' '
	) as LostCause[];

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
		(cycles, i) => (bytes[24 + i] = check('a latency', cycles, 0, 255))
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

/** Reads an answer, one thing after another. */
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

	/** A loop, because `Array.from` takes several times longer. */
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
		// The same object serves for every cycle of an instruction, unless its work has several steps.
		const works: Work[] = [];
		return this.list(() => {
			const flags = this.next();
			const stages: Cycle['stages'] = {};
			if (flags & 1) stages.fetch = this.work(works);
			if (flags & 2) stages.decode = this.work(works);
			if (flags & 4) stages.execute = this.work(works);
			if (flags & 8) stages.memory = this.work(works);
			if (flags & 16) stages.writeBack = this.work(works);
			const cycle: Cycle = { stages };
			const waits = this.waits((flags >> 5) & 7);
			if (waits) cycle.waits = waits;
			const forwards = (flags >> 8) & 7;
			if (forwards) cycle.forwards = this.several(forwards, this.forward);
			if (flags & (1 << 11)) {
				const word = this.next();
				cycle.branch = {
					by: word >>> 2,
					isTaken: (word & 2) !== 0,
					guessedRight: (word & 1) !== 0
				};
			}
			if (flags & (1 << 12)) {
				cycle.executed = { by: this.next(), operands: [this.next(), this.next()] };
			}
			if (flags & (1 << 13)) {
				const by = this.next();
				const address = this.next();
				const what = this.next();
				const kind = what & 1 ? 'store' : 'load';
				cycle.access = { by, kind, address, size: what >> 1, value: this.next() };
			}
			if (flags & (1 << 14)) {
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
			if (flags & (1 << 15)) cycle.unwritten = this.next();
			const writes = (flags >> 16) & 3;
			if (writes) cycle.writes = this.several(writes, this.write);
			if (flags & (1 << 18)) {
				cycle.stored = { address: this.next(), bytes: Array.from(this.bytes()) };
			}
			if (flags & (1 << 19)) cycle.output = this.text();
			return cycle;
		});
	}

	private work(works: Work[]): Work {
		const word = this.next();
		const id = word >>> 1;
		const steps = word & 1 ? this.next() : 0;
		// They are numbered in the order of fetch, so a new one is always the next.
		if (id === works.length) works.push({ id, pc: this.next() });
		const work = works[id];
		return steps ? { ...work, step: steps & 0xff, steps: steps >> 8 } : work;
	}

	private waits(flags: number): Waits | undefined {
		if (!flags) return undefined;
		const waits: Waits = {};
		if (flags & 1) waits.fetch = this.wait();
		if (flags & 2) waits.decode = this.wait();
		if (flags & 4) waits.execute = this.wait();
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
			return new Reader(new Uint32Array(mips.memory.buffer, answer, size)).result();
		} catch (error) {
			// Its memory cannot be trusted after this, so the next call starts again.
			this.instance = null;
			throw error;
		}
	}
}

/** Prepares the simulator from the contents of mips.wasm, or a response with them. */
export async function loadSimulator(
	wasm: BufferSource | Response | Promise<Response>
): Promise<Simulator> {
	const source = await wasm;
	const bytes = source instanceof Response ? await source.arrayBuffer() : source;
	return new Simulator(await WebAssembly.compile(bytes));
}

/** The registers after this many cycles, by name. 0 gives the ones the program starts with. */
export function registersAt(run: Run, cycle: number): Record<string, number> {
	const registers = { ...run.start.registers };
	for (const { writes } of run.cycles.slice(0, cycle)) {
		for (const { register, value } of writes ?? []) registers[register] = value;
	}
	return registers;
}

/** The bytes in memory after this many cycles, by address. The ones that are not there are 0. */
export function memoryAt(run: Run, cycle: number): Map<number, number> {
	const memory = new Map<number, number>();
	const { address, base64 } = run.start.data;
	[...atob(base64)].forEach((byte, i) => memory.set(address + i, byte.charCodeAt(0)));
	for (const { stored } of run.cycles.slice(0, cycle)) {
		stored?.bytes.forEach((byte, i) => memory.set(stored.address + i, byte));
	}
	return memory;
}
