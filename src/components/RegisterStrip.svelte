<script lang="ts">
	import { getAppState } from '$lib/stores.svelte';
	import { getView } from '$lib/view.svelte';
	import { registersAfter } from '$lib/explain';
	import { getDestRegister, getSourceRegisters } from '$lib/simulator/hazards';

	const app = getAppState();
	const view = getView();

	const simulation = $derived(app.simulation);
	const cycle = $derived(view.spot?.cycle ?? simulation?.result.totalCycles ?? 0);

	// Everything the program touches is always listed, so that nothing moves between cycles
	const registers = $derived.by(() => {
		if (!simulation) return [];
		const initial = app.config.initialRegisters;
		const widths: Record<string, number> = {};
		const measure = (reg: string, value: number) =>
			(widths[reg] = Math.max(widths[reg] ?? 1, String(value).length));
		for (const instr of simulation.instructions) {
			for (const reg of [...getSourceRegisters(instr), getDestRegister(instr)]) {
				if (reg) measure(reg, initial[reg] ?? 0);
			}
		}
		for (const write of simulation.result.registerWrites) measure(write.register, write.value);
		return Object.entries(widths)
			.map(([reg, width]) => ({
				reg,
				width,
				name: simulation.registerNames.get(reg) ?? reg
			}))
			.sort((a, b) => Number(a.reg.slice(1)) - Number(b.reg.slice(1)));
	});

	const addresses = $derived.by(() => {
		const widths: Record<number, number> = {};
		for (const { address, value } of simulation?.result.memoryAccesses ?? []) {
			widths[address] = Math.max(widths[address] ?? 1, String(value).length);
		}
		return Object.entries(widths)
			.map(([address, width]) => ({ address: Number(address), width }))
			.sort((a, b) => a.address - b.address);
	});

	const values = $derived(
		simulation ? registersAfter(simulation.result, app.config.initialRegisters, cycle) : {}
	);

	const memory = $derived.by(() => {
		const contents: Record<number, number> = {};
		for (const access of simulation?.result.memoryAccesses ?? []) {
			if (access.cycle > cycle) break;
			if (access.kind === 'store') contents[access.address] = access.value;
		}
		return contents;
	});

	const written = $derived(
		new Set(
			simulation?.result.registerWrites
				.filter((w) => w.cycle === cycle)
				.map((w) => w.register)
		)
	);
	const accessed = $derived(
		new Set(
			simulation?.result.memoryAccesses.filter((a) => a.cycle === cycle).map((a) => a.address)
		)
	);
	const isEnd = $derived(!view.spot?.cycle);
</script>

{#if simulation && registers.length + addresses.length > 0}
	<section class="strip" aria-label="Registers and memory">
		<h2>{isEnd ? 'At the end' : `After cycle ${cycle}`}</h2>
		<ul>
			{#each registers as { reg, name, width } (reg)}
				<li class={{ changed: !isEnd && written.has(reg) }}>
					<span>{name}</span>
					<b style="min-width: {width}ch">{values[reg] ?? 0}</b>
				</li>
			{/each}
			{#each addresses as { address, width } (address)}
				<li class={['memory', { changed: !isEnd && accessed.has(address) }]}>
					<span>[{address}]</span>
					<b style="min-width: {width}ch">{memory[address] ?? 0}</b>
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
		border-radius: 3px;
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
