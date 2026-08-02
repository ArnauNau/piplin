import type { ExecutionId } from './types';
import { cellAt, type Cell } from './grid';
import { getAppState } from './stores.svelte';
import { explainCell, type Explanation } from './explain';

/**
 * A place in the grid. With row and cycle it is a cell (maybe an empty one), with only a cycle
 * it is a whole column, and with only a row it is an instruction.
 */
export interface Spot {
	row: number | null;
	cycle: number | null;
	exec?: ExecutionId | null; // tells apart iterations that overlap
}

function sameSpot(a: Spot | null, b: Spot | null): boolean {
	return a === b || (a?.row === b?.row && a?.cycle === b?.cycle && a?.exec === b?.exec);
}

function createView() {
	const app = getAppState();
	let hovered = $state.raw<Spot | null>(null);
	let pinned = $state.raw<Spot | null>(null);
	let caretLine = $state<number | null>(null);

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
		return explainCell(result, app.config.initialRegisters, cell.exec, cell.cycle);
	});

	const caretRow = $derived.by((): number | null => {
		if (caretLine === null || app.errors.length > 0 || !app.simulation) return null;
		const row = app.simulation.instructions.findIndex((instr) => instr.line === caretLine);
		return row === -1 ? null : row;
	});

	return {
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
