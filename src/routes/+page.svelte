<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { getAppState } from '$lib/stores.svelte';
	import { fromHash, toHash } from '$lib/share';
	import { storage } from '$lib/storage';
	import { loadSimulator } from '$lib/engine/mips';
	import wasm from '$lib/engine/mips.wasm?url';
	import type { PageProps } from './$types';
	import TopBar from '../components/TopBar.svelte';
	import InstructionEditor from '../components/InstructionEditor.svelte';
	import ConfigBar from '../components/ConfigBar.svelte';
	import ConfigSummary from '../components/ConfigSummary.svelte';
	import Results from '../components/Results.svelte';
	import PipelineGrid from '../components/PipelineGrid.svelte';
	import RegisterStrip from '../components/RegisterStrip.svelte';
	import Console from '../components/Console.svelte';
	import StatusBar from '../components/StatusBar.svelte';
	import HelpDialog from '../components/HelpDialog.svelte';
	import DocsPanel from '../components/DocsPanel.svelte';
	import EdgeStrip from '../components/controls/EdgeStrip.svelte';
	import Resizer from '../components/controls/Resizer.svelte';

	const EDITOR = { usual: 340, min: 220, max: 720 };
	const DOCS = { usual: 360, min: 280, max: 640 };

	let { data }: PageProps = $props();

	const app = getAppState();
	app.begin(untrack(() => data.run));

	// Phones are for looking at programs, so the editor isn't even loaded there.
	// The same condition is in the styles of this page.
	const phone = new MediaQuery('(max-width: 600px), (max-height: 480px) and (pointer: coarse)');

	let grid: PipelineGrid;
	let help: HelpDialog;

	let editorOpen = $state(true);
	let editorWidth = $state(EDITOR.usual);
	let docsOpen = $state(false);
	let docsWidth = $state(DOCS.usual);

	const saveLayout = () => storage.saveLayout({ editorOpen, editorWidth, docsOpen, docsWidth });

	function loadLayout() {
		const saved = storage.loadLayout();
		const width = (value: unknown, { usual, min, max }: typeof EDITOR) =>
			typeof value === 'number' && value >= min && value <= max ? value : usual;
		editorOpen = saved?.editorOpen !== false;
		editorWidth = width(saved?.editorWidth, EDITOR);
		docsOpen = saved?.docsOpen === true;
		docsWidth = width(saved?.docsWidth, DOCS);
	}

	onMount(() => {
		loadLayout();
		app.restore();
		openLink();
		app.onEdit(() => {
			// The link no longer describes what is on the page
			if (location.hash) replaceState(resolve('/'), {});
		});
		loadSimulator(fetch(wasm))
			.then(app.connect, app.failToConnect)
			.then(tick)
			.then(() => document.documentElement.classList.remove('restoring'));
	});

	function openLink() {
		const shared = fromHash(location.hash);
		if (shared) app.openShared(shared);
	}

	async function share(): Promise<boolean> {
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- it is resolved, with a hash after it
		replaceState(resolve('/') + toHash({ code: app.code, config: app.config }), {});
		try {
			await navigator.clipboard.writeText(location.href);
			return true;
		} catch {
			return false;
		}
	}

	function toggleEditor() {
		editorOpen = !editorOpen;
		saveLayout();
	}

	function toggleDocs() {
		docsOpen = !docsOpen;
		saveLayout();
	}
</script>

<svelte:window onhashchange={openLink} onpagehide={() => app.flush()} />
<svelte:document onvisibilitychange={() => document.hidden && app.flush()} />

<svelte:head>
	<link rel="preload" href={wasm} as="fetch" type="application/wasm" crossorigin="anonymous" />
	<title>Piplin: MIPS pipeline visualizer</title>
	<meta
		name="description"
		content="Write MIPS assembly and see how it goes through a five-stage pipeline, with every stall, forward and wrong branch guess explained."
	/>
</svelte:head>

