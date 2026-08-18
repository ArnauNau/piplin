<script lang="ts">
	import { getAppState } from '$lib/stores.svelte';
	import { sameConfig } from '$lib/config';
	import { defaultConfig } from '$lib/types';

	const app = getAppState();
	const usual = defaultConfig();

	const result = $derived(app.simulation?.result ?? null);

	const completed = $derived(app.simulation?.grid.completed ?? 0);

	const change = $derived(
		result && app.cyclesBefore !== null ? result.totalCycles - app.cyclesBefore : 0
	);

	// The branch that keeps going back, when the program had to be stopped
	const endless = $derived.by(() => {
		if (!result?.truncated) return null;
		const last = result.predictions.findLast((p) => p.actual);
		return last ? (result.instanceMap.get(last.executionId)?.instruction ?? null) : null;
	});

	const plural = (n: number, one: string, many = `${one}s`) =>
		`${n.toLocaleString('en')} ${n === 1 ? one : many}`;
</script>

<div class="results">
	<div class="numbers" aria-live="polite">
		{#if result}
			<span class="cycles">
				{#if change !== 0}
					<span class="before">{app.cyclesBefore?.toLocaleString('en')} →</span>
				{/if}
				<strong>{result.totalCycles.toLocaleString('en')}</strong>
				{result.totalCycles === 1 ? 'cycle' : 'cycles'}
				{#if change !== 0}
					<span class={change > 0 ? 'worse' : 'better'}>
						{change > 0 ? '+' : '−'}{Math.abs(change).toLocaleString('en')}
					</span>
				{/if}
			</span>
			{#if result.truncated}
				<span class="worse">
					Stopped:
					{#if endless}
						{endless.opcode} on line {endless.line} may loop forever.
					{:else}
						too long to show in full.
					{/if}
				</span>
			{:else}
				<span>{plural(completed, 'instruction')}</span>
				{#if completed > 0}
					<span data-tip="Cycles per instruction"
						>CPI {(result.totalCycles / completed).toFixed(2)}</span
					>
				{/if}
			{/if}
			<span>{plural(result.hazards.length, 'cycle')} stalled</span>
			{#if result.predictions.length > 0}
				<span>
					{result.mispredictions} of {plural(
						result.predictions.length,
						'branch guess',
						'branch guesses'
					)}
					wrong
				</span>
			{/if}
		{/if}
	</div>
	{#if !sameConfig(app.config, usual)}
		<button onclick={() => app.resetConfig()}>Reset settings</button>
	{/if}
</div>

<style>
	.numbers {
		display: flex;
		flex-wrap: wrap;
		gap: 0.125rem 1.25rem;
		align-items: baseline;
	}

	button {
		flex-shrink: 0;
		padding: 0.125rem 0.25rem;
		font-size: 0.75rem;
		color: var(--accent-light);
		background: none;
		border: none;
		border-radius: 4px;
	}

	button:hover {
		text-decoration: underline;
	}

	/* On phones the settings can only be read */
	@media (max-width: 600px), (max-height: 480px) and (pointer: coarse) {
		button {
			display: none;
		}
	}

	.results {
		display: flex;
		gap: 1.25rem;
		align-items: baseline;
		justify-content: space-between;
		min-height: 2.25rem;
		padding: 0.375rem 0.75rem;
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
		color: var(--text-secondary);
	}

	.cycles {
		font-size: 0.875rem;
		color: var(--text-primary);
	}

	strong {
		font-size: 1.0625rem;
		font-weight: 600;
	}

	.before {
		color: var(--text-tertiary);
	}

	.better {
		color: var(--better);
	}

	.worse {
		color: var(--worse);
	}
</style>
