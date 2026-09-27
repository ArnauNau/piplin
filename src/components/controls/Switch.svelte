<script lang="ts">
	let {
		checked,
		label,
		hideLabel = false,
		onchange
	}: {
		checked: boolean;
		label: string;
		hideLabel?: boolean; // when there is a text next to it that says the same
		onchange: (checked: boolean) => void;
	} = $props();
</script>

<button
	type="button"
	role="switch"
	aria-checked={checked}
	aria-label={hideLabel ? label : undefined}
	onclick={() => onchange(!checked)}
>
	<span class="track"></span>
	{hideLabel ? '' : label}
</button>

<style>
	button {
		display: inline-flex;
		gap: 0.375rem;
		align-items: center;
		height: 1.625rem;
		padding: 0;
		font-size: 0.75rem;
		color: var(--text-primary);
		white-space: nowrap;
		background: none;
		border: none;
		border-radius: 2px;
	}

	.track {
		position: relative;
		width: 28px;
		height: 16px;
		background: var(--bg-primary);
		border: 1px solid var(--border-strong);
		border-radius: 2px;
		transition: background 0.1s ease;
	}

	.track::after {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 10px;
		height: 10px;
		content: '';
		background: var(--text-tertiary);
		border-radius: 1px;
		transition: transform 0.1s ease;
	}

	button:hover .track {
		border-color: var(--text-tertiary);
	}

	button[aria-checked='true'] .track {
		background: var(--accent-fill);
		border-color: var(--accent-fill);
	}

	button[aria-checked='true'] .track::after {
		background: white;
		transform: translateX(12px);
	}

	@media (pointer: coarse) {
		button {
			height: 2.25rem;
		}
	}
</style>
