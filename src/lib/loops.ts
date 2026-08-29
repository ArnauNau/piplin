import type { ExecutionId, Instruction } from './types';

/** One time through a loop. All the instructions executed in it share the same object. */
export interface Pass {
	number: number; // from 1, starting again each time the loop is entered
	total: number | null; // null if the program was stopped while in the loop
}

interface Loop {
	start: number; // instruction indices, both included
	end: number;
	passes: Pass[]; // since it was last entered
}

/** A loop is what lies between a label and the last branch that goes back to it. */
function findLoops(instructions: Instruction[]): Loop[] {
	const labels = new Map<string, number>();
	instructions.forEach((instr, index) => {
		for (const label of instr.label?.split(': ') ?? []) labels.set(label, index);
	});

	const ends = new Map<number, number>();
	instructions.forEach((instr, index) => {
		const target = instr.targetLabel === undefined ? undefined : labels.get(instr.targetLabel);
		if (target !== undefined && target <= index) ends.set(target, index);
	});
	return [...ends].map(([start, end]) => ({ start, end, passes: [] }));
}

const contains = (loop: Loop, index: number) => index >= loop.start && index <= loop.end;

/**
 * Finds out in which pass of its loop each instruction was executed. In nested loops it is the
 * pass of the inner one. Instructions outside loops, and loops that run once, have none.
 * `executed` goes in program order, without the instructions that were discarded.
 */
export function numberPasses(
	instructions: Instruction[],
	executed: { exec: ExecutionId; index: number }[],
	truncated: boolean
): Map<ExecutionId, Pass> {
	const loops = findLoops(instructions);
	const passes = new Map<ExecutionId, Pass>();
	if (loops.length === 0) return passes;

	const innermost = instructions.map((_, index) =>
		loops
			.filter((loop) => contains(loop, index))
			.reduce<Loop | null>(
				(best, loop) =>
					best && best.end - best.start <= loop.end - loop.start ? best : loop,
				null
			)
	);

	const finish = (loop: Loop) => {
		for (const pass of loop.passes) pass.total = loop.passes.length;
	};

	let previous: number | null = null;
	for (const { exec, index } of executed) {
		for (const loop of loops) {
			if (loop.start !== index) continue;
			if (previous === null || !contains(loop, previous)) {
				finish(loop);
				loop.passes = [];
			}
			loop.passes.push({ number: loop.passes.length + 1, total: null });
		}
		const pass = innermost[index]?.passes.at(-1);
		if (pass) passes.set(exec, pass);
		previous = index;
	}

	for (const loop of loops) {
		const isRunning = truncated && previous !== null && contains(loop, previous);
		if (!isRunning) finish(loop);
	}
	for (const [exec, pass] of passes) {
		if (pass.total === 1) passes.delete(exec);
	}
	return passes;
}
