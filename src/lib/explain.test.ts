import { describe, it, expect } from 'bun:test';
import { run as runEngine } from './engine/testing';
import type { Config } from './types';
import { buildGrid, cellAt, cellsInView } from './grid';
import {
	explainCell,
	formatValue,
	memoryAfter,
	registersAfter,
	summarizeStalls,
	type Part
} from './explain';
import { EXAMPLES } from './examples';

function run(code: string, updates: Partial<Config> = {}) {
	const result = runEngine(code, updates);
	return { result, grid: buildGrid(result) };
}

const text = (parts: Part[]) =>
	parts.map((p) => (typeof p === 'string' ? p : 'reg' in p ? p.reg : p.code)).join('');

function explain({ result }: ReturnType<typeof run>, exec: number, cycle: number) {
	const found = explainCell(result, exec, cycle);
	return found && { ...found, text: found.lines.map(text).join(' ') };
}

// Programs with a bit of everything, always the same ones
function randomProgram(seed: number): string {
	let state = seed;
	const next = (n: number) => {
		state = (state * 1103515245 + 12345) % 2147483648;
		return Math.floor((state / 2147483648) * n);
	};
	const r = () => `$${next(5)}`;
	const lines = Array.from({ length: 4 + next(8) }, () => {
		const pick = next(8);
		if (pick < 3) return `ADD ${r()}, ${r()}, ${r()}`;
		if (pick === 3) return `MUL ${r()}, ${r()}, ${r()}`;
		if (pick === 4) return `ADDI ${r()}, ${r()}, ${next(9) - 4}`;
		if (pick === 5) return `LW ${r()}, ${next(4) * 4}(${r()})`;
		if (pick === 6) return `SW ${r()}, ${next(4) * 4}(${r()})`;
		return `BEQ ${r()}, ${r()}, end`;
	});
	return `ADDI $9, $0, 3\nloop:\n${lines.join('\n')}\nend: ADDI $9, $9, -1\nBNE $9, $0, loop`;
}

const CONFIGS: Partial<Config>[] = [
	{},
	{ forwarding: { exToEx: false, memToEx: false } },
	{ forwarding: { exToEx: false, memToEx: true }, regFileTransparency: true },
	{ predictorInitial: 'taken', branchStage: 'decode' },
	{ branchStage: 'memory', fetchWaits: 'before' },
	{ branchPredictor: '2bit', latencies: { alu: 2, mul: 4, div: 5, mem: 3 } }
];

