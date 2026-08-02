<script lang="ts">
	// Opens and closes the panel at one edge of the window. It never moves, open or closed.
	let {
		side,
		label,
		open,
		onclick
	}: { side: 'left' | 'right'; label: string; open: boolean; onclick: () => void } = $props();
</script>

<button
	type="button"
	class={[side, { open }]}
	aria-expanded={open}
	aria-label="{open ? 'Hide' : 'Show'} {label.toLowerCase()}"
	{onclick}
>
	<svg viewBox="0 0 6 10" width="6" height="10" aria-hidden="true"><path d="M1 1l4 4-4 4" /></svg>
	<span>{label}</span>
</button>

<style>
	button {
		display: flex;
		flex-shrink: 0;
		flex-direction: column;
		gap: 0.5rem;
		align-items: center;
		justify-content: center;
		width: 1.5rem;
		padding: 0;
		font-size: 0.6875rem;
		color: var(--text-secondary);
		background: var(--bg-secondary);
		border: 0 solid var(--border-color);
	}

	button:hover {
		color: var(--text-primary);
		background: var(--bg-tertiary);
	}

	button:focus-visible {
		outline-offset: -2px;
	}

	.left {
		border-right-width: 1px;
	}

	.right {
		border-left-width: 1px;
	}

	span {
		writing-mode: vertical-rl;
	}

	.left span {
		transform: rotate(180deg);
	}

	svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
	}

	/* The arrow points where the edge of the panel will go */
	.left.open svg,
	.right:not(.open) svg {
		transform: rotate(180deg);
	}

	@media (pointer: coarse) {
		button {
			width: 2.25rem;
		}
	}

	/* The editor is above the grid here, so its strip lies between them */
	@media (max-width: 900px) {
		.left {
			flex-direction: row;
			width: 100%;
			height: 1.5rem;
			border-right-width: 0;
			border-bottom-width: 1px;
		}

		.left span {
			writing-mode: horizontal-tb;
			transform: none;
		}

		.left svg {
			transform: rotate(90deg);
		}

		.left.open svg {
			transform: rotate(-90deg);
		}
	}

	@media (max-width: 900px) and (pointer: coarse) {
		.left {
			height: 2.25rem;
		}
	}
</style>
