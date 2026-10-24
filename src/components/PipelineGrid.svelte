<script lang="ts">
	import { untrack } from 'svelte';
	import { getAppState } from '$lib/stores.svelte';
	import { getView, type Spot } from '$lib/view.svelte';
	import { goToLine } from '$lib/editor-bridge';
	import { normalizeRegister } from '$lib/registers';
	import type { Part } from '$lib/explain';
	import {
		CELL_HEIGHT,
		CELL_WIDTH,
		LABEL_HEIGHT,
		cellAt,
		cellTop,
		cellsInView,
		rowAt,
		type Cell
	} from '$lib/grid';
	import SpotCard, { type Box } from './SpotCard.svelte';

	const HEADER = 26;
	const GAP = 2;
	const CHARACTER = 7.3; // width of a letter in the instruction column
	const OVERSCAN = 12; // cells drawn beyond each edge
	const CHUNK = 8; // the drawn window moves in steps, so most scrolling redraws nothing

	const app = getAppState();
	const view = getView();

	let area: HTMLElement;
	let scroller = $state<HTMLElement>();
	let sheet = $state<HTMLElement>();

	let width = $state(1100);
	let height = $state(600);
	let scrollLeft = $state(0);
	let scrollTop = $state(0);

	const grid = $derived(app.simulation?.grid ?? null);

	// The line numbers take the same place as in the editor: two digits, or more if there are more
	const numberWidth = $derived.by(() => {
		const digits = String(grid?.rows.at(-1)?.instr.line ?? 0).length;
		return 22 + Math.max(0, digits - 2) * CHARACTER;
	});

	const nameWidth = $derived.by(() => {
		const longest = Math.max(12, ...(grid?.rows.map((row) => row.instr.raw.length) ?? []));
		const wanted = longest * CHARACTER + numberWidth + 28;
		return Math.round(Math.min(wanted, Math.max(120, width * 0.4), 320));
	});

	//#region WINDOW
	const down = (n: number) => Math.floor(n / CHUNK) * CHUNK;
	const firstCycle = $derived(Math.max(1, down(scrollLeft / CELL_WIDTH - OVERSCAN)));
	const lastCycle = $derived(
		Math.min(
			grid?.cycles ?? 0,
			down((scrollLeft + width - nameWidth) / CELL_WIDTH + OVERSCAN) + CHUNK
		)
	);
	const firstPixel = $derived((down(scrollTop / CELL_HEIGHT) - CHUNK) * CELL_HEIGHT);
	const lastPixel = $derived(
		(down((scrollTop + height) / CELL_HEIGHT) + CHUNK * 2) * CELL_HEIGHT
	);

	const cells = $derived(
		grid ? cellsInView(grid, firstCycle, lastCycle, firstPixel, lastPixel) : []
	);
	const rows = $derived(
		grid?.rows.filter(
			(row) => row.top <= lastPixel && row.top + row.lanes * CELL_HEIGHT >= firstPixel
		) ?? []
	);
	const cycles = $derived(
		Array.from({ length: Math.max(0, lastCycle - firstCycle + 1) }, (_, i) => firstCycle + i)
	);
	//#endregion

	//#region HIGHLIGHTS
	const xOf = (cycle: number) => (cycle - 1) * CELL_WIDTH;

	const cursor = $derived.by(() => {
		const { spot, cell } = view;
		if (!grid || !spot || spot.row === null || spot.cycle === null) return null;
		return { x: xOf(spot.cycle), y: cell ? cellTop(grid, cell) : grid.rows[spot.row].top };
	});

	const sources = $derived.by(() => {
		const { result } = app.simulation ?? {};
		if (!grid || !result || !view.explanation) return [];
		return view.explanation.links.flatMap(({ from, kind }) => {
			const row = result.trace[from.exec]?.instruction.index;
			const cell = row === undefined ? undefined : cellAt(grid, row, from.cycle, from.exec);
			return cell
				? [{ x: xOf(cell.cycle), y: cellTop(grid, cell), row: cell.row, kind }]
				: [];
		});
	});

	const lines = $derived.by(() => {
		if (!cursor) return [];
		const middle = (CELL_HEIGHT - GAP) / 2;
		return sources.map((source) => {
			const side = Math.sign(cursor.x - source.x); // 1 when the source is to the left
			if (side === 0) {
				// goes around the cells in between, not over them
				const x = source.x + 25;
				const [y1, y2] = [source.y + middle, cursor.y + middle];
				const path = `M${x} ${y1} C${x + 12} ${y1} ${x + 12} ${y2} ${x} ${y2}`;
				return { kind: source.kind, path };
			}
			// leaves by the side of one cell and comes in by the side of the other
			const x1 = source.x + (side === 1 ? 24 : 4);
			const x2 = cursor.x + (side === 1 ? 6 : 22);
			const y1 = source.y + middle;
			const y2 = cursor.y + middle;
			const bend = side * Math.max(14, Math.abs(x2 - x1) / 2);
			return {
				kind: source.kind,
				path: `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`
			};
		});
	});

	// Where each pass begins, written on the row of the label. Short if the next one is too close
	const passes = $derived.by(() => {
		const starts = grid?.passStarts ?? [];
		return starts.flatMap((run, i) => {
			if (!grid || !run.pass || run.start < firstCycle || run.start > lastCycle) return [];
			const next = starts.slice(i + 1).find((other) => other.row === run.row);
			const isTight = next !== undefined && next.start - run.start < 2;
			return [
				{
					run,
					text: isTight ? `${run.pass.number}` : `pass ${run.pass.number}`,
					top: grid.rows[run.row].top - LABEL_HEIGHT,
					height: LABEL_HEIGHT + run.lane * CELL_HEIGHT
				}
			];
		});
	});

	// Everything that was executed in the same pass as the active cell
	const samePass = $derived.by(() => {
		const pass = view.cell?.pass;
		return pass && grid ? grid.runs.filter((run) => run.pass === pass) : [];
	});

	const marked = $derived(new Set(view.explanation?.registers ?? []));
	const activeRow = $derived(view.spot?.row ?? view.caretRow);

	const band = $derived.by(() => {
		const row = activeRow === null ? undefined : grid?.rows[activeRow];
		return row && { top: row.top - GAP / 2, height: row.lanes * CELL_HEIGHT };
	});

	function pieces(raw: string): { text: string; marked: boolean }[] {
		if (marked.size === 0) return [{ text: raw, marked: false }];
		return raw.split(/(\$?\w+)/).map((text) => {
			const reg = normalizeRegister(text);
			return { text, marked: reg !== null && marked.has(reg) };
		});
	}

	const card = $derived.by(() => {
		const { spot } = view;
		if (!grid || !spot || spot.row === null) return null;
		if (spot.cycle === null) {
			const row = grid.rows[spot.row];
			const left = numberWidth + 8; // where the text starts
			return {
				left,
				top: HEADER + row.top - scrollTop,
				width: nameWidth - left,
				height: CELL_HEIGHT
			};
		}
		if (!cursor || !view.cell) return null;
		const left = nameWidth + cursor.x - scrollLeft;
		const top = HEADER + cursor.y - scrollTop;
		const isVisible =
			left > nameWidth - CELL_WIDTH &&
			left < width &&
			top > HEADER - CELL_HEIGHT &&
			top < height;
		return isVisible ? { left, top, width: CELL_WIDTH, height: CELL_HEIGHT - GAP } : null;
	});

	/** Counts the cells under a box. The ones that explain the current cell must stay visible. */
	function coveredBy(box: Box): number {
		if (!grid) return 0;
		const left = box.left - nameWidth + scrollLeft;
		const top = box.top - HEADER + scrollTop;
		const right = left + box.width;
		const bottom = top + box.height;
		const covers = (x: number, y: number) =>
			x < right && x + CELL_WIDTH > left && y < bottom && y + CELL_HEIGHT > top;
		return (
			cells.filter((cell) => covers(xOf(cell.cycle), cellTop(grid, cell))).length +
			sources.filter((source) => covers(source.x, source.y)).length * 1000
		);
	}
	//#endregion

	//#region POINTER
	let pointer = { x: NaN, y: NaN };
	let isTouch = false; // not every browser says so in the click itself

	function spotAt(x: number, y: number): Spot | null {
		if (!grid || !sheet) return null;
		const box = sheet.getBoundingClientRect();
		const cycle = Math.floor((x - box.left) / CELL_WIDTH) + 1;
		if (cycle < 1 || cycle > grid.cycles) return null;
		const height = y - box.top;
		const row = rowAt(grid, height);
		if (!row) return { row: null, cycle };
		const lane = Math.floor((height - row.top) / CELL_HEIGHT);
		const cell = row.cells.get(cycle)?.find((c) => c.lane === lane);
		return cell ? { row: row.index, cycle, exec: cell.exec } : { row: null, cycle };
	}

	function onPointerMove(event: PointerEvent) {
		if (event.pointerType === 'touch') return;
		// Browsers repeat the last position after scrolling. That isn't the user pointing.
		if (event.clientX === pointer.x && event.clientY === pointer.y) return;
		pointer = { x: event.clientX, y: event.clientY };
		view.hover(spotAt(event.clientX, event.clientY));
	}

	function onSheetClick(event: MouseEvent) {
		const spot = spotAt(event.clientX, event.clientY);
		const { pinned } = view;
		const isSame =
			pinned?.row === spot?.row &&
			pinned?.cycle === spot?.cycle &&
			pinned?.exec === spot?.exec;
		if (isSame) view.clear();
		else view.pin(spot);
	}

	function onNameClick(index: number) {
		const instr = app.simulation?.instructions[index];
		if (!isTouch && instr && app.errors.length === 0 && goToLine(instr.line)) return;
		view.pin(view.pinned?.row === index ? null : { row: index, cycle: null });
	}

	// A plain mouse wheel moves sideways when there is nothing to scroll up or down
	function onWheel(event: WheelEvent) {
		if (!scroller || event.deltaX !== 0 || event.shiftKey || event.ctrlKey) return;
		if (scroller.scrollHeight > scroller.clientHeight) return;
		if (scroller.scrollWidth <= scroller.clientWidth) return;
		event.preventDefault();
		scroller.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 20 : 1);
	}

	$effect(() => {
		const element = scroller;
		if (!element) return;
		// it is a new element, scrolled to the start, whenever the grid comes back from empty
		scrollLeft = element.scrollLeft;
		scrollTop = element.scrollTop;
		element.addEventListener('wheel', onWheel, { passive: false });
		return () => element.removeEventListener('wheel', onWheel);
	});
	//#endregion

	//#region MOVING AROUND
	/** Scrolls as little as possible to show a place, leaving some room around it. */
	function reveal(cycle: number, row: number | null) {
		if (!scroller || !grid) return;
		const space = CELL_WIDTH * 2;
		const x = xOf(cycle);
		const visible = scroller.clientWidth - nameWidth;
		if (x < scroller.scrollLeft + space) scroller.scrollLeft = x - space;
		else if (x + CELL_WIDTH + space > scroller.scrollLeft + visible) {
			scroller.scrollLeft = x + CELL_WIDTH + space - visible;
		}
		if (row === null) return;
		const { top, lanes } = grid.rows[row];
		const bottom = top + lanes * CELL_HEIGHT;
		if (top - LABEL_HEIGHT < scroller.scrollTop) scroller.scrollTop = top - LABEL_HEIGHT;
		else if (bottom + CELL_HEIGHT > scroller.scrollTop + scroller.clientHeight - HEADER) {
			scroller.scrollTop = bottom + CELL_HEIGHT - scroller.clientHeight + HEADER;
		}
	}

	function moveTo(spot: Spot) {
		view.hover(null);
		view.pin(spot);
		focus();
		if (spot.cycle !== null) reveal(spot.cycle, spot.row);
	}

	function moveCycle(to: (cycle: number) => number) {
		if (!grid) return;
		const { spot } = view;
		const cycle = Math.min(grid.cycles, Math.max(1, to(spot?.cycle ?? 0)));
		moveTo({ row: spot ? spot.row : 0, cycle, exec: spot?.exec ?? view.cell?.exec });
	}

	/** Goes to the next instruction up or down that is in the pipeline in the same cycle. */
	function moveRow(by: 1 | -1) {
		if (!grid) return;
		const { spot } = view;
		const cycle =
			spot?.cycle ?? (spot && spot.row !== null ? grid.rows[spot.row].firstCycle : 1);
		const column = grid.rows
			.flatMap((row): Cell[] => row.cells.get(cycle) ?? [])
			.sort((a, b) => cellTop(grid, a) - cellTop(grid, b));
		const y = cursor?.y ?? (by === 1 ? -1 : Infinity);
		const next =
			by === 1
				? column.find((cell) => cellTop(grid, cell) > y)
				: column.findLast((cell) => cellTop(grid, cell) < y);
		if (next) moveTo({ row: next.row, cycle, exec: next.exec });
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
		const target = event.target as HTMLElement;
		if (
			target.closest(
				'input, textarea, [contenteditable], [popover], dialog, aside, [role="separator"]'
			)
		)
			return;
		// An open menu has the keyboard, wherever the focus is: Escape closes it
		if (document.querySelector(':popover-open')) return;
		if (!grid) return;
		switch (event.key) {
			case 'ArrowRight':
				moveCycle((cycle) => cycle + 1);
				break;
			case 'ArrowLeft':
				moveCycle((cycle) => cycle - 1);
				break;
			case 'ArrowDown':
				moveRow(1);
				break;
			case 'ArrowUp':
				moveRow(-1);
				break;
			case 'Home':
				moveCycle(() => 1);
				break;
			case 'End':
				moveCycle(() => grid.cycles);
				break;
			case 'Escape':
				view.clear();
				break;
			case 'Enter': {
				const row = view.spot?.row;
				const line =
					row === null || row === undefined ? undefined : grid.rows[row].instr.line;
				if (target.closest('button, a') || !line || !goToLine(line)) return;
				break;
			}
			default:
				return;
		}
		event.preventDefault();
	}

	/** Gives the keyboard to the grid. */
	export function focus() {
		scroller?.focus({ preventScroll: true });
	}

	// Follows the instruction being written, unless some of it is in view already
	$effect(() => {
		const row = view.caretRow;
		const current = grid;
		if (row === null || !current) return;
		untrack(() => {
			const { firstCycle: start } = current.rows[row] ?? {};
			if (!start || !scroller) return;
			const from = Math.floor(scroller.scrollLeft / CELL_WIDTH) + 1;
			const to = Math.floor(
				(scroller.scrollLeft + scroller.clientWidth - nameWidth) / CELL_WIDTH
			);
			const isVisible = cellsInView(current, from, to, 0, Infinity).some(
				(c) => c.row === row
			);
			reveal(isVisible ? Math.max(from + 2, Math.min(start, to - 2)) : start, row);
		});
	});

	// Another program starts from the beginning
	$effect(() => {
		void app.programsOpened;
		scroller?.scrollTo(0, 0);
	});
	//#endregion

	const plain = (parts: Part[]) =>
		parts.map((p) => (typeof p === 'string' ? p : 'reg' in p ? p.reg : p.code)).join('');

	// What a screen reader says as the keyboard moves
	const spoken = $derived.by(() => {
		const { spot, cell, explanation, isPreview } = view;
		if (isPreview || !spot || spot.cycle === null || !grid) return '';
		if (!cell || !explanation) return `Cycle ${spot.cycle}`;
		const what = explanation.lines.map(plain).join(' ');
		const pass = cell.pass ? `, pass ${cell.pass.number}` : '';
		return `Cycle ${spot.cycle}${pass}, ${grid.rows[cell.row].instr.raw}: ${explanation.stage}. ${what}`;
	});
