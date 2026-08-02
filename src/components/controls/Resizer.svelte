<script lang="ts">
	// The edge of a panel that can be dragged. Goes inside the panel, which has to be positioned.
	let {
		edge,
		label,
		width,
		min,
		max,
		usual,
		onresize,
		ondone
	}: {
		edge: 'left' | 'right'; // the side of the panel it is on
		label: string;
		width: number;
		min: number;
		max: number;
		usual: number; // width it goes back to with a double click
		onresize: (width: number) => void;
		ondone?: () => void;
	} = $props();

	let resizing = $state(false);

	const set = (to: number) => onresize(Math.round(Math.max(min, Math.min(max, to))));

	function start(event: PointerEvent) {
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		resizing = true;
	}

	function move(event: PointerEvent) {
		const panel = (event.currentTarget as HTMLElement).parentElement;
		if (!resizing || !panel) return;
		const box = panel.getBoundingClientRect();
		set(edge === 'right' ? event.clientX - box.left : box.right - event.clientX);
	}

	function stop() {
		if (!resizing) return;
		resizing = false;
		ondone?.();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
		event.preventDefault();
		set(width + ((event.key === 'ArrowRight') === (edge === 'right') ? 20 : -20));
		ondone?.();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	class={['resizer', edge, { resizing }]}
	role="separator"
	aria-label={label}
	aria-orientation="vertical"
	aria-valuenow={width}
	aria-valuemin={min}
	aria-valuemax={max}
	tabindex="0"
	onmousedown={(e) => e.preventDefault()}
	onpointerdown={start}
	onpointermove={move}
	onpointerup={stop}
	onpointercancel={stop}
	ondblclick={() => {
		set(usual);
		ondone?.();
	}}
	{onkeydown}
></div>

<style>
	.resizer {
		position: absolute;
		top: 0;
		bottom: 0;
		z-index: 6;
		width: 1px;
		touch-action: none;
		cursor: col-resize;
		background: var(--border-color);
	}

	.left {
		left: 0;
	}

	.right {
		right: 0;
	}

	/* Easier to grab than it looks */
	.resizer::before {
		position: absolute;
		inset: 0 -5px;
		content: '';
	}

	.resizer:hover,
	.resizing {
		background: var(--accent-color);
		box-shadow: 0 0 0 1px var(--accent-color);
	}
</style>
