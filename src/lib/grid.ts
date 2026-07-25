import type {
	CycleEntry,
	ExecutionId,
	ExecutionInstance,
	Instruction,
	SimulationResult
} from './types';

// Size in pixels of one cell, gap included
export const CELL_WIDTH = 30;
export const CELL_HEIGHT = 26;
export const LABEL_HEIGHT = 24;

export type CellKind = 'F' | 'D' | 'E' | 'M' | 'W' | 'stall' | 'flush';

export interface Cell {
	exec: ExecutionId;
	row: number;
	cycle: number; // 1-based
	lane: number; // position in the row, when several iterations overlap
	kind: CellKind;
	text: string;
	forwarded: boolean; // receives a forwarded value in this cycle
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
	completed: number; // instructions that got to the end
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
	if (entry.flushed || entry.stage === 'bubble') return 'flush';
	return entry.stage;
}

/** Where an instance is in the grid: its first cycle, and the cycle after its last. */
function span(instance: ExecutionInstance, from: number): [number, number] {
	const { timeline } = instance;
	let start = from;
	while (start < timeline.length && timeline[start].stage === 'bubble') start++;
	let end = start;
	while (end < timeline.length && timeline[end] && timeline[end].stage !== 'bubble') end++;
	return [start, end];
}

/** Lays out the result once, so that drawing only has to look up the cells in view. */
export function buildGrid(instructions: Instruction[], result: SimulationResult): GridModel {
	const rows: Row[] = instructions.map((instr, index) => ({
		instr,
		index,
		top: 0,
		lanes: 1,
		cells: new Map(),
		firstCycle: 0
	}));

	const laneEnds: number[][] = instructions.map(() => []);
	let searchFrom = 0;
	let cycles = result.totalCycles;
	let completed = 0;

	for (const instance of result.trace) {
		const row = rows[instance.instruction.index];
		if (!row) continue;

		// instances are in fetch order, so none starts before the previous one
		const [start, end] = span(instance, searchFrom);
		if (start === end) continue;
		searchFrom = start;
		cycles = Math.max(cycles, end);
		if (cellKind(instance.timeline[end - 1]) === 'W') completed++;

		const ends = laneEnds[row.index];
		let lane = ends.findIndex((laneEnd) => laneEnd <= start);
		if (lane === -1) lane = ends.length;
		ends[lane] = end;
		row.lanes = Math.max(row.lanes, lane + 1);
		if (row.firstCycle === 0) row.firstCycle = start + 1;

		let forwardShown = false;
		for (let i = start; i < end; i++) {
			const entry = instance.timeline[i];
			const forwarded: boolean = !forwardShown && (entry.forwardingFrom?.length ?? 0) > 0;
			forwardShown ||= forwarded;
			const cell: Cell = {
				exec: instance.executionId,
				row: row.index,
				cycle: i + 1,
				lane,
				kind: cellKind(entry),
				text: cellText(entry),
				forwarded
			};
			const sameCycle = row.cells.get(i + 1);
			if (sameCycle) sameCycle.push(cell);
			else row.cells.set(i + 1, [cell]);
		}
	}

	let y = 0;
	for (const row of rows) {
		if (row.instr.label) y += LABEL_HEIGHT;
		row.top = y;
		y += row.lanes * CELL_HEIGHT;
	}

	return { rows, cycles, height: y, completed };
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
