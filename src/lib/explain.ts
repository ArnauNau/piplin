import type {
	CycleEntry,
	ExecutionId,
	ExecutionInstance,
	Instruction,
	RegisterFile,
	SimulationResult,
	StageName
} from './types';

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

/** How each comparison reads when it is true, and when it isn't. */
const COMPARISONS: Record<string, [string, string]> = {
	beq: ['=', '≠'],
	bne: ['≠', '='],
	blez: ['≤', '>'],
	bgtz: ['>', '≤'],
	bltz: ['<', '≥'],
	bgez: ['≥', '<'],
	bltzal: ['<', '≥'],
	bgezal: ['≥', '<']
};

const op = (instr: Instruction): Part => ({ code: instr.opcode });
const reg = (name: string): Part => ({ reg: name });
const negative = (value: number) => (value < 0 ? `(${value})` : String(value));

/** Addresses of data and stack are too long to be read in decimal. */
export function formatAddress(address: number): string {
	return address < 0x10000 ? String(address) : `0x${address.toString(16)}`;
}

function entryAt(instance: ExecutionInstance | undefined, cycle: number): CycleEntry | undefined {
	return instance?.timeline[cycle - instance.start];
}

/** Last cycle that an instance spends in a stage, optionally before another cycle. */
function lastCycleIn(
	instance: ExecutionInstance | undefined,
	stage: StageName,
	before = Infinity
): number | undefined {
	if (!instance) return undefined;
	const { start, timeline } = instance;
	for (let i = Math.min(timeline.length, before - start) - 1; i >= 0; i--) {
		if (timeline[i].stage === stage && !timeline[i].flushed) return start + i;
	}
	return undefined;
}

/** Register values once the writes of a cycle are done. */
export function registersAfter(result: SimulationResult, cycle: number): RegisterFile {
	const values = { ...result.start };
	for (const write of result.registerWrites) {
		if (write.cycle > cycle) break;
		values[write.register] = write.value;
	}
	return values;
}

/** The bytes in memory once a cycle is done, by address. The ones that are not there are 0. */
export function memoryAfter(result: SimulationResult, cycle: number): Map<number, number> {
	const memory = new Map<number, number>();
	result.data.bytes.forEach((byte, i) => memory.set(result.data.address + i, byte));
	for (const write of result.memoryWrites) {
		if (write.cycle > cycle) break;
		write.bytes.forEach((byte, i) => memory.set(write.address + i, byte));
	}
	return memory;
}

/** The four bytes from an address, as a number with sign. */
export function wordAt(memory: Map<number, number>, address: number): number {
	return [3, 2, 1, 0].reduce((word, i) => (word << 8) | (memory.get(address + i) ?? 0), 0);
}

function list(registers: string[]): Part[] {
	return registers.flatMap((name, i): Part[] => (i === 0 ? [reg(name)] : [' and ', reg(name)]));
}

/** The calculation of an instruction with its values, without the result. */
function calculation(instr: Instruction, [first, second]: [number, number]): string {
	const immediate = instr.immediate ?? 0;
	const b = instr.reads[1] || instr.immediate === undefined ? second : immediate;
	const binary = (symbol: string) => `${first} ${symbol} ${negative(b)}`;
	// shifts take their value from the second operand, and the amount from the first or a number
	const shift = (symbol: string) =>
		`${second} ${symbol} ${instr.reads[0] ? first & 31 : immediate}`;

	switch (instr.name) {
		case 'add':
		case 'addu':
		case 'addi':
		case 'addiu':
			return binary('+');
		case 'sub':
		case 'subu':
			return binary('−');
		case 'mul':
		case 'mult':
		case 'multu':
			return binary('×');
		case 'div':
		case 'divu':
			return binary('÷');
		case 'and':
		case 'andi':
			return binary('&');
		case 'or':
		case 'ori':
			return binary('|');
		case 'xor':
		case 'xori':
			return binary('^');
		case 'nor':
			return `not (${binary('|')})`;
		case 'slt':
		case 'slti':
			return binary('<');
		case 'sltu':
		case 'sltiu':
			return `${first >>> 0} < ${b >>> 0}`;
		case 'sll':
		case 'sllv':
			return shift('<<');
		case 'srl':
		case 'srlv':
			return shift('>>>');
		case 'sra':
		case 'srav':
			return shift('>>');
		case 'lui':
			return `${immediate} << 16`;
		default:
			return String(first);
	}
}

