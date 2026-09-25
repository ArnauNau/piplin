<script lang="ts">
	import { getAppState } from '$lib/stores.svelte';
	import { getView } from '$lib/view.svelte';
	import { COMMON_OPS, instructionDocs, OP_GROUPS } from '$lib/instructionData';
	import { summarizeStalls } from '$lib/explain';
	import { splitLine, type SourceLine } from '$lib/source';
	import type { StageName } from '$lib/types';
	import Parts from './Parts.svelte';

	const STAGES: StageName[] = ['F', 'D', 'E', 'M', 'W'];

	const app = getAppState();
	const view = getView();

	let page: HTMLElement;
	let showsAll = $state(false);

	const op = $derived(view.topic.op);
	const doc = $derived(instructionDocs[op]);

	const instr = $derived(
		view.topic.row === null ? null : (app.simulation?.instructions[view.topic.row] ?? null)
	);
	const stalls = $derived(
		instr && app.simulation ? summarizeStalls(app.simulation.result, instr.index) : null
	);

	const stages = $derived.by(() => {
		const actions = doc.stages;
		if (!actions) return [];
		const { alu, mul, div, mem } = app.config.latencies;
		const execute = op.startsWith('MUL') ? mul : op.startsWith('DIV') ? div : alu;
		const cycles = { F: 1, D: 1, E: execute, M: actions.M ? mem : 1, W: 1 };
		return STAGES.map((stage) => ({ stage, action: actions[stage], cycles: cycles[stage] }));
	});

	const written = $derived(instr ? splitLine(app.code.split('\n')[instr.line - 1] ?? '') : null);

	/** The operation with the registers and numbers of one instruction in place of rd, rs1... */
	function fillIn(operation: string, { operands }: SourceLine): string {
		// 4($2) has two operands, and so has offset(rs1)
		const split = (tokens: { text: string }[]) =>
			tokens.flatMap(({ text }) => text.split(/[()]/).filter((part) => part !== ''));
		const names = split(splitLine(doc.format).operands);
		const given = split(operands);
		return names.reduce(
			(text, name, i) =>
				text.replace(
					new RegExp(`R\\[${name}\\]|\\b${name}\\b`, 'g'),
					() => given[i] ?? name
				),
			operation
		);
	}

	/** Splits a text so that operand names can be set apart. */
	const words = (text: string) => text.split(/\b(rd|rs1|rs2|imm|bits|offset|label)\b/);

	$effect(() => {
		void op;
		page.scrollTo(0, 0);
	});
</script>

