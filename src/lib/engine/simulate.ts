// Runs a program on the engine, and turns what it tells into the result that Piplin works with.
import type {
	Config,
	CycleEntry,
	ExecutionInstance,
	Instruction,
	Remark,
	SimulationResult,
	StageName,
	Wait
} from '../types';
import { normalizeRegister, registerNames, toRegisterFile } from '../registers';
import { commentStart, labelsAt, splitLine } from '../source';
import { explainMistake } from './mistakes';
import type { Cycle, Request, Run, Simulator, Wait as EngineWait, Work } from './mips';

export const MAX_CYCLES = 1000;

const PREDICTORS = { none: 'never_taken', '1bit': 'one_bit', '2bit': 'two_bit' } as const;

type StageKey = keyof Cycle['stages'];
const STAGES: [StageKey, StageName][] = [
	['fetch', 'F'],
	['decode', 'D'],
	['execute', 'E'],
	['memory', 'M'],
	['writeBack', 'W']
];

const canonical = (register: string) => normalizeRegister(register) ?? register;

/**
 * Registers can also be written as r8 or x8, which the engine doesn't know. They become $8, which
 * takes the same space, so the columns of its messages are still right.
 */
export function withKnownRegisters(source: string): string {
	return source
		.split('\n')
		.map((line) => {
			const { opcode } = splitLine(line);
			if (!opcode) return line;
			const end = commentStart(line);
			const operands = line
				.slice(opcode.to, end)
				.replace(/(^|[\s,(])[rx](?=(?:[12]?\d|3[01])(?:[\s,)]|$))/gi, '$1$');
			return line.slice(0, opcode.to) + operands + line.slice(end);
		})
		.join('\n');
}

function toRequest(source: string, config: Config): Request {
	return {
		source: withKnownRegisters(source),
		registers: config.initialRegisters,
		openMemory: true,
		maxCycles: MAX_CYCLES,
		config: {
			latencies: {
				alu: config.latencies.alu,
				multiply: config.latencies.mul,
				memory: config.latencies.mem
			},
			forwarding: config.forwarding,
			splitRegisterFile: config.regFileTransparency,
			predictor: PREDICTORS[config.branchPredictor],
			firstGuessTaken: config.predictorInitial === 'taken'
		}
	};
}

function toInstructions(run: Run, source: string): Instruction[] {
	const lines = source.split('\n').map(splitLine);
	const { instructions, entry } = run.program;
	const first = instructions[0]?.address ?? entry;
	const perLine = new Map<number, number>();
	for (const { line } of instructions) perLine.set(line, (perLine.get(line) ?? 0) + 1);
	const isUpperCase = lines.some(({ opcode }) => opcode && /^[A-Z]/.test(opcode.text));
	const labels = labelsAt(run.program.labels);
	const names = registerNames(source);
	const withNames = (text: string) =>
		text.replace(/\$\w+/g, (name) => names.get(canonical(name)) ?? canonical(name));

	return instructions.map((instr, index) => {
		const written = lines[instr.line - 1];
		const isWhole = perLine.get(instr.line) === 1 && written?.opcode;
		const name = isUpperCase ? instr.name.toUpperCase() : instr.name;
		return {
			index,
			line: instr.line,
			raw: isWhole ? written.text : name + withNames(instr.text.slice(instr.name.length)),
			opcode: isWhole && written.opcode ? written.opcode.text : name,
			name: instr.name,
			kind: instr.kind,
			unit: instr.unit,
			reads: [
				instr.reads[0] && canonical(instr.reads[0]),
				instr.reads[1] && canonical(instr.reads[1])
			],
			writes: instr.writes.map(canonical),
			immediate: instr.immediate,
			target: instr.target === undefined ? undefined : (instr.target - first) / 4,
			label: labels.get(instr.address),
			partOf: isWhole ? undefined : written?.opcode?.text,
			isFirst: instructions[index - 1]?.line !== instr.line
		};
	});
}

function toWait(wait: EngineWait): Wait {
	return wait.kind === 'data' ? { ...wait, register: canonical(wait.register) } : wait;
}

