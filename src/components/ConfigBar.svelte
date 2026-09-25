<script lang="ts">
	import { getAppState } from '$lib/stores.svelte';
	import { MAX_LATENCY, MAX_VALUE, MIN_VALUE } from '$lib/config';
	import { registerOrder } from '$lib/registers';
	import type { Config } from '$lib/types';
	import NumberField from './controls/NumberField.svelte';
	import Switch from './controls/Switch.svelte';
	import Choice from './controls/Choice.svelte';
	import Popover from './controls/Popover.svelte';

	const app = getAppState();

	const latencies: { key: keyof Config['latencies']; label: string; tip: string }[] = [
		{
			key: 'alu',
			label: 'ALU',
			tip: 'Execute cycles for everything except MUL and DIV'
		},
		{ key: 'mul', label: 'MUL', tip: 'Execute cycles for multiplications' },
		{ key: 'mem', label: 'MEM', tip: 'Memory cycles for loads and stores' }
	];

	const registers = $derived.by(() => {
		const used = (app.simulation?.instructions ?? [])
			.flatMap((instr) => [...instr.reads, ...instr.writes])
			.filter((reg) => reg !== null && reg !== '$0' && reg !== 'HI' && reg !== 'LO');
		return [...new Set(used as string[])].sort((a, b) => registerOrder(a) - registerOrder(b));
	});

	function setForwarding(path: keyof Config['forwarding'], on: boolean) {
		app.updateConfig(path, { forwarding: { ...app.config.forwarding, [path]: on } });
	}
</script>

<div class="config" role="group" aria-label="Settings">
	<div class="group">
		<h2>Cycles</h2>
		{#each latencies as { key, label, tip } (key)}
			<span class="item" data-tip={tip}>
				<span aria-hidden="true">{label}</span>
				<NumberField
					steps
					min={1}
					max={MAX_LATENCY}
					label="{label} cycles"
					value={app.config.latencies[key]}
					onchange={(value) =>
						app.updateConfig(key, {
							latencies: { ...app.config.latencies, [key]: value }
						})}
				/>
			</span>
		{/each}
	</div>

	<div class="group">
		<h2>Forwarding</h2>
		<span data-tip="A result goes straight from execute to the next instruction">
			<Switch
				label="EX→EX"
				checked={app.config.forwarding.exToEx}
				onchange={(on) => setForwarding('exToEx', on)}
			/>
		</span>
		<span data-tip="A result goes straight from memory to an instruction entering execute">
			<Switch
				label="MEM→EX"
				checked={app.config.forwarding.memToEx}
				onchange={(on) => setForwarding('memToEx', on)}
			/>
		</span>
	</div>

	<div class="group">
		<h2>Branch guess</h2>
		<span
			data-tip="None guesses that no branch is taken, and Always that all are. The others remember what each one did before"
		>
			<Choice
				label="Branch predictor"
				value={app.config.branchPredictor}
				options={[
					{ value: 'none', label: 'None' },
					{ value: 'taken', label: 'Always' },
					{ value: '1bit', label: '1-bit' },
					{ value: '2bit', label: '2-bit' }
				]}
				onchange={(value) => app.updateConfig('predictor', { branchPredictor: value })}
			/>
		</span>
		<span data-tip="The guess for a branch that has not run yet">
			<Choice
				label="First guess"
				disabled={app.config.branchPredictor === 'none' ||
					app.config.branchPredictor === 'taken'}
				value={app.config.predictorInitial}
				options={[
					{ value: 'not-taken', label: 'Not taken' },
					{ value: 'taken', label: 'Taken' }
				]}
				onchange={(value) => app.updateConfig('first-guess', { predictorInitial: value })}
			/>
		</span>
	</div>

	<div class="group">
		<h2>Registers</h2>
		<span data-tip="A register can be written and read in the same cycle">
			<Switch
				label="Same-cycle read"
				checked={app.config.regFileTransparency}
				onchange={(on) => app.updateConfig('transparency', { regFileTransparency: on })}
			/>
		</span>
		<Popover label="Start values">
			<div class="registers">
				{#each registers as reg (reg)}
					<label>
						<span>{app.simulation?.registerNames.get(reg) ?? reg}</span>
						<NumberField
							label="Start value of {reg}"
							min={MIN_VALUE}
							max={MAX_VALUE}
							value={app.config.initialRegisters[reg] ??
								app.simulation?.result.start[reg] ??
								0}
							onchange={(value) =>
								app.updateConfig(`start ${reg}`, {
									initialRegisters: {
										...app.config.initialRegisters,
										[reg]: value
									}
								})}
						/>
					</label>
				{:else}
					<p>The program uses no registers yet.</p>
				{/each}
			</div>
		</Popover>
	</div>

	<Popover label="More">
		<div class="more">
			<span>Cycles to divide</span>
			<NumberField
				steps
				min={1}
				max={MAX_LATENCY}
				label="DIV cycles"
				value={app.config.latencies.div}
				onchange={(div) =>
					app.updateConfig('div', { latencies: { ...app.config.latencies, div } })}
			/>

			<span>Branches are decided in</span>
			<Choice
				label="Stage where branches are decided"
				value={app.config.branchStage}
				options={[
					{ value: 'decode', label: 'Decode' },
					{ value: 'execute', label: 'Execute' },
					{ value: 'memory', label: 'Memory' }
				]}
				onchange={(branchStage) => app.updateConfig('branch-stage', { branchStage })}
			/>

			<span>What waits in fetch is drawn</span>
			<Choice
				label="Where to draw what waits in fetch"
				value={app.config.fetchWaits}
				options={[
					{ value: 'after', label: 'F ** D' },
					{ value: 'before', label: '** F D' }
				]}
				onchange={(fetchWaits) => app.updateConfig('fetch-waits', { fetchWaits })}
			/>
		</div>
	</Popover>
</div>

<style>
	.config {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.5rem;
		align-items: center;
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--border-color);
	}

	.group {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem 0.75rem;
		align-items: center;
	}

	h2 {
		font-size: 0.75rem;
		font-weight: 400;
		color: var(--text-tertiary);
	}

	.item {
		display: inline-flex;
		gap: 0.375rem;
		align-items: center;
		font-size: 0.75rem;
	}

	.registers {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
		gap: 0.375rem 1rem;
		width: min(17.5rem, 90vw);
		padding: 0.75rem;
	}

	.registers label {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-family: var(--font-mono);
		font-size: 0.75rem;
	}

	.more {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 0.5rem 1rem;
		align-items: center;
		justify-items: start;
		padding: 0.75rem;
		font-size: 0.75rem;
	}

	.registers p {
		grid-column: 1 / -1;
		font-size: 0.75rem;
		color: var(--text-secondary);
	}
</style>
