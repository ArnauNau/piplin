<script lang="ts">
	import { getAppState } from '$lib/stores.svelte';
	import { getView } from '$lib/view.svelte';
	import { formatAddress, formatValue, memoryAfter, registersAfter, wordAt } from '$lib/explain';
	import { registerOrder } from '$lib/registers';

	const app = getAppState();
	const view = getView();

	const simulation = $derived(app.simulation);
	const cycle = $derived(view.spot?.cycle ?? simulation?.result.totalCycles ?? 0);

	// Everything the program touches is always listed, so that nothing moves between cycles
	const registers = $derived.by(() => {
		if (!simulation) return [];
		const { start, registerWrites } = simulation.result;
		const widths: Record<string, number> = {};
		const measure = (reg: string, value: number) =>
			(widths[reg] = Math.max(widths[reg] ?? 1, show(value, reg).length));
		for (const { reads, writes } of simulation.instructions) {
			for (const reg of [...reads, ...writes]) {
				if (reg && reg !== '$0') measure(reg, start[reg] ?? 0);
			}
		}
		for (const write of registerWrites) measure(write.register, write.value);
		return Object.entries(widths)
			.map(([reg, width]) => ({
				reg,
				width,
				name: simulation.registerNames.get(reg) ?? reg
			}))
			.sort((a, b) => registerOrder(a.reg) - registerOrder(b.reg));
	});

	const show = (value: number, reg?: string) =>
		simulation ? formatValue(simulation.result, value, reg) : String(value);

	const wordOf = (address: number) => address - (address % 4);

	const addresses = $derived.by(() => {
		if (!simulation) return [];
		const { accesses, memoryWrites } = simulation.result;
		const touched = [
			...accesses.map((access) => wordOf(access.address)),
			...memoryWrites.flatMap(({ address, bytes }) =>
				bytes.map((_, i) => wordOf(address + i))
			)
		];
		const memory = memoryAfter(simulation.result, Infinity);
		return [...new Set(touched)]
			.sort((a, b) => a - b)
			.map((address) => ({ address, width: show(wordAt(memory, address)).length }));
	});

	const values = $derived(simulation ? registersAfter(simulation.result, cycle) : {});
	const memory = $derived(simulation ? memoryAfter(simulation.result, cycle) : null);

	const written = $derived(
		new Set(
			simulation?.result.registerWrites
				.filter((w) => w.cycle === cycle)
				.map((w) => w.register)
		)
	);
	const accessed = $derived(
		new Set(
			simulation?.result.accesses
				.filter((a) => a.cycle === cycle)
				.map((a) => wordOf(a.address))
		)
	);
	const isEnd = $derived(!view.spot?.cycle);
</script>

{#if simulation && registers.length + addresses.length > 0}
	<section class="strip" aria-label="Registers and memory">
		<h2>{isEnd ? 'Register values' : `After cycle ${cycle}`}</h2>
		<ul>
			{#each registers as { reg, name, width } (reg)}
				<li class={{ changed: !isEnd && written.has(reg) }}>
					<span>{name}</span>
					<b style="min-width: {width}ch">{show(values[reg] ?? 0, reg)}</b>
				</li>
			{/each}
			{#each addresses as { address, width } (address)}
				<li class={['memory', { changed: !isEnd && accessed.has(address) }]}>
					<span>[{formatAddress(address)}]</span>
					<b style="min-width: {width}ch">{show(memory ? wordAt(memory, address) : 0)}</b>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	.strip {
		display: flex;
		flex-shrink: 0;
		gap: 0.75rem;
		align-items: baseline;
		max-height: 7rem;
		padding: 0.5rem 0.75rem;
		overflow-y: auto;
		border-top: 1px solid var(--border-color);
	}

	h2 {
		flex-shrink: 0;
		min-width: 6.25rem;
		font-size: 0.75rem;
		font-weight: 400;
		font-variant-numeric: tabular-nums;
		color: var(--text-secondary);
	}

	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		margin: 0;
		padding: 0;
		font-family: var(--font-mono);
		font-size: 0.75rem;
		list-style: none;
	}

	li {
		display: flex;
		gap: 0.5rem;
		padding: 0.0625rem 0.375rem;
		border: 1px solid var(--border-color);
		border-radius: 2px;
	}

	li span {
		color: var(--text-tertiary);
	}

	b {
		font-weight: 600;
		text-align: right;
	}

	.memory {
		background: var(--bg-primary);
	}

	.changed {
		background: var(--selection);
		border-color: var(--accent-color);
	}

	.changed span {
		color: var(--text-primary);
	}
</style>
