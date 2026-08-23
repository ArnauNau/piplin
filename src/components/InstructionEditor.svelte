<script lang="ts">
	import { onMount } from 'svelte';
	import { getAppState } from '$lib/stores.svelte';
	import { getView } from '$lib/view.svelte';
	import { registerEditor } from '$lib/editor-bridge';
	import { instructionDocs } from '$lib/instructionData';
	import { commentStart } from '$lib/parser';
	import type { Editor } from './editor/create';
	import type { ParseError } from '$lib/types';

	let { onLeave }: { onLeave: () => void } = $props();

	// How long a line may stay half written before it is marked as wrong
	const PATIENCE = 600;

	const app = getAppState();
	const view = getView();

	let host: HTMLElement;
	let editor = $state.raw<Editor | null>(null);
	let shownErrors = $state.raw<ParseError[]>([]);

	onMount(() => {
		let gone = false;
		import('./editor/create').then(({ createEditor }) => {
			if (gone) return;
			editor = createEditor({
				parent: host,
				code: app.code,
				onChange: (code) => {
					app.code = code;
					view.clear();
				},
				onCaretLine: (line) => (view.caretLine = line),
				onLeave
			});
			registerEditor(editor.goToLine);
		});
		return () => {
			gone = true;
			registerEditor(null);
			view.caretLine = null;
			editor?.destroy();
		};
	});

	// The text can also change from outside: an example, a link, a restored program
	$effect(() => {
		editor?.setCode(app.code);
	});

	// Errors go away at once and appear only after a pause, so that typing isn't scolded
	$effect(() => {
		const { errors } = app;
		if (errors.length === 0) {
			shownErrors = errors;
			return;
		}
		const timer = setTimeout(() => (shownErrors = errors), PATIENCE);
		return () => clearTimeout(timer);
	});

	const activeLine = $derived.by(() => {
		const row = view.spot?.row;
		if (row === null || row === undefined || app.errors.length > 0) return null;
		return app.simulation?.instructions[row]?.line ?? null;
	});

	$effect(() => {
		editor?.setMarks({ errors: shownErrors, activeLine });
	});

	// Reminds how to write the instruction under the caret
	const hint = $derived.by(() => {
		if (view.caretLine === null) return null;
		const line = app.code.split('\n')[view.caretLine - 1] ?? '';
		const opcode = line
			.slice(0, commentStart(line))
			.replace(/^(\s*[\w.]+\s*:)+/, '')
			.trim()
			.split(/[\s,]/)[0];
		return instructionDocs[opcode.toUpperCase()] ?? null;
	});

	// The docs follow what is being written
	$effect(() => {
		if (hint) view.learn(hint.name, view.caretRow);
	});
</script>

<div class="editor">
	<div class="host" bind:this={host}>
		{#if !editor}
			<pre class="placeholder" aria-hidden="true">{app.code}</pre>
		{/if}
	</div>

	{#if shownErrors.length > 0}
		<ul class="errors" aria-label="Errors">
			{#each shownErrors as error (`${error.line}:${error.from}`)}
				<li>
					<button onclick={() => editor?.goToLine(error.line)}>
						<span class="line">{error.line}</span>
						<span>{error.message}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	<div class="hint">
		{#if hint}
			<code>{hint.format}</code>
			{#if hint.operation}<code class="operation">{hint.operation}</code>{/if}
		{/if}
	</div>
</div>

<style>
	.editor {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background: var(--bg-primary);
	}

	.host {
		flex: 1;
		min-height: 0;
		overflow: hidden;
	}

	/* Same place and size as the text in the editor, which loads a moment later */
	.placeholder {
		margin: 0;
		padding: 0.5rem 0.75rem 0.5rem 2.75rem;
		font-size: 0.8125rem;
		line-height: 1.6;
		white-space: pre-wrap;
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

	.errors button {
		display: flex;
		gap: 0.5rem;
		width: 100%;
		padding: 0.25rem 0.75rem;
		font-size: 0.75rem;
		line-height: 1.4;
		text-align: left;
		color: var(--error-text);
		background: none;
		border: none;
	}

	.errors button:hover {
		background: var(--error-bg);
	}

	.errors .line {
		min-width: 1.5rem;
		font-family: var(--font-mono);
		text-align: right;
		opacity: 0.8;
	}

	.hint {
		display: flex;
		flex-shrink: 0;
		flex-wrap: wrap;
		gap: 0 1rem;
		align-items: center;
		min-height: 1.875rem;
		padding: 0.25rem 0.75rem;
		font-size: 0.6875rem;
		color: var(--text-primary);
		border-top: 1px solid var(--border-color);
	}

	.operation {
		color: var(--text-tertiary);
	}
</style>