function explainDecode(instance: ExecutionInstance): Part[][] {
	const sources = [
		...new Set(instance.instruction.reads.filter((name) => name !== null && name !== '$0'))
	] as string[];
	const received = instance.timeline.find((entry) => entry.stage === 'E')?.forwardingFrom;
	const forwarded = new Set((received ?? []).map((fwd) => fwd.register));
	const read = sources.filter((name) => !forwarded.has(name));
	const lines: Part[][] = [];
	if (read.length > 0) lines.push(['Reads ', ...list(read), '.']);
	if (forwarded.size > 0) {
		lines.push([...list([...forwarded]), ' will be forwarded to execute.']);
	}
	return lines.length > 0 ? lines : [['Needs no registers.']];
}

/** What it says about the guess of a branch, once it is known where it goes. */
function explainGuess(instance: ExecutionInstance): Part[][] {
	const { guess, operands, instruction: instr } = instance;
	if (!guess || !operands) return [['Compares the registers.']];
	const [whenTrue, whenFalse] = COMPARISONS[instr.name] ?? ['=', '≠'];
	const second = instr.reads[1] ? operands[1] : 0;
	const comparison = `${operands[0]} ${guess.taken ? whenTrue : whenFalse} ${second}`;
	return [
		[`${comparison}, so the branch is ${guess.taken ? 'taken' : 'not taken'}.`],
		[
			guess.right
				? 'The guess was right.'
				: 'The guess was wrong: what was fetched after it is discarded.'
		]
	];
}

function explainExecute(instance: ExecutionInstance): Part[][] {
	const { instruction: instr, operands, writes } = instance;
	switch (instr.kind) {
		case 'alu': {
			if (!operands) return [['Calculates the result.']];
			const sum = calculation(instr, operands);
			if (writes.length > 1) {
				return [
					[sum],
					...writes.map(({ register, value }): Part[] => [reg(register), ` = ${value}`])
				];
			}
			if (writes.length === 1) {
				const [{ register, value }] = writes;
				const isCopy = sum === String(value);
				return [[reg(register), ` = ${sum}${isCopy ? '' : ` = ${value}`}`]];
			}
			return instr.writes.length === 0
				? [[`${sum}. The result is lost: `, reg('$0'), ' is always 0.']]
				: [[`Calculates ${sum}.`]];
		}
		case 'load':
		case 'store': {
			if (!operands) return [['Calculates the address.']];
			const offset = instr.immediate ?? 0;
			const address = (operands[0] + offset) >>> 0;
			const base = formatAddress(operands[0] >>> 0);
			return [[`Address = ${base} + ${negative(offset)} = ${formatAddress(address)}`]];
		}
		case 'branch':
			return explainGuess(instance);
		case 'jump_register':
			return [['Goes to the address in ', reg(instr.reads[0] ?? '$31'), '.']];
		case 'jump':
			return [['Already jumped.']];
		case 'system_call':
			return [['Asks the system for something.']];
		default:
			return [['Nothing to calculate.']];
	}
}

function explainMemory(instance: ExecutionInstance): Part[][] {
	const { access, instruction } = instance;
	if (!access) {
		const usesMemory = instruction.kind === 'load' || instruction.kind === 'store';
		return [
			[usesMemory ? 'Accesses memory.' : 'Passes through: only loads and stores use it.']
		];
	}
	const address = formatAddress(access.address);
	return access.kind === 'load'
		? [[`Loads ${access.value} from address ${address}.`]]
		: [[`Stores ${access.value} at address ${address}.`]];
}

type Reason = Pick<Explanation, 'lines' | 'links' | 'registers'>;

function explainStall(
	result: SimulationResult,
	instance: ExecutionInstance,
	cycle: number
): Reason {
	const wait = entryAt(instance, cycle)?.wait;
	if (!wait) return { lines: [['Waits for the stage ahead.']], links: [], registers: [] };

	let by = result.trace[wait.by];
	const because = (lines: Part[][], at = cycle, registers: string[] = []): Reason => ({
		lines,
		links: [{ from: { exec: by.executionId, cycle: at }, kind: 'wait' }],
		registers
	});

	if (wait.kind === 'system_call') {
		const until = lastCycleIn(by, 'W');
		return because([['Waits: ', op(by.instruction), ' has to run first.']], until);
	}

	if (wait.kind === 'occupied') {
		const isBehindDecode = lastCycleIn(by, 'E', cycle + 1) === undefined;
		if (isBehindDecode) {
			return because([['Waits: ', op(by.instruction), ' is still in decode.']]);
		}
		// if that one cannot move either, it is because of what is in memory
		const blocked = entryAt(by, cycle + 1)?.wait;
		if (blocked) by = result.trace[blocked.by];
		const until = lastCycleIn(by, blocked ? 'M' : 'E');
		const where = blocked ? 'memory' : 'execute';
		const end = until ? ` until cycle ${until}` : '';
		return because([['Waits: ', op(by.instruction), ` is in ${where}${end}.`]], until);
	}

	const { register } = wait;
	const executeAt = instance.timeline.findIndex((entry) => entry.stage === 'E');
	const forwarding = instance.timeline[executeAt]?.forwardingFrom?.find(
		(fwd) => fwd.register === register && fwd.fromExecution === wait.by
	);
	if (forwarding) {
		const ready = lastCycleIn(by, forwarding.fromStage, instance.start + executeAt);
		return because(
			[
				[
					'Waits for ',
					reg(register),
					': ',
					op(by.instruction),
					` has it ready after cycle ${ready}.`
				]
			],
			ready,
			[register]
		);
	}

	const written = lastCycleIn(by, 'W');
	const when = written ? ` writes it in cycle ${written}.` : ' has yet to write it.';
	return because([['Waits for ', reg(register), ': ', op(by.instruction), when]], written, [
		register
	]);
}

