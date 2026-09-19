<script lang="ts" module>
	export interface Box {
		left: number;
		top: number;
		width: number;
		height: number;
	}
</script>

<script lang="ts">
	import { getAppState } from '$lib/stores.svelte';
	import { docName, getView } from '$lib/view.svelte';
	import { summarizeStalls } from '$lib/explain';
	import { instructionDocs } from '$lib/instructionData';
	import Parts from './Parts.svelte';

	let {
		anchor,
		underGrid,
		width,
		height,
		cost
	}: {
		anchor: Box; // what the card is about
		underGrid: number; // where the last row ends
		width: number; // space available
		height: number;
		cost: (box: Box) => number; // how much of the grid a card would cover there
	} = $props();

	const GAP = 10;
	const MARGIN = 8;
	const NEAR = 200; // how far the space under the grid may be from what the card is about

	const app = getAppState();
	const view = getView();

	let cardWidth = $state(300);
	let cardHeight = $state(90);

	// Goes where it hides the least, and by preference under the grid, where it hides nothing
	const position = $derived.by(() => {
		const fit = (left: number) => Math.max(MARGIN, Math.min(left, width - cardWidth - MARGIN));
		const toRight = fit(anchor.left - 12);
		const toLeft = fit(anchor.left + anchor.width + 12 - cardWidth);
		const below = anchor.top + anchor.height + GAP;
		const above = anchor.top - GAP - cardHeight;

		const places = [
			{ left: toRight, top: below },
			{ left: toLeft, top: below },
			{ left: toRight, top: above },
			{ left: toLeft, top: above }
		];
		if (underGrid - below < NEAR) places.unshift({ left: toRight, top: underGrid + GAP });

		let best = { left: toRight, top: Math.max(MARGIN, height - cardHeight - MARGIN) };
		let lowest = Infinity;
		for (const place of places) {
			if (place.top < MARGIN || place.top + cardHeight > height - MARGIN) continue;
			const covered = cost({ ...place, width: cardWidth, height: cardHeight });
			if (covered < lowest) {
				lowest = covered;
				best = place;
			}
		}
		return best;
	});

	const instr = $derived(
		view.spot?.row === null || view.spot?.row === undefined
			? null
			: (app.simulation?.instructions[view.spot.row] ?? null)
	);
	const doc = $derived(instr ? instructionDocs[docName(instr)] : null);
	const siblings = $derived(
		app.simulation?.instructions.filter((other) => other.line === instr?.line).length ?? 1
	);
	const stalls = $derived(
		instr && !view.cell && app.simulation
			? summarizeStalls(app.simulation.result, instr.index)
			: null
	);
</script>

{#if instr}
	<div
		class="card"
		bind:offsetWidth={cardWidth}
		bind:offsetHeight={cardHeight}
		style="left: {position.left}px; top: {position.top}px"
	>
		{#if view.cell && view.explanation}
			<header>
				<span class="stage {view.cell.kind}">{view.explanation.stage}</span>
				<code>{instr.raw}</code>
				<span class="cycle">
					{#if view.cell.pass}
						pass {view.cell.pass.number}{view.cell.pass.total
							? ` of ${view.cell.pass.total}`
							: ''},
					{/if}
					cycle {view.cell.cycle}
				</span>
			</header>
			{#each view.explanation.lines as line, i (i)}
				<p><Parts parts={line} /></p>
			{/each}
		{:else}
			<header>
				<code>{instr.partOf ? instr.raw : (doc?.format ?? instr.raw)}</code>
			</header>
			{#if instr.partOf}
				<p>
					{instr.partOf} on line {instr.line} is a pseudo-instruction that expands to
					{siblings === 1 ? 'this' : `${siblings} instructions`}.
				</p>
			{:else if doc}
				<p>{doc.description}</p>
			{/if}
			{#if stalls && stalls.suffered.length + stalls.caused.length > 0}
				<ul>
					{#each stalls.suffered.slice(0, 4) as stall, i (i)}
						<li>
							{stall.cycles}
							{stall.cycles === 1 ? 'cycle' : 'cycles'}
							<Parts parts={stall.reason} />
						</li>
					{/each}
					{#each stalls.caused.slice(0, 4) as stall, i (i)}
						<li>
							<Parts parts={stall.reason} />, {stall.cycles}
							{stall.cycles === 1 ? 'cycle' : 'cycles'}
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.card {
		position: absolute;
		z-index: 10;
		width: max-content;
		max-width: min(25rem, calc(100% - 16px));
		padding: 0.5rem 0.75rem 0.625rem;
		font-size: 0.8125rem;
		line-height: 1.45;
		pointer-events: none; /* never in the way of the cells below it */
		background: var(--bg-tertiary);
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
	}

	header {
		display: flex;
		gap: 0.625rem;
		align-items: center;
		margin-bottom: 0.25rem;
		font-size: 0.75rem;
	}

	header code {
		overflow: hidden;
		text-overflow: ellipsis;
		font-weight: 600;
		white-space: nowrap;
	}

	.cycle {
		margin-left: auto;
		color: var(--text-tertiary);
		white-space: nowrap;
	}

	.stage {
		padding: 0 0.375rem;
		font-weight: 600;
		color: var(--stage-text);
		white-space: nowrap;
		border-radius: 3px;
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
	.stall,
	.flush {
		color: var(--stage-stall-text);
		background: var(--stage-stall);
	}

	ul {
		margin: 0.375rem 0 0;
		padding: 0.375rem 0 0;
		list-style: none;
		color: var(--text-secondary);
		border-top: 1px solid var(--border-color);
	}
</style>
