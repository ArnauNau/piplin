<script lang="ts">
	// What the program prints and reads. It is only there for programs that ask the system for it.
	import { getAppState } from '$lib/stores.svelte';
	import { getView } from '$lib/view.svelte';

	const app = getAppState();
	const view = getView();

	const result = $derived(app.simulation?.result);
	const cycle = $derived(view.spot?.cycle ?? Infinity);

	// All of it is always there, and what has not been printed yet is dimmed, so nothing moves
	const printed = $derived(result?.output.filter((o) => o.cycle <= cycle) ?? []);
	const pending = $derived(result?.output.filter((o) => o.cycle > cycle) ?? []);
	const join = (output: { text: string }[]) => output.map(({ text }) => text).join('');

	const reads = $derived(result?.status.kind === 'needs_input' || result?.readsInput);
</script>

{#if result && (result.output.length > 0 || reads)}
	<section aria-label="Console">
		{#if result.output.length > 0}
			<h2>Prints</h2>
			<pre>{join(printed)}<span class="pending">{join(pending)}</span></pre>
		{/if}
		{#if reads}
			<label>
				<span class="title">Reads</span>
				<textarea
					rows={Math.min(3, app.config.input.split('\n').length)}
					value={app.config.input}
					placeholder="One value per line"
					spellcheck="false"
					oninput={(e) => app.setInput(e.currentTarget.value)}
				></textarea>
			</label>
		{/if}
	</section>
{/if}

<style>
	section {
		display: flex;
		flex-shrink: 0;
		gap: 0.75rem;
		align-items: baseline;
		max-height: 8rem;
		padding: 0.5rem 0.75rem;
		overflow-y: auto;
		border-top: 1px solid var(--border-color);
	}

	h2,
	.title {
		flex-shrink: 0;
		min-width: 6.25rem;
		font-size: 0.75rem;
		font-weight: 400;
		color: var(--text-secondary);
	}

	pre {
		flex: 1;
		margin: 0;
		font-size: 0.75rem;
		line-height: 1.5;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}

	.pending {
		opacity: 0.35;
	}

	label {
		display: flex;
		flex: 1;
		gap: 0.75rem;
		align-items: baseline;
	}

	pre + label .title {
		min-width: 0;
	}

	textarea {
		flex: 1;
		max-width: 24rem;
		padding: 0.25rem 0.375rem;
		font-family: var(--font-mono);
		font-size: 0.75rem;
		line-height: 1.5;
		color: var(--text-primary);
		resize: none;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 2px;
		outline: none;
	}

	textarea:focus {
		border-color: var(--accent-color);
	}

	textarea::placeholder {
		color: var(--text-tertiary);
	}
</style>
