<script lang="ts">
	import { getAppState } from '$lib/stores.svelte';
	import { getView } from '$lib/view.svelte';

	let { onLeave }: { onLeave: () => void } = $props();

	const app = getAppState();
	const view = getView();

	let textarea: HTMLTextAreaElement;

	function handleInput() {
		app.code = textarea.value;
		view.clear();
		followCaret();
	}

	function followCaret() {
		const before = textarea.value.slice(0, textarea.selectionStart);
		view.caretLine = before.split('\n').length;
	}

	function handleKeyDown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			onLeave();
		} else if (e.key === 'Tab') {
			// Tab inserts spaces instead of changing focus
			e.preventDefault();
			const { selectionStart: start, selectionEnd: end } = textarea;
			textarea.setRangeText('    ', start, end, 'end');
			handleInput();
		}
	}
</script>

<div class="editor">
	<textarea
		bind:this={textarea}
		value={app.code}
		oninput={handleInput}
		onkeydown={handleKeyDown}
		onkeyup={followCaret}
		onclick={followCaret}
		onblur={() => (view.caretLine = null)}
		spellcheck="false"
		aria-label="Program"
		placeholder="ADDI $1, $0, 10"
	></textarea>

	{#if app.errors.length > 0}
		<ul class="errors" aria-label="Errors">
			{#each app.errors as error (`${error.line}:${error.from}`)}
				<li><span class="line">{error.line}</span>{error.message}</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.editor {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background: var(--bg-primary);
	}

	textarea {
		flex: 1;
		min-height: 0;
		padding: 0.5rem 0.75rem;
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		line-height: 1.6;
		color: var(--text-primary);
		resize: none;
		background: none;
		border: none;
		outline: none;
	}

	textarea::placeholder {
		color: var(--text-tertiary);
	}

	.errors {
		flex-shrink: 0;
		max-height: 30%;
		margin: 0;
		padding: 0.25rem 0;
		overflow-y: auto;
		list-style: none;
		background: var(--error-bg);
		border-top: 1px solid var(--error-border);
	}

	.errors li {
		display: flex;
		gap: 0.5rem;
		padding: 0.25rem 0.75rem;
		font-size: 0.75rem;
		line-height: 1.4;
		color: var(--error-text);
	}

	.errors .line {
		min-width: 1.5rem;
		font-family: var(--font-mono);
		text-align: right;
		opacity: 0.8;
	}
</style>
