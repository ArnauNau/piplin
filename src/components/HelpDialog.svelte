<script lang="ts">
	import {
		directives,
		instructionDocs,
		OP_GROUPS,
		type DirectiveDoc,
		type InstructionDoc
	} from '$lib/instructionData';

	const groups: { title: string; docs: (InstructionDoc | DirectiveDoc)[] }[] = [
		...OP_GROUPS.map(({ title, ops }) => ({
			title,
			docs: ops.map((op) => instructionDocs[op])
		})),
		{ title: 'Data', docs: directives }
	];

	let dialog: HTMLDialogElement;

	export function open() {
		dialog.showModal();
	}

	const keys: [string[], string][] = [
		[['←', '→'], 'Previous or next cycle'],
		[['↑', '↓'], 'Previous or next instruction in the same cycle'],
		[['Home', 'End'], 'First or last cycle'],
		[['Enter'], 'Edit the selected instruction'],
		[['Esc'], 'Leave the editor for the grid, or clear the selection'],
		[['Tab'], 'In the editor: accept the suggestion, or indent']
	];
</script>

<!-- A click on the dialog itself, and not on its content, is a click outside -->
<dialog bind:this={dialog} aria-label="Help" onclick={(e) => e.target === dialog && dialog.close()}>
	<div class="content">
		<header>
			<h2>Help</h2>
			<button onclick={() => dialog.close()}>Close</button>
		</header>

		<section>
			<h3>Reading the grid</h3>
			<p>
				Each row is an instruction and each column is a clock cycle. Point at any cell to
				see what happens there and why, and click to keep it. The strip at the bottom shows
				the registers and memory after that cycle.
			</p>
			<p>
				Loops keep one row per instruction. The label's row numbers each pass, and passes
				that overlap alternate between two lines.
			</p>
		</section>

		<section>
			<h3>Keyboard</h3>
			<dl>
				{#each keys as [names, action] (action)}
					<dt>
						{#each names as name (name)}<kbd>{name}</kbd>{/each}
					</dt>
					<dd>{action}</dd>
				{/each}
			</dl>
		</section>

		<section>
			<h3>Instructions</h3>
			<p>
				Registers go from <code>$0</code> to <code>$31</code>, and names like
				<code>$t0</code>
				work too. Numbers can be decimal or hexadecimal. Comments start with <code>#</code>
				or
				<code>//</code>.
			</p>
			<div class="table">
				<table>
					<tbody>
						{#each groups as { title, docs } (title)}
							<tr><th class="group" colspan="2">{title}</th></tr>
							{#each docs as doc (doc.name)}
								<tr>
									<th scope="row"><code>{doc.format}</code></th>
									<td>
										{doc.description}
										{#if 'codes' in doc && doc.codes}
											<dl class="codes">
												{#each doc.codes as [code, action] (code)}
													<dt><code>{code}</code></dt>
													<dd>{action}</dd>
												{/each}
											</dl>
										{/if}
									</td>
								</tr>
							{/each}
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	</div>
</dialog>

<style>
	dialog {
		width: min(46rem, calc(100vw - 1.5rem));
		max-height: calc(100dvh - 3rem);
		padding: 0;
		overflow-y: auto;
		color: var(--text-primary);
		background: var(--bg-secondary);
		border: 1px solid var(--border-strong);
		border-radius: 6px;
	}

	dialog::backdrop {
		background: rgba(0, 0, 0, 0.5);
	}

	.content {
		padding: 0 1.25rem 1.25rem;
	}

	header {
		position: sticky;
		top: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 1rem 0 0.75rem;
		background: var(--bg-secondary);
	}

	h2 {
		font-size: 1.125rem;
	}

	h3 {
		margin: 1rem 0 0.375rem;
		font-size: 0.875rem;
	}

	p,
	dd,
	td {
		font-size: 0.8125rem;
		line-height: 1.5;
		color: var(--text-secondary);
	}

	p + p {
		margin-top: 0.375rem;
	}

	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.375rem 1rem;
		align-items: baseline;
		margin: 0;
	}

	.codes {
		gap: 0 0.75rem;
		margin-top: 0.25rem;
	}

	dd {
		margin: 0;
	}

	dt {
		display: flex;
		gap: 0.25rem;
	}

	kbd {
		padding: 0 0.375rem;
		font-family: inherit;
		font-size: 0.75rem;
		line-height: 1.6;
		background: var(--bg-tertiary);
		border: 1px solid var(--border-strong);
		border-radius: 3px;
	}

	.table {
		margin-top: 0.5rem;
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
	}

	th,
	td {
		padding: 0.3125rem 1rem 0.3125rem 0;
		text-align: left;
		vertical-align: baseline;
		border-top: 1px solid var(--border-color);
	}

	th {
		font-size: 0.75rem;
		font-weight: 600;
		white-space: nowrap;
	}

	.group {
		padding-top: 1rem;
		font-weight: 400;
		color: var(--text-tertiary);
		border-top: none;
	}

	header button {
		padding: 0.25rem 0.625rem;
		font-size: 0.75rem;
		color: var(--text-primary);
		background: var(--bg-tertiary);
		border: 1px solid var(--border-color);
		border-radius: 4px;
	}

	header button:hover {
		border-color: var(--border-strong);
	}
</style>
