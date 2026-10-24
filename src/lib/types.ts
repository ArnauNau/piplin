import type { Instruction as EngineInstruction, Status } from './engine/mips';

export type StageName = 'F' | 'D' | 'E' | 'M' | 'W';

/** Counts the executions in the order they were fetched. A loop gives a new one in every pass. */
export type ExecutionId = number;

export type BranchPredictorType = 'none' | '1bit' | '2bit';

/** Register values by canonical name: $0 to $31, HI and LO. They are signed. */
export type RegisterFile = Record<string, number>;

/** An instruction as the processor runs it. One line of the program can become several. */
export interface Instruction {
	index: number;
	line: number; // 1-based line in the source text
	raw: string; // as the program writes it, if the line is only this instruction
	opcode: string; // the name to show, written like the rest of the program
	name: string; // canonical name, in lower case
	kind: EngineInstruction['kind'];
	unit?: EngineInstruction['unit'];
	reads: [string | null, string | null];
	writes: string[];
	immediate?: number;
	target?: number; // index of the instruction that a branch or a jump goes to
	label?: string; // labels defined at this instruction
	partOf?: string; // name of the instruction in the source, if it became several
	isFirst: boolean; // of its line
}

export interface ForwardingInfo {
	fromExecution: ExecutionId;
	fromStage: 'E' | 'M'; // the stage that had just worked out the value
	register: string;
	value: number;
}

/** What an instruction does in one cycle. */
export interface CycleEntry {
	stage: StageName | 'stall';
	cycleInStage?: number; // for multi-cycle stages: which cycle (1, 2, 3...)
	totalCycles?: number; // for multi-cycle stages: total cycles in this stage
	forwardingFrom?: ForwardingInfo[]; // only in the first cycle of execute
	flushed?: boolean; // thrown away, because of a wrong guess, a jump or a failure
	wait?: Wait; // why it stays where it is
}

export type Wait =
	| {
			kind: 'data';
			by: ExecutionId;
			register: string;
			reason: 'loading' | 'computing' | 'no_forwarding';
	  }
	| { kind: 'occupied'; by: ExecutionId } // the next stage is taken
	| { kind: 'system_call'; by: ExecutionId };

export interface MemoryAccess {
	kind: 'load' | 'store';
	address: number;
	size: number; // in bytes
	value: number;
	unwritten?: boolean; // for a load, true if nothing was ever stored there
}

export interface Guess {
	cycle: number; // when it was found out
	taken: boolean;
	right: boolean;
}

/** One execution of an instruction, with everything it did. */
export interface ExecutionInstance {
	executionId: ExecutionId;
	instruction: Instruction;
	start: number; // cycle of the first entry, from 1
	timeline: CycleEntry[]; // one entry per cycle, without gaps
	operands?: [number, number]; // what it worked with, in the order of `reads`
	access?: MemoryAccess;
	writes: { register: string; value: number }[];
	guess?: Guess; // for branches
	discardedBy?: ExecutionId;
	failure?: { cycle: number; message: string }; // why it stops the program, and when that is known
	output?: string; // what it printed
}

export interface RegisterWrite {
	cycle: number;
	register: string;
	value: number;
}

export interface MemoryWrite {
	cycle: number;
	address: number;
	bytes: number[];
}

/** A stretch of memory that has contents before the first cycle, from `.data`. */
export interface Data {
	address: number;
	bytes: Uint8Array;
}

export interface SimulationResult {
	instructions: Instruction[];
	trace: ExecutionInstance[]; // the position of each one is its id
	totalCycles: number;
	completed: number; // instructions that got to the end
	stalledCycles: number; // cycles in which decode could not go on
	guesses: { total: number; wrong: number };
	start: RegisterFile; // registers before the first cycle
	registerWrites: RegisterWrite[]; // in cycle order
	data: Data;
	memoryWrites: MemoryWrite[]; // in cycle order
	accesses: { cycle: number; address: number; size: number }[]; // loads and stores, in cycle order
	output: { cycle: number; text: string }[]; // what the program printed
	readsInput: boolean;
	status: Status;
}

export interface Config {
	latencies: {
		alu: number; // default ALU latency (add, sub, etc.)
		mul: number;
		div: number;
		mem: number;
	};
	forwarding: {
		exToEx: boolean;
		memToEx: boolean;
	};
	branchPredictor: BranchPredictorType;
	predictorInitial: 'taken' | 'not-taken'; // without a predictor, it is always the prediction
	initialRegisters: RegisterFile; // only those that the user has set
	regFileTransparency: boolean; //true = allow simultaneous / split-cycle, false = wait for WB
	branchStage: 'decode' | 'execute' | 'memory'; // where branches find out where to go
	fetchWaits: 'after' | 'before'; // draw what waits in fetch as F ** D or as ** F D
	input: string; // what the program can read
}

export function defaultConfig(): Config {
	return {
		latencies: {
			alu: 1,
			mul: 6,
			div: 18,
			mem: 2
		},
		forwarding: {
			exToEx: true,
			memToEx: true
		},
		branchPredictor: 'none',
		predictorInitial: 'not-taken',
		initialRegisters: {},
		regFileTransparency: false,
		branchStage: 'execute',
		fetchWaits: 'after',
		input: ''
	};
}

/** Something wrong in the program, or worth knowing about it. */
export interface Remark {
	line: number; // 1-based
	from: number; // first column of the text it is about, 0-based
	to: number; // column after that text
	message: string;
}
