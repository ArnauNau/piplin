import { describe, it, expect } from 'bun:test';
import { parseProgram } from './parser';
import { simulatePipeline } from './simulator/pipeline';
import { defaultConfig, type Config } from './types';
import { buildGrid } from './grid';

function layOut(code: string, updates: Partial<Config> = {}) {
	const { instructions, labels, errors } = parseProgram(code);
	expect(errors).toEqual([]);
	const result = simulatePipeline(instructions, labels, { ...defaultConfig(), ...updates });
	return buildGrid(instructions, result);
}

/** Passes of a row as text, with - for the discarded or unnumbered ones. */
const passesOf = (grid: ReturnType<typeof layOut>, row: number) =>
	grid.runs
		.filter((run) => run.row === row)
		.map((run) => (run.pass ? `${run.pass.number}/${run.pass.total}` : '-'));

const COUNTDOWN = 'ADDI $1, $0, 3\nloop: ADDI $1, $1, -1\nADD $2, $2, $1\nBNE $1, $0, loop\nNOP';

describe('Passes through a loop', () => {
	it('are numbered for the instructions in it only', () => {
		const grid = layOut(COUNTDOWN);
		expect(passesOf(grid, 0)).toEqual(['-']);
		for (const row of [1, 2, 3]) expect(passesOf(grid, row)).toEqual(['1/3', '2/3', '3/3']);
		expect(new Set(passesOf(grid, 4))).toEqual(new Set(['-']));
		expect(grid.passStarts.map((run) => [run.row, run.pass?.number])).toEqual([
			[1, 1],
			[1, 2],
			[1, 3]
		]);
	});

	it('leave out what was fetched by mistake', () => {
		const grid = layOut(COUNTDOWN, { branchPredictor: '1bit', predictorInitial: 'taken' });
		expect(passesOf(grid, 1)).toEqual(['1/3', '2/3', '3/3', '-']);
	});

	it('start again each time an inner loop is entered', () => {
		const grid = layOut(`ADDI $1, $0, 2
outer: ADDI $2, $0, 3
inner: ADDI $2, $2, -1
BNE $2, $0, inner
ADDI $1, $1, -1
BNE $1, $0, outer`);
		const real = (row: number) => passesOf(grid, row).filter((pass) => pass !== '-');
		expect(real(2)).toEqual(['1/3', '2/3', '3/3', '1/3', '2/3', '3/3']);
		expect(real(1)).toEqual(['1/2', '2/2']);
		expect(real(4)).toEqual(['1/2', '2/2']);
	});

	it('are right for an instruction that some passes skip', () => {
		const grid = layOut(`ADDI $1, $0, 3
ADDI $3, $0, 2
loop: BEQ $1, $3, next
ADD $4, $4, $1
next: ADDI $1, $1, -1
BNE $1, $0, loop`);
		expect(passesOf(grid, 3).filter((pass) => pass !== '-')).toEqual(['1/3', '3/3']);
	});

	it('are not shown when there is only one', () => {
		expect(layOut('loop: NOP\nBNE $0, $0, loop').passStarts).toEqual([]);
	});

	it('have no total if the program was stopped', () => {
		const grid = layOut('loop: NOP\nBEQ $0, $0, loop');
		expect(passesOf(grid, 0)[1]).toBe('2/null');
	});

	it('mark only the ends that touch another run', () => {
		const straight = layOut('ADDI $1, $0, 3\nADDI $2, $0, 3');
		expect(straight.runs.some((run) => run.afterRun || run.beforeRun)).toBe(false);

		const grid = layOut(COUNTDOWN);
		const [one, two, three] = grid.runs.filter((run) => run.row === 1);
		expect(two.start).toBeGreaterThan(one.end + 1);
		expect([one.beforeRun, two.afterRun]).toEqual([undefined, undefined]);
		expect(three.start).toBe(two.end + 1);
		expect([two.beforeRun, three.afterRun]).toEqual([true, true]);
		expect(three.beforeRun).toBeUndefined();
	});

	it('take turns between lines when they overlap', () => {
		const grid = layOut(COUNTDOWN.replace('3', '9'), {
			branchPredictor: '1bit',
			predictorInitial: 'taken'
		});
		expect(grid.rows[1].lanes).toBe(2);
		for (const run of grid.runs.filter((r) => r.row === 1 && r.pass)) {
			expect(run.lane).toBe((run.pass!.number - 1) % 2);
		}
	});
});
