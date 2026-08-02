<script lang="ts">
	import TopBar from '../components/TopBar.svelte';
	import InstructionEditor from '../components/InstructionEditor.svelte';
	import ConfigBar from '../components/ConfigBar.svelte';
	import Results from '../components/Results.svelte';
	import PipelineGrid from '../components/PipelineGrid.svelte';
	import RegisterStrip from '../components/RegisterStrip.svelte';
	import StatusBar from '../components/StatusBar.svelte';
	import HelpDialog from '../components/HelpDialog.svelte';
	import EdgeStrip from '../components/controls/EdgeStrip.svelte';
	import Resizer from '../components/controls/Resizer.svelte';

	const EDITOR = { usual: 340, min: 220, max: 720 };

	let grid: PipelineGrid;
	let help: HelpDialog;

	let editorOpen = $state(true);
	let editorWidth = $state(EDITOR.usual);

	function toggleEditor() {
		editorOpen = !editorOpen;
	}
</script>

<svelte:head>
	<title>Piplin: MIPS pipeline visualizer</title>
	<meta
		name="description"
		content="Write MIPS assembly and see how it goes through a five-stage pipeline, with every stall, forward and wrong branch guess explained."
	/>
</svelte:head>

<div class="app">
	<TopBar onHelp={() => help.open()} />

	<main>
		<div class="work">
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
					/>
				</div>
			{/if}

			<div class="pipeline">
				<ConfigBar />
				<Results />
				<PipelineGrid bind:this={grid} />
				<RegisterStrip />
			</div>
		</div>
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

	/* Gives up width before the grid gets too small to be useful */
	.editor {
		position: relative;
		flex: 0 1 var(--width);
		min-width: 13.75rem;
	}

	.pipeline {
		display: flex;
		flex: 1 1 0;
		flex-direction: column;
		min-width: 22rem;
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
</style>
