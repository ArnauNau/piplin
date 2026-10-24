import type { CycleEntry, ExecutionId, Instruction, SimulationResult } from './types';
import { numberPasses, type Pass } from './loops';

// Size in pixels of one cell, gap included
export const CELL_WIDTH = 30;
export const CELL_HEIGHT = 26;
export const LABEL_HEIGHT = 24;
const ROW_GAP = 8; // around rows of several lines, to tell them from the rows next to them

export type CellKind = 'F' | 'D' | 'E' | 'M' | 'W' | 'stall' | 'flush';

export interface Cell {
	exec: ExecutionId;
	row: number;
	cycle: number; // 1-based
	lane: number; // position in the row, when several iterations overlap
	kind: CellKind;
	text: string;
	forwarded: boolean; // receives a forwarded value in this cycle
	warned: boolean; // reads memory where nothing was ever stored
	failed: boolean; // the instruction fails here, and stops the program
	afterRun: boolean; // begins its run right after another one on the same line
	beforeRun: boolean; // ends its run right before another one on the same line
	pass?: Pass;
}

/** One execution of an instruction, from fetch to writeback. */
export interface Run {
	exec: ExecutionId;
	row: number;
	lane: number;
	start: number; // cycles, both included
	end: number;
	pass?: Pass; // if it is in a loop
	afterRun?: boolean; // touches the run before or after it on the same line
	beforeRun?: boolean;
}

export interface Row {
	instr: Instruction;
	index: number;
	top: number; // pixels, where the cells start (below the label)
	lanes: number;
	cells: Map<number, Cell[]>; // by cycle
	firstCycle: number; // first cycle with a cell, 0 if it never runs
}

export interface GridModel {
	rows: Row[];
	cycles: number;
	height: number;
	runs: Run[]; // in the order they start
	passStarts: Run[]; // the first run of each pass through a loop
}

function cellText(entry: CycleEntry): string {
	if (entry.stage === 'stall') return '**';
	if (entry.flushed) return '~~';
	return entry.totalCycles && entry.totalCycles > 1
		? `${entry.stage}${entry.cycleInStage}`
		: entry.stage;
}

function cellKind(entry: CycleEntry): CellKind {
	if (entry.stage === 'stall') return 'stall';
	return entry.flushed ? 'flush' : entry.stage;
}

/** Lines a row needs so that its runs don't overlap. The runs come in the order they start. */
function countLanes(runs: Run[]): number {
	const ends: number[] = [];
	for (const run of runs) {
		const free = ends.findIndex((end) => end < run.start);
		ends[free === -1 ? ends.length : free] = run.end;
	}
	return Math.max(1, ends.length);
}

/** Passes take turns between the lines of a row, so that the pattern is always the same. */
function assignLanes(runs: Run[], lanes: number): void {
	const ends = new Array<number>(lanes).fill(0);
	const latest: Run[] = [];
	for (const run of runs) {
		const turn = run.pass ? (run.pass.number - 1) % lanes : -1;
		run.lane = ends[turn] < run.start ? turn : ends.findIndex((end) => end < run.start);
		ends[run.lane] = run.end;

		const before = latest[run.lane];
		if (before?.end === run.start - 1) before.beforeRun = run.afterRun = true;
		latest[run.lane] = run;
	}
}

/** Lays out the result once, so that drawing only has to look up the cells in view. */
export function buildGrid(result: SimulationResult): GridModel {
	const { instructions } = result;
	const rows: Row[] = instructions.map((instr, index) => ({
		instr,
		index,
		top: 0,
		lanes: 1,
		cells: new Map(),
		firstCycle: 0
	}));

	const runs: Run[] = [];
	const runsByRow: Run[][] = instructions.map(() => []);
	const executed: { exec: ExecutionId; index: number }[] = [];
	let cycles = result.totalCycles;

	for (const { executionId: exec, instruction, start, timeline } of result.trace) {
		const row = instruction.index;
		const end = start + timeline.length - 1;
		cycles = Math.max(cycles, end);
		if (!timeline[timeline.length - 1].flushed) executed.push({ exec, index: row });

		const run: Run = { exec, row, lane: 0, start, end };
		runs.push(run);
		runsByRow[row].push(run);
	}

	const passes = numberPasses(instructions, executed, result.status.kind === 'running');
	for (const run of runs) run.pass = passes.get(run.exec);

	let y = 0;
	let lanesAbove = 1;
	for (const row of rows) {
		const own = runsByRow[row.index];
		row.lanes = countLanes(own);
		if (row.index > 0 && Math.max(lanesAbove, row.lanes) > 1) y += ROW_GAP;
		lanesAbove = row.lanes;
		row.firstCycle = own[0]?.start ?? 0;
		assignLanes(own, row.lanes);
		if (row.instr.label) y += LABEL_HEIGHT;
		row.top = y;
		y += row.lanes * CELL_HEIGHT;
	}

	for (const run of runs) {
		const { cells } = rows[run.row];
		const { timeline, access, failure } = result.trace[run.exec];
		const lastMemory = access?.unwritten ? timeline.findLastIndex((e) => e.stage === 'M') : -1;
		let forwardShown = false;
		for (let cycle = run.start; cycle <= run.end; cycle++) {
			const entry = timeline[cycle - run.start];
			const forwarded: boolean = !forwardShown && (entry.forwardingFrom?.length ?? 0) > 0;
			forwardShown ||= forwarded;
			const failed = failure?.cycle === cycle;
			const cell: Cell = {
				exec: run.exec,
				row: run.row,
				cycle,
				lane: run.lane,
				kind: cellKind(entry),
				text: failed ? `${entry.stage}!` : cellText(entry),
				forwarded,
				warned: cycle - run.start === lastMemory,
				failed,
				afterRun: cycle === run.start && run.afterRun === true,
				beforeRun: cycle === run.end && run.beforeRun === true,
				pass: run.pass
			};
			const sameCycle = cells.get(cycle);
			if (sameCycle) sameCycle.push(cell);
			else cells.set(cycle, [cell]);
		}
	}

	// A pass begins with the instruction that has the label
	const begun = new Set<Pass>();
	const passStarts = runs.filter((run) => {
		if (!run.pass || begun.has(run.pass)) return false;
		begun.add(run.pass);
		return true;
	});

	return { rows, cycles, height: y, runs, passStarts };
}

export function cellAt(
	model: GridModel,
	row: number,
	cycle: number,
	exec?: ExecutionId | null
): Cell | undefined {
	const cells = model.rows[row]?.cells.get(cycle);
	return cells?.find((c) => c.exec === exec) ?? cells?.[0];
}

export function cellTop(model: GridModel, cell: Cell): number {
	return model.rows[cell.row].top + cell.lane * CELL_HEIGHT;
}

/** The row at a height in pixels, or undefined on a label or outside the grid. */
export function rowAt(model: GridModel, y: number): Row | undefined {
	return model.rows.find((row) => y >= row.top && y < row.top + row.lanes * CELL_HEIGHT);
}

/** Cells inside a window of the grid. Cycles are 1-based and inclusive, heights in pixels. */
export function cellsInView(
	model: GridModel,
	firstCycle: number,
	lastCycle: number,
	top: number,
	bottom: number
): Cell[] {
	const visible: Cell[] = [];
	for (const row of model.rows) {
		if (row.top > bottom) break;
		if (row.top + row.lanes * CELL_HEIGHT < top) continue;
		for (let cycle = firstCycle; cycle <= lastCycle; cycle++) {
			const cells = row.cells.get(cycle);
			if (cells) visible.push(...cells);
		}
	}
	return visible;
}
