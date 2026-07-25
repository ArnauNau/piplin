import type {
	CycleEntry,
	ExecutionId,
	ExecutionInstance,
	HazardInfo,
	Instruction,
	RegisterFile,
	SimulationResult,
	StageName
} from './types';
import { getSourceRegisters } from './simulator/hazards';

/** Text with registers and instructions kept apart, so that they can be drawn differently. */
export type Part = string | { reg: string } | { code: string };

export interface CellRef {
	exec: ExecutionId;
	cycle: number;
}

/** Connects a cell with the one that explains it. */
export interface Link {
	from: CellRef;
	kind: 'forward' | 'wait';
}

export interface Explanation {
	stage: string;
	lines: Part[][];
	links: Link[];
	registers: string[]; // registers the explanation is about
}

const STAGE_NAMES: Record<StageName, string> = {
	F: 'Fetch',
	D: 'Decode',
	E: 'Execute',
	M: 'Memory',
	W: 'Writeback'
};

const OPERATORS: Record<string, string> = {
	add: '+',
	sub: '−',
	mul: '×',
	and: '&',
	or: '|',
	xor: '^',
	slt: '<'
};

const COMPARISONS: Record<string, [string, string]> = {
	BEQ: ['=', '≠'],
	BNE: ['≠', '='],
	BLT: ['<', '≥'],
	BGE: ['≥', '<']
};

const op = (instr: Instruction): Part => ({ code: instr.opcode });
const reg = (name: string): Part => ({ reg: name });

function entryAt(instance: ExecutionInstance | undefined, cycle: number): CycleEntry | undefined {
	return instance?.timeline[cycle - 1];
}

/** Last cycle that an instance spends in a stage, optionally before another cycle. */
function lastCycleIn(
	instance: ExecutionInstance | undefined,
	stage: StageName,
	before = Infinity
): number | undefined {
	if (!instance) return undefined;
	for (let i = Math.min(instance.timeline.length, before - 1) - 1; i >= 0; i--) {
		const entry = instance.timeline[i];
		if (entry.stage === stage && !entry.flushed) return i + 1;
	}
	return undefined;
}

/** First execute cycle, where forwarded values come in. */
function firstExecute(instance: ExecutionInstance): CycleEntry | undefined {
	return instance.timeline.find((entry) => entry.stage === 'E');
}

/** Register values once the writes of a cycle are done. */
export function registersAfter(
	result: SimulationResult,
	initial: RegisterFile,
	cycle: number
): RegisterFile {
	const values = { ...initial };
	for (const write of result.registerWrites) {
		if (write.cycle > cycle) break;
		values[write.register] = write.value;
	}
	return values;
}

/** Values an instruction works with: forwarded if there are any, else from the register file. */
function operandValues(
	result: SimulationResult,
	initial: RegisterFile,
	instance: ExecutionInstance,
	cycle: number
): (name: string | undefined) => number {
	const values = registersAfter(result, initial, cycle);
	for (const fwd of firstExecute(instance)?.forwardingFrom ?? []) {
		values[fwd.register] = fwd.value;
	}
	return (name) => (name && name !== '$0' ? (values[name] ?? 0) : 0);
}

function list(registers: string[]): Part[] {
	return registers.flatMap((name, i): Part[] => (i === 0 ? [reg(name)] : [' and ', reg(name)]));
}

function negative(value: number): string {
	return value < 0 ? `(${value})` : String(value);
}

function explainDecode(instance: ExecutionInstance): Part[][] {
	const sources = [...new Set(getSourceRegisters(instance.instruction))];
	const forwarded = new Set(
		(firstExecute(instance)?.forwardingFrom ?? []).map((fwd) => fwd.register)
	);
	const read = sources.filter((name) => !forwarded.has(name));
	const lines: Part[][] = [];
	if (read.length > 0) lines.push(['Reads ', ...list(read), '.']);
	if (forwarded.size > 0) {
		lines.push([...list([...forwarded]), ' will be forwarded to execute.']);
	}
	return lines.length > 0 ? lines : [['Needs no registers.']];
}

