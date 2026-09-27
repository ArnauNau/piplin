<script lang="ts">
	// The settings in words, for phones, where they can be read but not changed.
	import { getAppState } from '$lib/stores.svelte';

	const app = getAppState();

	const summary = $derived.by(() => {
		const {
			latencies,
			forwarding,
			branchPredictor,
			predictorInitial,
			regFileTransparency,
			branchStage
		} = app.config;
		const paths = [forwarding.exToEx && 'EX→EX', forwarding.memToEx && 'MEM→EX'].filter(
			Boolean
		);
		const prediction = predictorInitial === 'taken' ? 'taken' : 'not taken';
		return [
			`ALU ${latencies.alu}, MUL ${latencies.mul}, DIV ${latencies.div}, MEM ${latencies.mem} cycles`,
			paths.length > 0 ? `forwarding ${paths.join(' and ')}` : 'no forwarding',
			branchPredictor === 'none'
				? `branches assumed ${prediction}`
				: `${branchPredictor.replace('bit', '-bit')} predictor, starting at ${prediction}`,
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