<div class="app">
	<TopBar onShare={share} onHelp={() => help.open()} />

	{#if app.sharedNotice}
		<div class="notice" role="status">
			<span>You're viewing a shared program. Yours is still saved.</span>
			<button onclick={() => app.restorePrevious()}>Back to mine</button>
			<button onclick={() => app.dismissSharedNotice()}>Hide</button>
		</div>
	{/if}

	<main>
		<div class="work">
			{#if !phone.current}
				<EdgeStrip side="left" label="Editor" open={editorOpen} onclick={toggleEditor} />
				{#if editorOpen}
					<div class="editor" style="--width: {editorWidth}px">
						<InstructionEditor onLeave={() => grid.focus()} />
						<Resizer
							edge="right"
							label="Editor width"
							{...EDITOR}
							width={editorWidth}
							onresize={(width) => (editorWidth = width)}
							ondone={saveLayout}
						/>
					</div>
				{/if}
			{/if}

			<div class="pipeline">
				{#if phone.current}
					<ConfigSummary />
				{:else}
					<ConfigBar />
				{/if}
				<Results />
				<PipelineGrid bind:this={grid} />
				<Console />
				<RegisterStrip />
			</div>
		</div>

		{#if !phone.current}
			{#if docsOpen}
				<aside class="docs" style="--width: {docsWidth}px" aria-label="Docs">
					<DocsPanel />
					<Resizer
						edge="left"
						label="Docs width"
						{...DOCS}
						width={docsWidth}
						onresize={(width) => (docsWidth = width)}
						ondone={saveLayout}
					/>
				</aside>
			{/if}
			<EdgeStrip side="right" label="Docs" open={docsOpen} onclick={toggleDocs} />
		{/if}
	</main>

	<StatusBar />
</div>

<HelpDialog bind:this={help} />

<style>
	.app {
		display: flex;
		flex-direction: column;
		height: 100vh;
		height: 100dvh;
	}

	main {
		position: relative;
		display: flex;
		flex: 1;
		min-height: 0;
	}

	.work {
		display: flex;
		flex: 1;
		min-width: 0;
	}

	/* Panels give up width before the grid gets too small to be useful */
	.editor {
		position: relative;
		flex: 0 1 var(--width);
		min-width: 13.75rem;
	}

	.docs {
		position: relative;
		flex: 0 0 min(var(--width), 40%);
		min-width: 0;
	}

	.pipeline {
		display: flex;
		flex: 1 1 0;
		flex-direction: column;
		min-width: 22rem;
	}

	.notice {
		display: flex;
		flex-shrink: 0;
		gap: 0.75rem;
		align-items: center;
		padding: 0.375rem 0.75rem;
		font-size: 0.8125rem;
		background: var(--row-highlight);
		border-bottom: 1px solid var(--border-color);
	}

	.notice button {
		padding: 0.125rem 0.25rem;
		font-size: 0.8125rem;
		color: var(--accent-light);
		background: none;
		border: none;
	}

	.notice button:hover {
		text-decoration: underline;
	}

	/* No room for three columns: the docs go over the grid */
	@media (max-width: 1200px) {
		.docs {
			position: absolute;
			top: 0;
			right: 1.5rem;
			bottom: 0;
			z-index: 12;
			width: min(var(--width), 100% - 4rem);
			box-shadow: 0 0 24px rgba(0, 0, 0, 0.35);
		}
	}

	@media (max-width: 1200px) and (pointer: coarse) {
		.docs {
			right: 2.25rem;
		}
	}

	@media (max-width: 900px) {
		.work {
			flex-direction: column;
		}

		.work :global(button.left) {
			order: 1;
		}

		.editor {
			flex: 0 0 32%;
			min-height: 9rem;
			border-bottom: 1px solid var(--border-color);
		}

		.editor :global([role='separator']) {
			display: none;
		}

		.pipeline {
			order: 2;
			min-width: 0;
			min-height: 0;
		}
	}

	/* Phones. Hidden here too because the page arrives before the script that removes them */
	@media (max-width: 600px), (max-height: 480px) and (pointer: coarse) {
		.editor,
		.docs,
		main :global(button.left),
		main :global(button.right) {
			display: none;
		}
	}
</style>