function explainExecute(
	result: SimulationResult,
	initial: RegisterFile,
	instance: ExecutionInstance
): Part[][] {
	const { instruction: instr, executionId } = instance;
	const lastCycle = lastCycleIn(instance, 'E') ?? 0;
	const value = operandValues(result, initial, instance, lastCycle);

	if (instr.type === 'alu' && instr.aluOp) {
		const left = value(instr.rs1);
		const right = instr.rs2 ? value(instr.rs2) : (instr.imm ?? 0);
		const written = result.registerWrites.find((w) => w.executionId === executionId);
		const sum = `${left} ${OPERATORS[instr.aluOp]} ${negative(right)}`;
		if (instr.rd === '$0')
			return [[`${sum}. The result is lost: `, reg('$0'), ' is always 0.']];
		return written && instr.rd
			? [[reg(instr.rd), ` = ${sum} = ${written.value}`]]
			: [[`Calculates ${sum}.`]];
	}

	if (instr.type === 'load' || instr.type === 'store') {
		const address = value(instr.rs1) + (instr.imm ?? 0);
		return [[`Address = ${value(instr.rs1)} + ${negative(instr.imm ?? 0)} = ${address}`]];
	}

	if (instr.type === 'branch') {
		const prediction = result.predictions.findLast((p) => p.executionId === executionId);
		if (!prediction) return [['Compares the registers.']];
		const symbol = (COMPARISONS[instr.opcode] ?? ['=', '≠'])[prediction.actual ? 0 : 1];
		const outcome = `${value(instr.rs1)} ${symbol} ${value(instr.rs2)}, so the branch is ${prediction.actual ? 'taken' : 'not taken'}.`;
		return [
			[outcome],
			[
				prediction.correct
					? 'The guess was right.'
					: 'The guess was wrong: what was fetched after it is discarded.'
			]
		];
	}

	return [['Nothing to calculate.']];
}

function explainMemory(result: SimulationResult, instance: ExecutionInstance): Part[][] {
	const access = result.memoryAccesses.find((a) => a.executionId === instance.executionId);
	if (!access) {
		const usesMemory = ['load', 'store'].includes(instance.instruction.type);
		return [
			[usesMemory ? 'Accesses memory.' : 'Passes through: only loads and stores use it.']
		];
	}
	return access.kind === 'load'
		? [[`Loads ${access.value} from address ${access.address}.`]]
		: [[`Stores ${access.value} at address ${access.address}.`]];
}

function explainStall(
	result: SimulationResult,
	instance: ExecutionInstance,
	cycle: number
): { lines: Part[][]; links: Link[]; registers: string[] } {
	const hazard = result.hazards.find(
		(h) => h.cycle === cycle && h.executionId === instance.executionId
	);

	if (!hazard) {
		// fetch waits for whatever is stuck in decode
		const ahead = result.hazards.find((h) => h.cycle === cycle)?.executionId;
		const blocker = ahead === undefined ? undefined : result.instanceMap.get(ahead);
		if (ahead === undefined || !blocker) {
			return { lines: [['Waits for the stage ahead.']], links: [], registers: [] };
		}
		return {
			lines: [['Waits: ', op(blocker.instruction), ' is still in decode.']],
			links: [{ from: { exec: ahead, cycle }, kind: 'wait' }],
			registers: []
		};
	}

	const producerId = hazard.dependsOnExecution;
	const producer = producerId === undefined ? undefined : result.instanceMap.get(producerId);
	if (producerId === undefined || !producer) {
		return { lines: [[hazard.description]], links: [], registers: [] };
	}
	const from = (at: number | undefined): Link[] => [
		{ from: { exec: producerId, cycle: at ?? cycle }, kind: 'wait' }
	];
	const by = op(producer.instruction);

	if (!hazard.register?.startsWith('$')) {
		const inMemory = hazard.register === 'MEM';
		const until = lastCycleIn(producer, inMemory ? 'M' : 'E');
		return {
			lines: [
				[
					'Waits: ',
					by,
					` is in ${inMemory ? 'memory' : 'execute'}${until ? ` until cycle ${until}` : ''}.`
				]
			],
			links: from(until),
			registers: []
		};
	}

	const { register } = hazard;
	const executeIndex = instance.timeline.findIndex((entry) => entry.stage === 'E');
	const forwarding = instance.timeline[executeIndex]?.forwardingFrom?.find(
		(fwd) => fwd.register === register && fwd.fromExecution === producerId
	);
	const registers = [register];

	if (forwarding) {
		const ready = lastCycleIn(producer, forwarding.fromStage, executeIndex + 1);
		return {
			lines: [['Waits for ', reg(register), ': ', by, ` has it ready after cycle ${ready}.`]],
			links: from(ready),
			registers
		};
	}

	const written = lastCycleIn(producer, 'W');
	return {
		lines: [
			[
				'Waits for ',
				reg(register),
				': ',
				by,
				written ? ` writes it in cycle ${written}.` : ' has yet to write it.'
			]
		],
		links: from(written),
		registers
	};
}

