<script lang="ts">
	import { getAppState } from '$lib/stores.svelte';
	import { EXAMPLES } from '$lib/examples';
	import { commentStart } from '$lib/source';
	import ConfigBar from './ConfigBar.svelte';
	import Popover from './controls/Popover.svelte';

	let {
		showsSettings,
		onShare,
		onHelp
	}: {
		showsSettings: boolean;
		onShare: () => Promise<boolean>; // whether the link could be copied
		onHelp: () => void;
	} = $props();

	const app = getAppState();

	let shareText = $state('Share');
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function share() {
		shareText = (await onShare()) ? 'Link copied' : 'Copy it from the address bar';
		clearTimeout(timer);
		timer = setTimeout(() => (shareText = 'Share'), 2000);
	}

	const previousStart = $derived(
		app.previous?.code
			.split('\n')
			.map((line) => line.slice(0, commentStart(line)).trim())
			.find((line) => line !== '') ?? ''
	);
</script>

<header>
	<h1>
		<svg viewBox="0 0 24 18" width="24" height="18" aria-hidden="true">
			<path fill="var(--stage-fetch)" d="M0 0h7v5H0zM8.5 6.5h7v5h-7zM17 13h7v5h-7z" />
			<path fill="var(--stage-decode)" d="M8.5 0h7v5h-7zM17 6.5h7v5h-7z" />
			<path fill="var(--stage-execute)" d="M17 0h7v5h-7z" />
		</svg>
		Piplin
	</h1>

	<Popover label="Examples">
		{#snippet children(close)}
			<ul>
				{#if app.previous}
					<li class="own">
						<button
							onclick={() => {
								app.restorePrevious();
								close();
							}}
						>
							<span>Your previous program</span>
							<code class="about">{previousStart}</code>
						</button>
					</li>
				{/if}
				{#each EXAMPLES as example (example.id)}
					<li>
						<button
							aria-current={app.code === example.code}
							onclick={() => {
								app.loadExample(example.code);
								close();
							}}
						>
							<span>{example.name}</span>
							<span class="about">{example.about}</span>
						</button>
					</li>
				{/each}
			</ul>
		{/snippet}
	</Popover>

	{#if showsSettings}<ConfigBar />{/if}

	<div class="right">
		<button onclick={share} aria-live="polite">{shareText}</button>
		<button onclick={onHelp}>Help</button>
	</div>
</header>

<style>
	header {
		display: flex;
		flex-shrink: 0;
		flex-wrap: wrap;
		gap: 0.4375rem 0.5rem;
		align-items: center;
		padding: 0.4375rem 0.75rem;
		border-bottom: 1px solid var(--border-color);
	}

	h1 {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		margin-right: 0.5rem;
		font-size: 0.9375rem;
		font-weight: 600;
	}

	.right {
		display: flex;
		gap: 0.5rem;
		margin-left: auto;
	}

	.right button {
		height: 1.625rem;
		padding: 0 0.5rem;
		font-size: 0.75rem;
		color: var(--text-primary);
		white-space: nowrap;
		background: var(--bg-tertiary);
		border: 1px solid var(--border-color);
		border-radius: 2px;
	}

	.right button:hover {
		border-color: var(--border-strong);
	}

	/* One line for each, with names and descriptions in columns */
	ul {
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr);
		margin: 0;
		padding: 0.25rem 0;
		list-style: none;
	}

	li,
	li button {
		display: grid;
		grid-template-columns: subgrid;
		grid-column: 1 / -1;
	}

	li button {
		column-gap: 1.25rem;
		align-items: center;
		height: 1.625rem;
		padding: 0 0.75rem;
		font-size: 0.75rem;
		text-align: left;
		color: var(--text-primary);
		white-space: nowrap;
		background: none;
		border: none;
	}

	li button:focus-visible {
		outline-offset: -2px;
	}

	.about {
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--text-secondary);
	}

	li button:hover {
		background: var(--border-color);
	}

	li button[aria-current='true'],
	li button[aria-current='true'] .about {
		color: white;
		background: var(--accent-fill);
	}

	.own {
		padding-bottom: 0.25rem;
		margin-bottom: 0.25rem;
		border-bottom: 1px solid var(--border-color);
	}

	@media (pointer: coarse) {
		.right button,
		li button {
			height: 2.25rem;
		}
	}
</style>
