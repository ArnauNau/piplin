<script lang="ts">
	import type { Snippet } from 'svelte';

	let { label, children }: { label: string; children: Snippet<[close: () => void]> } = $props();

	const id = $props.id();
	const MARGIN = 8;

	let button: HTMLButtonElement;
	let panel: HTMLDivElement;
	let open = $state(false);
	let left = $state(0);
	let top = $state(0);

	function place() {
		const at = button.getBoundingClientRect();
		const width = panel.offsetWidth; // 0 until it opens
		left = Math.max(MARGIN, Math.min(at.left, window.innerWidth - width - MARGIN));
		top = at.bottom + 4;
	}

	// Placed before it shows, and again once its width is known
	function onbeforetoggle(event: ToggleEvent) {
		if (event.newState === 'open') place();
	}

	function ontoggle(event: ToggleEvent) {
		open = event.newState === 'open';
		if (open) place();
	}

	const close = () => panel.hidePopover();
</script>

<svelte:window onresize={() => open && place()} />

<button bind:this={button} type="button" class="opener" popovertarget={id} aria-expanded={open}>
	{label}
	<svg viewBox="0 0 8 5" width="8" height="5" aria-hidden="true"><path d="M0 0h8L4 5z" /></svg>
</button>

<div
	bind:this={panel}
	{id}
	popover="auto"
	class="panel"
	style="left: {left}px; top: {top}px; max-height: calc(100dvh - {top + MARGIN}px)"
	{onbeforetoggle}
	{ontoggle}
>
	{@render children(close)}
</div>

<style>
	.opener {
		display: inline-flex;
		gap: 0.375rem;
		align-items: center;
		height: 1.625rem;
		padding: 0 0.625rem;
		font-size: 0.75rem;
		color: var(--text-primary);
		white-space: nowrap;
		background: var(--bg-tertiary);
		border: 1px solid var(--border-color);
		border-radius: 2px;
	}

	.opener:hover,
	.opener[aria-expanded='true'] {
		border-color: var(--border-strong);
	}

	.opener svg {
		fill: var(--text-tertiary);
	}

	.panel {
		position: fixed;
		width: max-content;
		max-width: calc(100vw - 16px);
		margin: 0;
		padding: 0;
		overflow-y: auto;
		color: var(--text-primary);
		background: var(--bg-tertiary);
		border: 1px solid var(--border-strong);
		border-radius: 6px;
	}

	@media (pointer: coarse) {
		.opener {
			height: 2.25rem;
		}
	}
</style>
