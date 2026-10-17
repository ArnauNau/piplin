<script lang="ts">
	import { onMount } from 'svelte';
	import { getAppState } from '$lib/stores.svelte';
	import { getView } from '$lib/view.svelte';
	import { registerEditor } from '$lib/editor-bridge';
	import { directives, instructionDocs } from '$lib/instructionData';
	import { splitLine } from '$lib/source';
	import type { Editor } from './editor/create';
	import type { Remark } from '$lib/types';

	let { onLeave }: { onLeave: () => void } = $props();

	// How long a line may stay half written before it is marked as wrong
	const PATIENCE = 600;

	const app = getAppState();
	const view = getView();

	let host: HTMLElement;
	let editor = $state.raw<Editor | null>(null);
	let shownErrors = $state.raw<Remark[]>([]);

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

	// About a program that works, so they give way to errors
	const warnings = $derived(app.errors.length > 0 ? [] : (app.simulation?.remarks ?? []));

	const activeLine = $derived.by(() => {
		const row = view.spot?.row;
		if (row === null || row === undefined || app.errors.length > 0) return null;
		return app.simulation?.instructions[row]?.line ?? null;
	});

	$effect(() => {
		editor?.setMarks({ errors: shownErrors, warnings, activeLine });
	});

	// Reminds how to write the instruction under the caret
	const hint = $derived.by(() => {
		if (view.caretLine === null) return null;
		const { opcode } = splitLine(app.code.split('\n')[view.caretLine - 1] ?? '');
		if (!opcode) return null;
		return (
			instructionDocs[opcode.text.toUpperCase()] ??
			directives.find(({ name }) => name === opcode.text.toLowerCase()) ??
			null
		);
	});

	// The docs follow what is being written
	$effect(() => {
		if (hint) view.learn(hint.name, view.caretRow);
	});
</script>

{#snippet remarks(list: Remark[], label: string)}
	{#if list.length > 0}
		<ul class={['remarks', { errors: label === 'Errors' }]} aria-label={label}>
			{#each list as { line, from, message } (`${line}:${from}`)}
				<li>
					<button onclick={() => editor?.goToLine(line)}>
						<span class="line">{line}</span>
						<span>{message}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

<div class="editor">
	<div class="host" bind:this={host}>
		{#if !editor}
			<pre class="placeholder" aria-hidden="true">{app.code}</pre>
		{/if}
	</div>

	{@render remarks(shownErrors, 'Errors')}
	{@render remarks(warnings, 'Warnings')}

	<div class="hint">
		{#if hint}
			<code>{hint.format}</code>
			{#if 'operation' in hint && hint.operation}<code class="operation"
					>{hint.operation}</code
				>{/if}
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
		padding: 0.5rem 0.75rem 0.5rem 2.125rem;
		font-size: 0.8125rem;
		line-height: 1.6;
		white-space: pre-wrap;
	}

	.remarks {
		flex-shrink: 0;
		max-height: 30%;
		margin: 0;
		padding: 0.25rem 0;
		overflow-y: auto;
		list-style: none;
		border-top: 1px solid var(--border-color);
	}

	.errors {
		background: var(--error-bg);
		border-color: var(--error-border);
	}

	/* Its two columns are the ones of the editor */
	.remarks button {
		display: flex;
		gap: 0.75rem;
		align-items: baseline;
		width: 100%;
		padding: 0.25rem 0.75rem 0.25rem 0.5rem;
		font-size: 0.75rem;
		line-height: 1.4;
		text-align: left;
		color: var(--worse);
		background: none;
		border: none;
	}

	.errors button {
		color: var(--error-text);
	}

	.remarks button:hover {
		background: var(--row-highlight);
	}

	.errors button:hover {
		background: var(--error-bg);
	}

	.remarks .line {
		min-width: 0.875rem;
		font-family: var(--font-mono);
		font-size: 0.6875rem;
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