describe('Explanations', () => {
	it('say which instruction a load-use stall waits for, and until when', () => {
		const sim = run('LW $1, 0($2)\nADD $3, $1, $4');
		const stall = explain(sim, 1, 3);
		expect(stall?.stage).toBe('Stall');
		expect(stall?.text).toBe('Waits for $1: LW has it ready after cycle 5.');
		expect(stall?.links).toEqual([{ from: { exec: 0, cycle: 5 }, kind: 'wait' }]);
	});

	it('point to writeback when there is no forwarding', () => {
		const sim = run('ADDI $1, $0, 2\nADD $3, $1, $1', {
			forwarding: { exToEx: false, memToEx: false }
		});
		expect(explain(sim, 1, 3)?.text).toBe('Waits for $1: ADDI writes it in cycle 5.');
	});

	it('say who is in the way of what cannot be decoded', () => {
		const sim = run('LW $1, 0($2)\nADD $3, $1, $4\nNOP');
		for (const cycle of [4, 5]) {
			const behind = explain(sim, 2, cycle);
			expect(behind?.text).toBe('Waits: ADD is still in decode.');
			expect(behind?.links[0].from).toEqual({ exec: 1, cycle });
		}
	});

	it('show the calculation with forwarded values', () => {
		const sim = run('ADDI $1, $0, 10\nADDI $2, $1, -3');
		const execute = explain(sim, 1, 4);
		expect(execute?.text).toBe('$2 = 10 + (-3) = 7 $1 = 10, forwarded from ADDI in execute.');
		expect(execute?.links).toEqual([{ from: { exec: 0, cycle: 3 }, kind: 'forward' }]);
	});

	it('say what holds an instruction in execute', () => {
		const sim = run('SW $1, 0($2)\nADD $3, $1, $4');
		expect(explain(sim, 1, 4)?.text).toBe('$3 = 0 + 0 = 0');
		expect(explain(sim, 1, 5)?.text).toBe('Waits: SW is in memory until cycle 5.');
	});

	it('mention forwarding only when the value comes in', () => {
		const sim = run('ADDI $1, $0, 2\nMUL $2, $1, $1');
		expect(explain(sim, 1, 4)?.links).toHaveLength(2);
		expect(explain(sim, 1, 5)?.links).toHaveLength(0);
	});

	it('say where a branch was decided', () => {
		const code = 'ADDI $1, $0, 5\nBNE $1, $0, end\nNOP\nend: NOP';
		const early = run(code, { branchStage: 'decode' });
		const at = early.result.trace[1].start + 2;
		expect(explain(early, 1, at)?.text).toContain('5 ≠ 0, so the branch is taken.');
		expect(explain(early, 1, at)?.text).toContain('$1 = 5, forwarded from ADDI');
		expect(explain(early, 1, at + 1)?.text).toBe('Already resolved in decode.');
		const late = run(code, { branchStage: 'memory' });
		expect(explain(late, 1, 4)?.text).toContain('Compares the registers.');
		expect(explain(late, 1, 5)?.text).toContain('so the branch is taken.');
	});

	it('say what the system does', () => {
		const said = (code: string, input = '') => {
			const { result } = run(code, { input });
			const call = result.trace.find((t) => t.instruction.kind === 'system_call')!;
			const last = call.start + call.timeline.length - 1;
			return explainCell(result, call.executionId, last)?.lines.map(text).join(' ');
		};
		expect(said('li $a0, 7\nli $v0, 1\nsyscall')).toBe('Prints "7".');
		expect(said('li $v0, 5\nsyscall', '-3')).toBe('Reads -3, and leaves it in $2.');
		expect(said('li $v0, 5\nsyscall', '5')).toBe('Reads 5, and leaves it in $2.');
		expect(said('li $v0, 10\nsyscall')).toBe('Ends the program.');
		expect(said('li $a0, 2\nli $v0, 17\nsyscall')).toBe('Ends the program with code 2.');
	});

	it('warn about memory where nothing was stored', () => {
		const sim = run('SW $0, 0($0)\nLW $1, 0($0)\nLW $2, 8($0)');
		const warned = sim.grid.rows.map((row) =>
			[...row.cells.values()].flat().some((cell) => cell.warned)
		);
		expect(warned).toEqual([false, false, true]);
		const { trace } = sim.result;
		expect(explain(sim, 2, trace[2].start + trace[2].timeline.length - 2)?.text).toBe(
			"Loads 0 from address 8. Never written, so it's 0."
		);
	});

	it('blame the branch for flushed instructions', () => {
		const sim = run('BEQ $0, $0, end\nNOP\nNOP\nend: NOP');
		const { cycle } = [...sim.grid.rows[1].cells.values()]
			.flat()
			.find((c) => c.kind === 'flush')!;
		const flush = explain(sim, 1, cycle);
		expect(flush?.text).toContain('BEQ was mispredicted');
		expect(flush?.links[0].from.exec).toBe(0);
	});

	it('say why an instruction fails, and what goes with it', () => {
		const sim = run('LUI $2, 0x7fff\nADD $3, $2, $2\nBEQ $3, $0, end\nNOP\nend: NOP');
		const cells = sim.grid.rows.map((row) =>
			[...row.cells.values()].flat().map((cell) => cell.text)
		);
		expect(cells[1]).toEqual(['F', 'D', 'E!', 'M', 'W']);
		expect(cells.slice(2)).toEqual([['F', 'D', '~~'], ['F', '~~'], []]);

		expect(explain(sim, 1, 4)?.text).toStartWith(
			'Arithmetic overflow: 2147418112 + 2147418112. Instructions behind it are flushed. ' +
				'$2 = 2147418112, forwarded from LUI in execute.'
		);
		expect(explain(sim, 1, 6)?.text).toBe('Stops the program.');
		const flushed = explain(sim, 2, 5);
		expect(flushed?.stage).toBe('Flushed');
		expect(flushed?.text).toBe('ADD failed: arithmetic overflow.');
		expect(flushed?.links).toEqual([{ from: { exec: 1, cycle: 4 }, kind: 'wait' }]);

		const last = run('LW $1, 2($0)', { latencies: { alu: 1, mul: 1, div: 1, mem: 2 } });
		expect(explain(last, 0, 4)?.text).toBe('Accesses memory.');
		expect(explain(last, 0, 5)?.text).toBe('Misaligned address 0x00000002.');
	});

	it('count stalls once per cycle, for both sides', () => {
		const { result } = run('LW $1, 0($2)\nADD $3, $1, $4');
		const victim = summarizeStalls(result, 1);
		expect(victim.suffered.map((s) => `${s.cycles} ${text(s.reason)}`)).toEqual([
			'2 waiting for $1 from LW on line 1'
		]);
		expect(summarizeStalls(result, 0).caused.map((s) => s.cycles)).toEqual([2]);
	});

	it('exist for every cell, and point to cells that exist', () => {
		for (let seed = 1; seed <= 150; seed++) {
			const code = randomProgram(seed);
			for (const updates of CONFIGS) {
				const sim = run(code, updates);
				for (const row of sim.grid.rows) {
					for (const cell of [...row.cells.values()].flat()) {
						const found = explain(sim, cell.exec, cell.cycle);
						expect(found?.text).toBeTruthy();
						expect(found?.text).not.toMatch(/undefined|NaN/);
						const sum = found!.text.match(/= (-?\d+) ([+×]) \(?(-?\d+)\)? = (-?\d+)/);
						if (sum) {
							const [left, right, total] = [sum[1], sum[3], sum[4]].map(Number);
							expect(sum[2] === '+' ? left + right : left * right + 0).toBe(total);
						}
						for (const { from } of found!.links) {
							const source = sim.result.trace[from.exec];
							expect(
								cellAt(sim.grid, source.instruction.index, from.cycle, from.exec)
									?.exec
							).toBe(from.exec);
						}
					}
				}
			}
		}
	});
});

