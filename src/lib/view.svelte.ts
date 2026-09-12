import type { ExecutionId, Instruction } from './types';
import { cellAt, type Cell } from './grid';
import { getAppState } from './stores.svelte';
import { explainCell, type Explanation } from './explain';
import { instructionDocs } from './instructionData';

/**
 * A place in the grid. With row and cycle it is a cell (maybe an empty one), with only a cycle
 * it is a whole column, and with only a row it is an instruction.
 */
export interface Spot {
	row: number | null;
	cycle: number | null;
	exec?: ExecutionId | null; // tells apart iterations that overlap
}

/** What the docs are open at. */
export interface Topic {
	op: string;
	row: number | null; // the instruction of the program it comes from, if any
}

/** The name that an instruction has in the docs, which is the one in the source. */
export function docName(instr: Instruction): string {
	return (instr.partOf ?? instr.opcode).toUpperCase();
}

function sameSpot(a: Spot | null, b: Spot | null): boolean {
	return a === b || (a?.row === b?.row && a?.cycle === b?.cycle && a?.exec === b?.exec);
}

function createView() {
	const app = getAppState();
	let hovered = $state.raw<Spot | null>(null);
	let pinned = $state.raw<Spot | null>(null);
	let caretLine = $state<number | null>(null);
	let asked = $state.raw<(Topic & { program: number }) | null>(null);

	// Pointing previews, clicking stays. A spot that no longer exists counts as none.
	const spot = $derived.by((): Spot | null => {
		const grid = app.simulation?.grid;
		const wanted = hovered ?? pinned;
		if (!grid || !wanted) return null;
		if (wanted.row !== null && wanted.row >= grid.rows.length) return null;
		if (wanted.cycle !== null && wanted.cycle > grid.cycles) return null;
		return wanted;
	});

	const cell = $derived.by((): Cell | null => {
		const grid = app.simulation?.grid;
		if (!grid || !spot || spot.row === null || spot.cycle === null) return null;
		return cellAt(grid, spot.row, spot.cycle, spot.exec) ?? null;
	});

	const explanation = $derived.by((): Explanation | null => {
		if (!cell || !app.simulation) return null;
		const { result } = app.simulation;
		return explainCell(result, cell.exec, cell.cycle);
	});

	const caretRow = $derived.by((): number | null => {
		if (caretLine === null || app.errors.length > 0 || !app.simulation) return null;
		const row = app.simulation.instructions.findIndex((instr) => instr.line === caretLine);
		return row === -1 ? null : row;
	});

	// The last instruction selected, written or looked up. To begin with, the first of the program
	const topic = $derived.by((): Topic => {
		const instructions = app.simulation?.instructions;
		if (asked) {
			const instr = asked.row === null ? undefined : instructions?.[asked.row];
			const isHere =
				instr !== undefined &&
				asked.program === app.programsOpened &&
				docName(instr) === asked.op;
			if (isHere || asked.row === null) return asked;
			if (asked.program === app.programsOpened) return { op: asked.op, row: null };
		}
		const first = instructions?.find((instr) => docName(instr) in instructionDocs);
		return first ? { op: docName(first), row: first.index } : { op: 'ADD', row: null };
	});

	function learn(op: string, row: number | null = null) {
		if (op in instructionDocs) asked = { op, row, program: app.programsOpened };
	}

	return {
		get topic() {
			return topic;
		},
		learn,

		get spot() {
			return spot;
		},
		get cell() {
			return cell;
		},
		get explanation() {
			return explanation;
		},
		get pinned() {
			return pinned;
		},
		get isPreview() {
			return hovered !== null;
		},

		/** Line of the editor's caret while the editor has the focus. */
		get caretLine() {
			return caretLine;
		},
		set caretLine(line: number | null) {
			caretLine = line;
		},
		/** Row of the instruction on that line. */
		get caretRow() {
			return caretRow;
		},

		hover(next: Spot | null) {
			if (!sameSpot(hovered, next)) hovered = next;
		},
		pin(next: Spot | null) {
			pinned = next;
			const instr = next?.row != null ? app.simulation?.instructions[next.row] : undefined;
			if (instr) learn(docName(instr), instr.index);
		},
		clear() {
			hovered = null;
			pinned = null;
		}
	};
}

const view = createView();

export function getView() {
	return view;
}
