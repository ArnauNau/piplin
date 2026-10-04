<script lang="ts" generics="T extends string">
	let {
		value,
		options,
		label,
		disabled = false,
		onchange
	}: {
		value: T;
		options: { value: T; label: string }[];
		label: string;
		disabled?: boolean;
		onchange: (value: T) => void;
	} = $props();

	const name = $props.id();

	// After a click, the arrow keys go back to stepping through the grid. Whoever got here with
	// the keyboard keeps them (their clicks have no detail).
	function letGo(event: MouseEvent) {
		if (event.detail > 0) (event.currentTarget as HTMLInputElement).blur();
	}
</script>

<span class={['choice', { disabled }]} role="radiogroup" aria-label={label}>
	{#each options as option (option.value)}
		<label>
			<input
				type="radio"
				{name}
				{disabled}
				value={option.value}
				checked={option.value === value}
				onchange={() => onchange(option.value)}
				onclick={letGo}
			/>
			<span>{option.label}</span>
		</label>
	{/each}
</span>

<style>
	.choice {
		display: inline-flex;
		height: 1.625rem;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 2px;
	}

	.choice:not(.disabled):hover {
		border-color: var(--border-strong);
	}

	.disabled {
		opacity: 0.4;
	}

	label {
		position: relative;
		display: flex;
		cursor: pointer;
	}

	.disabled label {
		cursor: default;
	}

	input {
		position: absolute;
		inset: 0;
		margin: 0;
		cursor: inherit;
		opacity: 0;
	}

	span > label > span {
		display: flex;
		align-items: center;
		padding: 0 0.4375rem;
		font-size: 0.75rem;
		color: var(--text-secondary);
		white-space: nowrap;
		border-radius: 1px;
	}

	label:hover input:not(:disabled) + span {
		color: var(--text-primary);
	}

	input:checked + span {
		color: white;
		background: var(--accent-fill);
	}

	label:hover input:checked:not(:disabled) + span {
		color: white;
	}

	.disabled input:checked + span {
		color: var(--text-primary);
		background: var(--border-strong);
	}

	input:focus-visible + span {
		outline: 2px solid var(--accent-color);
		outline-offset: 1px;
	}

	@media (pointer: coarse) {
		.choice {
			height: 2.25rem;
		}
	}
</style>
