<script lang="ts">
	// The settings in words, for phones, where they can be read but not changed.
	import { getAppState } from '$lib/stores.svelte';

	const app = getAppState();

	const summary = $derived.by(() => {
		const { latencies, forwarding, branchPredictor, regFileTransparency, branchStage } =
			app.config;
		const paths = [forwarding.exToEx && 'EX→EX', forwarding.memToEx && 'MEM→EX'].filter(
			Boolean
		);
		const predictors = { none: 'no', taken: 'always-taken', '1bit': '1-bit', '2bit': '2-bit' };
		return [
			`ALU ${latencies.alu}, MUL ${latencies.mul}, MEM ${latencies.mem} cycles`,
			paths.length > 0 ? `forwarding ${paths.join(' and ')}` : 'no forwarding',
			`${predictors[branchPredictor]} branch prediction`,
			...(regFileTransparency ? ['same-cycle register read'] : []),
			...(branchStage === 'execute' ? [] : [`branches decided in ${branchStage}`])
		].join(' · ');
	});
</script>

<p>{summary}. To edit, open this on a bigger screen.</p>

<style>
	p {
		padding: 0.5rem 0.75rem;
		font-size: 0.75rem;
		line-height: 1.4;
		color: var(--text-secondary);
		border-bottom: 1px solid var(--border-color);
	}
</style>