function explainDiscard(result: SimulationResult, instance: ExecutionInstance, cycle: number) {
	const culprit =
		instance.discardedBy === undefined ? undefined : result.trace[instance.discardedBy];
	if (!culprit) return { lines: [["Shouldn't have been fetched."]], links: [], registers: [] };
	const isBranch = culprit.instruction.kind === 'branch';
	const lines: Part[][] = [
		[
			"Shouldn't have been fetched: ",
			op(culprit.instruction),
			isBranch ? ' was guessed wrong.' : ' jumps somewhere else.'
		]
	];
	const from = { exec: culprit.executionId, cycle: cycle - 1 };
	return { lines, links: [{ from, kind: 'wait' as const }], registers: [] };
}

/** Says what one instruction does in one cycle, and why. */
export function explainCell(
	result: SimulationResult,
	exec: ExecutionId,
	cycle: number
): Explanation | null {
	const instance = result.trace[exec];
	const entry = entryAt(instance, cycle);
	if (!instance || !entry) return null;

	if (entry.stage === 'stall')
		return { stage: 'Stall', ...explainStall(result, instance, cycle) };
	if (entry.flushed) {
		return { stage: 'Flushed', ...explainDiscard(result, instance, cycle) };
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
			if (entry.wait) {
				const blocker = result.trace[entry.wait.by];
				const until = lastCycleIn(blocker, 'M') ?? cycle;
				explanation.lines = [
					['Waits: ', op(blocker.instruction), ` is in memory until cycle ${until}.`]
				];
				explanation.links = [
					{ from: { exec: blocker.executionId, cycle: until }, kind: 'wait' }
				];
				break;
			}

			explanation.lines = explainExecute(instance);
			for (const fwd of entry.forwardingFrom ?? []) {
				const producer = result.trace[fwd.fromExecution];
				const at = lastCycleIn(producer, fwd.fromStage, cycle);
				if (!at) continue;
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
			explanation.lines = explainMemory(instance);
			break;
		case 'W': {
			const { writes, instruction } = instance;
			const writesNothing = instruction.kind === 'alu' && instruction.writes.length === 0;
			explanation.lines =
				writes.length > 0
					? writes.map(({ register, value }) => [
							`Writes ${value} to `,
							reg(register),
							'.'
						])
					: [[writesNothing ? 'Nothing to write: $0 is always 0.' : 'Nothing to write.']];
			break;
		}
	}
	return explanation;
}

export interface StallSummary {
	cycles: number;
	reason: Part[];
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

	for (const { instruction: victim, timeline, start } of result.trace) {
		timeline.forEach(({ stage, wait }, i) => {
			if (stage !== 'stall' || !wait) return;
			let by = result.trace[wait.by];
			let where = 'execute';
			if (wait.kind === 'occupied') {
				// what is stuck in fetch waits for the same as what is in decode
				if (lastCycleIn(by, 'E', start + i + 1) === undefined) return;
				const blocked = entryAt(by, start + i + 1)?.wait;
				if (blocked) {
					by = result.trace[blocked.by];
					where = 'memory';
				}
			}
			const cause = by.instruction;
			const register = wait.kind === 'data' ? wait.register : undefined;
			const what = register ?? where;

			if (victim.index === instructionIndex) {
				add(suffered, `${what}|${cause.index}`, () =>
					register
						? [
								'waiting for ',
								reg(register),
								' from ',
								op(cause),
								` on line ${cause.line}`
							]
						: ['waiting for ', op(cause), ` on line ${cause.line} to leave ${where}`]
				);
			}
			if (cause.index === instructionIndex) {
				add(caused, `${what}|${victim.index}`, () =>
					register
						? [op(victim), ` on line ${victim.line} waits for `, reg(register)]
						: [op(victim), ` on line ${victim.line} waits for ${where}`]
				);
			}
		});
	}
	return { suffered: [...suffered.values()], caused: [...caused.values()] };
}