export function toResult(run: Run, source: string): SimulationResult {
	const instructions = toInstructions(run, source);
	const first = run.program.instructions[0]?.address ?? 0;
	const trace: ExecutionInstance[] = [];
	const result: SimulationResult = {
		instructions,
		trace,
		totalCycles: run.statistics.cycles,
		completed: run.statistics.instructions,
		stalledCycles: 0,
		guesses: { total: run.statistics.branches, wrong: run.statistics.mispredicted },
		start: toRegisterFile(run.start.registers),
		registerWrites: [],
		data: {
			address: run.start.data.address,
			bytes: Uint8Array.from(atob(run.start.data.base64), (byte) => byte.charCodeAt(0))
		},
		memoryWrites: [],
		accesses: [],
		status: run.status
	};

	const instanceOf = (work: Work, cycle: number): ExecutionInstance =>
		// ids are given in the order of fetch, so a new one is always the next
		(trace[work.id] ??= {
			executionId: work.id,
			instruction: instructions[(work.pc - first) / 4],
			start: cycle,
			timeline: [],
			writes: []
		});

	run.cycles.forEach((state, i) => {
		const cycle = i + 1;
		// Waits say why an instruction could not leave after the cycle before. All of them are drawn
		// between F and D. In decode it is before the work, so the reason comes from the next cycle.
		const next = run.cycles[i + 1]?.waits ?? (cycle === run.cycles.length && run.nextWaits);

		for (const [key, stage] of STAGES) {
			const work = state.stages[key];
			if (!work) continue;
			const instance = instanceOf(work, cycle);
			const isWaiting =
				(key === 'fetch' && state.waits?.fetch) ||
				(key === 'decode' && next && next.decode);
			const entry: CycleEntry = { stage: isWaiting ? 'stall' : stage };
			if (isWaiting) {
				entry.wait = toWait(isWaiting);
				if (key === 'decode') result.stalledCycles++;
			} else if (work.steps) {
				entry.cycleInStage = work.step;
				entry.totalCycles = work.steps;
			}
			if (key === 'execute' && state.waits?.execute) {
				entry.wait = toWait(state.waits.execute);
			}
			instance.timeline.push(entry);
		}

		for (const forward of state.forwards ?? []) {
			if (forward.toStage !== 'execute') continue;
			const entry = trace[forward.to].timeline.at(-1);
			(entry!.forwardingFrom ??= []).push({
				fromExecution: forward.from,
				// the engine says where the producer is now, which is one stage further
				fromStage: forward.fromStage === 'memory' ? 'E' : 'M',
				register: canonical(forward.register),
				value: forward.value | 0
			});
		}

		if (state.executed) {
			const [a, b] = state.executed.operands;
			trace[state.executed.by].operands = [a | 0, b | 0];
		}
		if (state.access) {
			const { by, kind, address, size, value } = state.access;
			trace[by].access = { kind, address, size, value: value | 0 };
			result.accesses.push({ cycle, address, size });
		}
		if (state.branch) {
			const { by, isTaken, guessedRight } = state.branch;
			trace[by].guess = { taken: isTaken, right: guessedRight };
		}
		for (const { register, value } of state.writes ?? []) {
			const write = { register: canonical(register), value: value | 0 };
			result.registerWrites.push({ cycle, ...write });
			const writer = state.stages.writeBack;
			if (writer) trace[writer.id].writes.push(write);
		}
		if (state.stored) result.memoryWrites.push({ cycle, ...state.stored });

		// What is discarded is gone in the next cycle. It is drawn there once more, crossed out.
		if (state.discard) {
			const until = STAGES.findIndex(([key]) => key === state.discard?.stage);
			for (const [key, stage] of STAGES.slice(0, until)) {
				const work = state.stages[key];
				if (!work) continue;
				const instance = trace[work.id];
				instance.timeline.push({ stage, flushed: true });
				instance.discardedBy = state.discard.by;
			}
		}
	});
	return result;
}

export type Outcome = { errors: Remark[] } | { run: Run };

export function simulate(simulator: Simulator, source: string, config: Config): Outcome {
	const result = simulator.run(toRequest(source, config));
	if ('mistakes' in result) {
		const lines = source.split('\n');
		return { errors: result.mistakes.map((m) => explainMistake(m, lines[m.line - 1] ?? '')) };
	}
	return { run: result };
}