</script>

<svelte:window onkeydown={onKeydown} />

<div
	class="area"
	bind:this={area}
	bind:clientWidth={width}
	bind:clientHeight={height}
	role="presentation"
	onpointerdown={(e) => (isTouch = e.pointerType === 'touch')}
	onpointerleave={() => view.hover(null)}
>
	{#if grid}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class={['scroller', { stale: app.errors.length > 0 }]}
			bind:this={scroller}
			tabindex="0"
			role="application"
			aria-label="Pipeline. Use the arrow keys to move through cycles and instructions."
			onscroll={(e) => {
				scrollLeft = e.currentTarget.scrollLeft;
				scrollTop = e.currentTarget.scrollTop;
				// another cell has come under the pointer
				if (view.isPreview && view.spot?.cycle) view.hover(spotAt(pointer.x, pointer.y));
			}}
		>
			<div
				class="layout"
				style="grid-template-columns: {nameWidth}px {grid.cycles *
					CELL_WIDTH}px; grid-template-rows: {HEADER}px {grid.height}px"
			>
				<div class="corner"></div>

				<!-- The keyboard does the same through the arrow keys -->
				<div
					class="cycles"
					role="presentation"
					onpointermove={onPointerMove}
					onclick={onSheetClick}
				>
					{#each cycles as cycle (cycle)}
						<span
							class={{ active: view.spot?.cycle === cycle }}
							style="left: {xOf(cycle)}px">{cycle}</span
						>
					{/each}
				</div>

				<div class="names">
					{#each rows as row (row.index)}
						{#if row.instr.label}
							<div class="label" style="top: {row.top - LABEL_HEIGHT}px">
								{row.instr.label}:
							</div>
						{/if}
						<button
							tabindex="-1"
							class={{ active: activeRow === row.index }}
							style="top: {row.top}px; height: {row.lanes * CELL_HEIGHT}px"
							onpointerenter={(e) =>
								e.pointerType !== 'touch' &&
								view.hover({ row: row.index, cycle: null })}
							onclick={() => onNameClick(row.index)}
						>
							<span class="number" style="width: {numberWidth}px"
								>{row.instr.isFirst ? row.instr.line : ''}</span
							>
							<span class="text"
								>{#each pieces(row.instr.raw) as piece, i (i)}{#if piece.marked}<mark
											>{piece.text}</mark
										>{:else}{piece.text}{/if}{/each}</span
							>
						</button>
					{/each}
				</div>

				<div
					class="sheet"
					bind:this={sheet}
					role="presentation"
					onpointermove={onPointerMove}
					onclick={onSheetClick}
				>
					{#each rows as row (row.index)}
						{#if row.instr.label}
							<div class="divider" style="top: {row.top - LABEL_HEIGHT / 2}px"></div>
						{/if}
					{/each}
					{#each passes as { run, text, top, height } (run.exec)}
						<div
							class={['pass', { active: run.pass === view.cell?.pass }]}
							style="left: {xOf(run.start) - GAP}px; top: {top}px; height: {height}px"
						>
							<span>{text}</span>
						</div>
					{/each}
					{#if band}
						<div
							class="band"
							style="top: {band.top}px; height: {band.height}px; width: 100%"
						></div>
					{/if}
					{#if view.spot && view.spot.cycle !== null}
						<div
							class="band"
							style="left: {xOf(view.spot.cycle) -
								GAP / 2}px; width: {CELL_WIDTH}px; height: 100%"
						></div>
					{/if}

					{#each cells as cell (cell.exec * 4096 + cell.cycle)}
						<div
							class={[
								'cell',
								cell.kind,
								{
									forwarded: cell.forwarded,
									warned: cell.warned,
									failed: cell.failed,
									'after-run': cell.afterRun,
									'before-run': cell.beforeRun
								}
							]}
							style="left: {xOf(cell.cycle)}px; top: {cellTop(grid, cell)}px"
						>
							{cell.text}
						</div>
					{/each}

					{#each samePass as run (run.exec)}
						<div
							class="run"
							style="left: {xOf(run.start)}px; top: {grid.rows[run.row].top +
								run.lane * CELL_HEIGHT}px; width: {(run.end - run.start + 1) *
								CELL_WIDTH -
								GAP}px"
						></div>
					{/each}
					{#each sources as source, i (i)}
						<div
							class="ring {source.kind}"
							style="left: {source.x}px; top: {source.y}px"
						></div>
					{/each}
					{#if cursor}
						<div
							class="ring cursor"
							style="left: {cursor.x}px; top: {cursor.y}px"
						></div>
					{/if}
					{#if lines.length > 0}
						<svg class="lines" aria-hidden="true">
							<defs>
								<marker
									id="arrow"
									viewBox="0 0 8 8"
									refX="6"
									refY="4"
									markerWidth="8"
									markerHeight="8"
									markerUnits="userSpaceOnUse"
									orient="auto"
								>
									<path d="M0 0L8 4L0 8z" />
								</marker>
							</defs>
							{#each lines as line, i (i)}
								<path class="halo" d={line.path} />
								<path
									class={line.kind}
									d={line.path}
									marker-end={line.kind === 'forward' ? 'url(#arrow)' : undefined}
								/>
							{/each}
						</svg>
					{/if}
				</div>
			</div>
		</div>
		{#if card}
			<SpotCard
				anchor={card}
				underGrid={HEADER + grid.height - scrollTop}
				{width}
				{height}
				cost={coveredBy}
			/>
		{/if}
	{:else}
		<div class="empty">
			<p>
				{app.errors.length > 0
					? 'The pipeline appears here as soon as the program has no errors.'
					: 'Write an instruction, or open an example, to see it go through the pipeline.'}
			</p>
		</div>
	{/if}
	<div class="visually-hidden" aria-live="polite">{spoken}</div>
</div>

<style>
	.area {
		position: relative;
		flex: 1;
		min-height: 0;
		overflow: hidden;
	}

	.scroller {
		-webkit-tap-highlight-color: transparent;
		clip-path: inset(0 0 0 1px); /* when zoomed, a sliver of the cells could show at the edge */
		height: 100%;
		overflow: auto;
		overscroll-behavior: contain;
		font-family: var(--font-mono);
		transition: opacity 0.15s ease;
	}

	/* Drawn over everything: the headers that stay in place would cover part of it */
	.scroller:focus-visible {
		outline: none;
	}

	.area:has(.scroller:focus-visible)::after {
		position: absolute;
		inset: 0;
		z-index: 5;
		pointer-events: none;
		content: '';
		border: 2px solid var(--accent-color);
	}

	/* Waits as long as the errors do: a half written line changes nothing on screen */
	.scroller.stale {
		opacity: 0.45;
		transition: opacity 0.15s ease 0.6s;
	}

	.layout {
		display: grid;
		width: max-content;
	}

	.corner,
	.cycles,
	.names {
		position: sticky;
		background: var(--bg-secondary);
	}

	.corner {
		top: 0;
		left: 0;
		z-index: 4;
	}

	.cycles {
		top: 0;
		z-index: 2;
		cursor: pointer;
	}

	.cycles span {
		position: absolute;
		bottom: 4px;
		width: 28px;
		font-size: 0.6875rem;
		text-align: center;
		color: var(--text-tertiary);
	}

	.cycles span.active {
		font-weight: 700;
		color: var(--text-primary);
	}

	.names {
		left: 0;
		z-index: 3;
		border-right: 1px solid var(--border-color);
	}

	.names button {
		position: absolute;
		left: 0;
		display: flex;
		gap: 0.5rem;
		align-items: flex-start;
		width: 100%;
		padding: 0 0.5rem 0 0;
		font-family: inherit;
		font-size: 0.75rem;
		line-height: 24px;
		text-align: left;
		color: var(--text-primary);
		background: none;
		border: none;
	}

	.names button.active {
		background: var(--row-highlight);
	}

	.number {
		flex-shrink: 0;
		font-size: 0.6875rem;
		text-align: right;
		color: var(--text-tertiary);
	}

	.text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	mark {
		padding: 1px 2px;
		margin: 0 -2px;
		font-weight: 700;
		color: var(--text-primary);
		background: var(--selection);
		border-radius: 2px;
	}

	.label {
		position: absolute;
		left: 0.75rem;
		font-size: 0.75rem;
		font-weight: 600;
		line-height: 24px;
		color: var(--accent-light);
	}

	.sheet {
		position: relative;
		margin-left: 6px;
		cursor: pointer;
	}

	.cycles {
		margin-left: 6px;
	}

	.divider {
		position: absolute;
		width: 100%;
		border-top: 1px dashed var(--border-color);
	}

	/* The line goes down to where the pass begins, which may be on the second line of the row */
	.pass {
		position: absolute;
		font-family: inherit;
		font-size: 0.6875rem;
		line-height: 24px;
		color: var(--text-tertiary);
		pointer-events: none;
		border-left: 1px solid var(--border-strong);
	}

	.pass span {
		padding: 0 0.375rem 0 0.25rem;
		white-space: nowrap;
		background: var(--bg-secondary);
	}

	.pass.active {
		font-weight: 700;
		color: var(--text-primary);
		border-color: var(--text-secondary);
	}

	.run {
		position: absolute;
		height: 24px;
		pointer-events: none;
		outline: 1px solid var(--text-secondary);
		outline-offset: 1px;
	}

	.band {
		position: absolute;
		pointer-events: none;
		background: var(--row-highlight);
	}

	.cell,
	.ring {
		position: absolute;
		width: 28px;
		height: 24px;
	}

	.cell {
		font-size: 0.75rem;
		font-weight: 600;
		line-height: 24px;
		text-align: center;
		color: var(--stage-text);
		contain: strict;
	}

	/* Rounded only where two runs touch, to show where one ends and the other begins */
	.after-run {
		border-top-left-radius: 7px;
		border-bottom-left-radius: 7px;
	}
	.before-run {
		border-top-right-radius: 7px;
		border-bottom-right-radius: 7px;
	}

	.F {
		background: var(--stage-fetch);
	}
	.D {
		background: var(--stage-decode);
	}
	.E {
		background: var(--stage-execute);
	}
	.M {
		background: var(--stage-memory);
	}
	.W {
		background: var(--stage-writeback);
	}

	.stall {
		color: var(--stage-stall-text);
		background: var(--stage-stall);
	}

	.flush {
		color: var(--text-secondary);
		text-decoration: line-through;
		background: var(--stage-bubble);
	}

	.forwarded {
		box-shadow: inset 0 0 0 2px var(--forwarding-indicator);
	}

	/* Something here is probably not what the program wanted */
	.warned {
		box-shadow: inset 0 -4px 0 var(--warned);
	}

	/* The instruction fails here, and stops the program */
	.failed {
		color: var(--error-text);
		background: var(--bg-primary);
		box-shadow: inset 0 0 0 2px var(--error-color);
	}

	.ring {
		pointer-events: none;
		outline: 2px solid var(--text-primary);
		outline-offset: 0;
	}

	.ring.forward {
		outline-color: var(--forwarding-indicator);
	}

	.ring.wait {
		outline-style: dashed;
	}

	.lines {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
		pointer-events: none;
		fill: none;
		stroke-width: 2;
	}

	.lines .halo {
		stroke: var(--bg-secondary);
		stroke-width: 5;
	}

	.lines .forward {
		stroke: var(--forwarding-indicator);
	}

	.lines .wait {
		stroke: var(--text-primary);
		stroke-dasharray: 4 3;
	}

	marker path {
		fill: var(--forwarding-indicator);
	}

	.empty {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		padding: 1rem;
		font-size: 0.875rem;
		text-align: center;
		color: var(--text-secondary);
	}
</style>