describe('Grid', () => {
	it('holds exactly the cells of the trace, without overlaps', () => {
		for (let seed = 1; seed <= 150; seed++) {
			for (const updates of CONFIGS) {
				const { result, grid } = run(randomProgram(seed), updates);
				const expected = result.trace.reduce((n, t) => n + t.timeline.length, 0);
				const cells = cellsInView(grid, 1, grid.cycles, 0, grid.height);
				expect(cells).toHaveLength(expected);
				const places = new Set(cells.map((c) => `${c.row}/${c.lane}/${c.cycle}`));
				expect(places.size).toBe(cells.length);
			}
		}
	});

	it('only returns the window asked for', () => {
		const { grid } = run(EXAMPLES[0].code);
		const cells = cellsInView(grid, 3, 5, 0, 10);
		expect(cells.every((c) => c.row === 0 && c.cycle >= 3 && c.cycle <= 5)).toBe(true);
		expect(cells).toHaveLength(3);
	});
});

describe('Recorded values', () => {
	it('include what .data puts in memory, before and after a store', () => {
		const { result } = run('la $t0, x\nsb $t0, 1($t0)\n.data\nx: .word 258');
		const { address } = result.data;
		expect([0, 1].map((i) => memoryAfter(result, 1).get(address + i))).toEqual([2, 1]);
		expect(memoryAfter(result, Infinity).get(address + 1)).toBe(0);
	});

	it('show addresses as such, and other numbers as they are', () => {
		const { result } = run(
			'la $t0, x\nli $t1, 268435456\nsubu $t2, $zero, $t1\n.data\nx: .word 1'
		);
		expect(formatValue(result, result.data.address)).toBe('0x10010000');
		expect(formatValue(result, result.start.$29)).toMatch(/^0x7fff/);
		expect(formatValue(result, 479001600)).toBe('479001600');
		expect(formatValue(result, -5)).toBe('-5');
	});

	it('mark a program that never ends', () => {
		expect(run('loop: BEQ $0, $0, loop').result.status.kind).toBe('running');
	});

	it('give the examples the results their comments promise', () => {
		const final = (id: string) =>
			registersAfter(run(EXAMPLES.find((e) => e.id === id)!.code).result, Infinity);
		expect(final('array-sum')['$2']).toBe(18);
		expect(final('fibonacci')['$2']).toBe(13);
		expect(final('loop')['$2']).toBe(10);
		expect(final('load-use')['$3']).toBe(128);
		expect(final('multiply')['$6']).toBe(42);
	});
});
