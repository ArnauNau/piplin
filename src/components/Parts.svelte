<script lang="ts">
	import type { Part } from '$lib/explain';
	import { getAppState } from '$lib/stores.svelte';

	let { parts }: { parts: Part[] } = $props();

	const app = getAppState();
</script>

{#each parts as part, i (i)}{#if typeof part === 'string'}{part}{:else if 'reg' in part}<code
			class="reg">{app.simulation?.registerNames.get(part.reg) ?? part.reg}</code
		>{:else}<code>{part.code}</code>{/if}{/each}

<style>
	code {
		font-size: 0.95em;
	}

	.reg {
		font-weight: 600;
	}
</style>
