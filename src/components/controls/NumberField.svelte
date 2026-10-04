<script lang="ts">
	let {
		value,
		min = Number.MIN_SAFE_INTEGER,
		max = Number.MAX_SAFE_INTEGER,
		label,
		steps = false,
		onchange
	}: {
		value: number;
		min?: number;
		max?: number;
		label: string;
		steps?: boolean; // shows − and + buttons
		onchange: (value: number) => void;
	} = $props();

	// What is being typed, which may be empty or unfinished. The last valid value stays in use.
	let draft = $state<string | null>(null);

	const valid = $derived(draft === null || parse(draft) !== null);

	function parse(text: string): number | null {
		if (!/^\s*-?\d+\s*$/.test(text)) return null;
		const n = Number(text);
		return n >= min && n <= max ? n : null;
	}

	function type(text: string) {
		draft = text;
		const n = parse(text);
		if (n !== null && n !== value) onchange(n);
	}

	function step(by: number) {
		draft = null;
		const n = Math.min(max, Math.max(min, value + by));
		if (n !== value) onchange(n);
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			event.preventDefault();
			step(event.key === 'ArrowUp' ? 1 : -1);
		} else if (event.key === 'Enter' || event.key === 'Escape') {
			(event.currentTarget as HTMLInputElement).blur();
		}
	}
</script>

<span class={['field', { invalid: !valid }]}>
	{#if steps}
		<button
			type="button"
			tabindex="-1"
			aria-label="Less: {label}"
			disabled={value <= min}
			onclick={() => step(-1)}>−</button
		>
	{/if}
	<input
		type="text"
		inputmode="numeric"
		autocomplete="off"
		aria-label={label}
		aria-invalid={!valid}
		value={draft ?? value}
		oninput={(e) => type(e.currentTarget.value)}
		onfocus={(e) => e.currentTarget.select()}
		onblur={() => (draft = null)}
		{onkeydown}
	/>
	{#if steps}
		<button
			type="button"
			tabindex="-1"
			aria-label="More: {label}"
			disabled={value >= max}
			onclick={() => step(1)}>+</button
		>
	{/if}
</span>

<style>
	.field {
		display: inline-flex;
		height: 1.625rem;
		overflow: hidden;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 2px;
	}

	.field:hover {
		border-color: var(--border-strong);
	}

	.field:focus-within {
		border-color: var(--accent-color);
	}

	.field.invalid {
		border-color: var(--error-color);
	}

	input {
		width: 3.5rem;
		padding: 0 0.375rem;
		font-family: var(--font-mono);
		font-size: 0.75rem;
		text-align: right;
		color: var(--text-primary);
		background: none;
		border: none;
		outline: none;
	}

	button {
		width: 1.25rem;
		padding: 0;
		font-size: 0.875rem;
		line-height: 1;
		color: var(--text-secondary);
		background: none;
		border: none;
	}

	button + input {
		width: 1.5rem;
		padding: 0;
		text-align: center;
	}

	button:hover:not(:disabled) {
		color: var(--text-primary);
		background: var(--bg-tertiary);
	}

	button:disabled {
		cursor: default;
		opacity: 0.35;
	}

	@media (pointer: coarse) {
		.field {
			height: 2.25rem;
		}

		button {
			width: 2.25rem;
		}
	}
</style>