/** Says what one instruction does in one cycle, and why. */
export function explainCell(
	result: SimulationResult,
	initial: RegisterFile,
	exec: ExecutionId,
	cycle: number
): Explanation | null {
	const instance = result.instanceMap.get(exec);
	const entry = entryAt(instance, cycle);
	if (!instance || !entry || entry.stage === 'bubble') return null;
	const { instruction: instr } = instance;

	if (entry.stage === 'stall') {
		return { stage: 'Stall', ...explainStall(result, instance, cycle) };
	}

	if (entry.flushed) {
		const branch = result.predictions.find(
			(p) =>
				!p.correct && lastCycleIn(result.instanceMap.get(p.executionId), 'E') === cycle - 1
		);
		const branchInstr = branch && result.instanceMap.get(branch.executionId)?.instruction;
		return {
			stage: 'Flushed',
			lines: [
				branchInstr
					? ['Should not have been fetched: ', op(branchInstr), ' was guessed wrong.']
					: ['Should not have been fetched: a branch was guessed wrong.']
			],
			links: branch
				? [{ from: { exec: branch.executionId, cycle: cycle - 1 }, kind: 'wait' }]
				: [],
			registers: []
		};
	}

	const steps =
		entry.totalCycles && entry.totalCycles > 1
			? `, ${entry.cycleInStage} of ${entry.totalCycles}`
			: '';
	const explanation: Explanation = {
		stage: STAGE_NAMES[entry.stage] + steps,
		lines: [],
		links: [],
		registers: []
	};

	switch (entry.stage) {
		case 'F':
			explanation.lines = [['Reads the instruction from memory.']];
			break;
		case 'D':
			explanation.lines = explainDecode(instance);
			break;
		case 'E': {
			const before = entryAt(instance, cycle - 1);
			const isFirst = before?.stage !== 'E';
			// the same step twice in a row: it could not move on
			const isHeld = !isFirst && before?.cycleInStage === entry.cycleInStage;
			const blocker = isHeld
				? result.trace.find((other) => entryAt(other, cycle)?.stage === 'M')
				: undefined;
			if (blocker) {
				const until = lastCycleIn(blocker, 'M') ?? cycle;
				explanation.lines = [
					['Waits: ', op(blocker.instruction), ` is in memory until cycle ${until}.`]
				];
				explanation.links = [
					{ from: { exec: blocker.executionId, cycle: until }, kind: 'wait' }
				];
				break;
			}

			explanation.lines = explainExecute(result, initial, instance);
			for (const fwd of isFirst ? (entry.forwardingFrom ?? []) : []) {
				const producer = result.instanceMap.get(fwd.fromExecution);
				const at = lastCycleIn(producer, fwd.fromStage, cycle);
				if (!producer || !at) continue;
				explanation.lines.push([
					reg(fwd.register),
					` = ${fwd.value}, forwarded from `,
					op(producer.instruction),
					` in ${STAGE_NAMES[fwd.fromStage].toLowerCase()}.`
				]);
				explanation.links.push({
					from: { exec: fwd.fromExecution, cycle: at },
					kind: 'forward'
				});
				explanation.registers.push(fwd.register);
			}
			break;
		}
		case 'M':
			explanation.lines = explainMemory(result, instance);
			break;
		case 'W': {
			const write = result.registerWrites.find((w) => w.executionId === exec);
			explanation.lines = write
				? [[`Writes ${write.value} to `, reg(write.register), '.']]
				: [[instr.rd === '$0' ? 'Nothing to write: $0 is always 0.' : 'Nothing to write.']];
			break;
		}
	}
	return explanation;
}

export interface StallSummary {
	cycles: number;
	reason: Part[];
}

function reasonKey(hazard: HazardInfo, other: number): string {
	return `${hazard.register}|${other}`;
}

/** Stalls of an instruction over the whole run: the ones it suffers and the ones it causes. */
export function summarizeStalls(
	result: SimulationResult,
	instructionIndex: number
): { suffered: StallSummary[]; caused: StallSummary[] } {
	const suffered = new Map<string, StallSummary>();
	const caused = new Map<string, StallSummary>();

	const add = (into: Map<string, StallSummary>, key: string, reason: () => Part[]) => {
		const known = into.get(key);
		if (known) known.cycles++;
		else into.set(key, { cycles: 1, reason: reason() });
	};

	for (const hazard of result.hazards) {
		const victim = result.instanceMap.get(hazard.executionId)?.instruction;
		const cause =
			hazard.dependsOnExecution === undefined
				? undefined
				: result.instanceMap.get(hazard.dependsOnExecution)?.instruction;
		if (!victim || !cause) continue;
		const register = hazard.register?.startsWith('$') ? hazard.register : undefined;
		const where = hazard.register === 'MEM' ? 'memory' : 'execute';

		if (victim.index === instructionIndex) {
			add(suffered, reasonKey(hazard, cause.index), () =>
				register
					? ['waiting for ', reg(register), ' from ', op(cause), ` on line ${cause.line}`]
					: ['waiting for ', op(cause), ` on line ${cause.line} to leave ${where}`]
			);
		}
		if (cause.index === instructionIndex) {
			add(caused, reasonKey(hazard, victim.index), () =>
				register
					? [op(victim), ` on line ${victim.line} waits for `, reg(register)]
					: [op(victim), ` on line ${victim.line} waits for ${where}`]
			);
		}
	}
	return { suffered: [...suffered.values()], caused: [...caused.values()] };
}
