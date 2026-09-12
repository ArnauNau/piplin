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
	subi: 'subi $t0, $t1, $t2',
	subiu: 'subiu $t0, $t1, $t2',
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

export class Simulator {
	private instance: Exports | null = null;

	constructor(private readonly module: WebAssembly.Module) {}

	/** Runs a program from start to end. The same request always gives the same result. */
	run(request: Request): Result {
		const answer = JSON.parse(this.call(JSON.stringify(request)));
		if ('error' in answer) throw new Error(answer.error);
		return answer;
	}

	private call(request: string): string {
		this.instance ??= new WebAssembly.Instance(this.module).exports as unknown as Exports;
		const mips = this.instance;
		try {
			const bytes = new TextEncoder().encode(request);
			// WebAssembly numbers are signed, and addresses are not.
			const pointer = mips.allocate(bytes.length) >>> 0;
			if (pointer === 0) throw new Error('not enough memory');
			new Uint8Array(mips.memory.buffer, pointer, bytes.length).set(bytes);
			const size = mips.run(pointer, bytes.length) >>> 0;
			if (size === 0) throw new Error('not enough memory');
			const answer = new Uint8Array(mips.memory.buffer, mips.answerPointer() >>> 0, size);
			return new TextDecoder().decode(answer);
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