{#snippet prose(text: string)}
	{#each words(text) as word, i (i)}{#if i % 2}<code>{word}</code>{:else}{word}{/if}{/each}
{/snippet}

{#snippet real(text: string)}
	<li>
		<button onclick={() => view.learn(text.split(' ')[0])}><code>{text}</code></button>
	</li>
{/snippet}

{#snippet buttons(ops: string[])}
	<div class="group">
		{#each ops as name (name)}
			<button aria-pressed={name === op} onclick={() => view.learn(name)}>{name}</button>
		{/each}
	</div>
{/snippet}

<div class="panel">
	<div class={['ops', { all: showsAll }]} role="group" aria-label="Instructions">
		{#if showsAll}
			{#each OP_GROUPS as { title, ops } (title)}
				<h3>{title}</h3>
				{@render buttons(ops)}
			{/each}
		{:else}
			{#each COMMON_OPS as ops, i (i)}
				{@render buttons(ops)}
			{/each}
		{/if}
	</div>
	<button class="more" aria-pressed={showsAll} onclick={() => (showsAll = !showsAll)}>
		{showsAll
			? 'Only the common ones'
			: `All ${Object.keys(instructionDocs).length} instructions`}
	</button>

	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<article bind:this={page} tabindex="0" aria-label={op}>
		<header>
			<h2>{op}</h2>
			{#if doc.type}<span>{doc.type}-type</span>{/if}
			{#if doc.becomes}<span>Pseudo-instruction</span>{/if}
		</header>

		<p>{@render prose(doc.description)}</p>

		<div class="code">
			<code class="format">{doc.format}</code>
			{#if doc.operation}<code>{doc.operation}</code>{/if}
		</div>

		{#if doc.operands.length > 0}
			<dl>
				{#each doc.operands as operand (operand.name)}
					<dt><code>{operand.name}</code></dt>
					<dd>{operand.desc}</dd>
				{/each}
			</dl>

			<h3>Example</h3>
			<div class="code"><code>{doc.example}</code></div>
		{/if}

		{#if doc.codes}
			<h3>Values of $v0</h3>
			<dl>
				{#each doc.codes as [code, action] (code)}
					<dt><code>{code}</code></dt>
					<dd>{action}</dd>
				{/each}
			</dl>
		{/if}

		{#if doc.becomes}
			<h3>Expands to</h3>
			<ul class="becomes">
				{#each doc.becomes as text (text)}
					{@render real(text)}
				{/each}
			</ul>
		{:else}
			<h3>In the pipeline</h3>
			<ol>
				{#each stages as { stage, action, cycles } (stage)}
					<li class={{ idle: action === null }}>
						<span class="badge {stage}">{stage}</span>
						<span>
							{#if action}{@render prose(action)}{:else}Passes through{/if}{#if cycles > 1}<span
									class="cycles">, {cycles} cycles</span
								>{/if}
						</span>
					</li>
				{/each}
			</ol>
		{/if}

		{#if instr && written}
			<h3>In your program, line {instr.line}</h3>
			<div class="code">
				<code class="format">{written.text}</code>
				{#if doc.operation}<code>{fillIn(doc.operation, written)}</code>{/if}
			</div>
			{#if stalls && stalls.suffered.length + stalls.caused.length > 0}
				<ul>
					{#each stalls.suffered as stall, i (i)}
						<li>
							{stall.cycles}
							{stall.cycles === 1 ? 'cycle' : 'cycles'}
							<Parts parts={stall.reason} />
						</li>
					{/each}
					{#each stalls.caused as stall, i (i)}
						<li>
							<Parts parts={stall.reason} />, {stall.cycles}
							{stall.cycles === 1 ? 'cycle' : 'cycles'}
						</li>
					{/each}
				</ul>
			{:else}
				<p>No stalls.</p>
			{/if}
		{/if}
	</article>
</div>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--bg-secondary);
	}

	.ops {
		display: flex;
		flex-direction: column;
		flex-shrink: 0;
		gap: 1px;
		padding: 0.5rem 0.75rem 0.25rem;
	}

	.group {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: 1px;
	}

	.ops.all {
		max-height: 45%;
		overflow-y: auto;
	}

	.ops h3 {
		margin: 0.5rem 0 0.25rem;
		font-size: 0.75rem;
		font-weight: 400;
		color: var(--text-tertiary);
	}

	.ops h3:first-child {
		margin-top: 0;
	}

	.more {
		flex-shrink: 0;
		padding: 0.25rem 0.75rem 0.5rem;
		font-size: 0.75rem;
		text-align: left;
		color: var(--accent-light);
		background: none;
		border: none;
		border-bottom: 1px solid var(--border-color);
	}

	.more:hover {
		text-decoration: underline;
	}

	.becomes button {
		width: 100%;
		padding: 0.25rem 0.625rem;
		margin-bottom: 2px;
		font-size: 0.8125rem;
		text-align: left;
		color: var(--text-primary);
		background: var(--bg-primary);
		border: none;
		border-radius: 2px;
	}

	.becomes button:hover {
		background: var(--bg-tertiary);
	}

	.ops button {
		height: 1.625rem;
		padding: 0;
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--text-secondary);
		background: var(--bg-primary);
		border: none;
		border-radius: 2px;
	}

	.ops button:hover {
		color: var(--text-primary);
		background: var(--bg-tertiary);
	}

	.ops button[aria-pressed='true'] {
		color: white;
		background: var(--accent-fill);
	}

	article {
		flex: 1;
		min-height: 0;
		padding: 1rem 0.75rem 1.5rem;
		overflow-y: auto;
		font-size: 0.8125rem;
		line-height: 1.5;
		color: var(--text-secondary);
	}

	article:focus-visible {
		outline-offset: -2px;
	}

	header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		margin-bottom: 0.25rem;
	}

	h2 {
		font-size: 1.25rem;
		color: var(--text-primary);
	}

	header span {
		font-size: 0.75rem;
		color: var(--text-tertiary);
	}

	h3 {
		margin: 1.25rem 0 0.375rem;
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	p code,
	li code {
		font-size: 0.95em;
		color: var(--text-primary);
	}

	.code {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		padding: 0.5rem 0.625rem;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
		background: var(--bg-primary);
		border-radius: 4px;
	}

	p + .code {
		margin-top: 0.75rem;
	}

	.format {
		font-weight: 600;
		color: var(--text-primary);
	}

	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.125rem 1rem;
		margin: 0.75rem 0 0;
	}

	dt {
		color: var(--text-primary);
	}

	dd {
		margin: 0;
	}

	ol,
	ul {
		padding: 0;
		margin: 0;
		list-style: none;
	}

	ol li {
		display: flex;
		gap: 0.625rem;
		align-items: baseline;
		margin-bottom: 0.25rem;
	}

	ul {
		margin-top: 0.5rem;
	}

	.idle,
	.cycles {
		color: var(--text-tertiary);
	}

	.badge {
		flex-shrink: 0;
		width: 20px;
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		font-weight: 600;
		line-height: 17px;
		text-align: center;
		color: var(--stage-text);
	}

	.idle .badge {
		color: var(--stage-stall-text);
		background: var(--stage-stall);
	}

	li:not(.idle) .F {
		background: var(--stage-fetch);
	}
	li:not(.idle) .D {
		background: var(--stage-decode);
	}
	li:not(.idle) .E {
		background: var(--stage-execute);
	}
	li:not(.idle) .M {
		background: var(--stage-memory);
	}
	li:not(.idle) .W {
		background: var(--stage-writeback);
	}

	@media (pointer: coarse) {
		.ops button {
			height: 2.25rem;
		}
	}
</style>
