<script lang="ts">
	const stages = [
		{ kind: 'F', text: 'F', label: 'Fetch' },
		{ kind: 'D', text: 'D', label: 'Decode' },
		{ kind: 'E', text: 'E', label: 'Execute' },
		{ kind: 'M', text: 'M', label: 'Memory' },
		{ kind: 'W', text: 'W', label: 'Writeback' },
		{ kind: 'stall', text: '**', label: 'Stall' },
		{ kind: 'flush', text: '~~', label: 'Flushed' },
		{ kind: 'forwarded', text: '', label: 'Forwarded value' }
	];
</script>

<footer>
	<ul>
		{#each stages as stage (stage.kind)}
			<li><span class="badge {stage.kind}">{stage.text}</span>{stage.label}</li>
		{/each}
	</ul>
	<p>
		Made by <a href="https://a.rnau.me" target="_blank" rel="noopener noreferrer">Nau</a>
		<span class="version">{__APP_VERSION__}</span>
	</p>
</footer>

<style>
	footer {
		display: flex;
		flex-shrink: 0;
		gap: 1rem;
		align-items: center;
		justify-content: space-between;
		padding: 0.375rem 0.75rem;
		font-size: 0.6875rem;
		color: var(--text-secondary);
		border-top: 1px solid var(--border-color);
	}

	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.875rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		gap: 0.3125rem;
		align-items: center;
	}

	.badge {
		width: 20px;
		height: 16px;
		font-family: var(--font-mono);
		font-weight: 600;
		line-height: 16px;
		text-align: center;
		color: var(--stage-text);
	}

	.F {
		background: var(--stage-fetch);
	}
	.D {
		background: var(--stage-decode);
	}
	.E {
		background: var(--stage-execute);
	}
	.M {
		background: var(--stage-memory);
	}
	.W {
		background: var(--stage-writeback);
	}
	.stall {
		color: var(--stage-stall-text);
		background: var(--stage-stall);
	}
	.flush {
		color: var(--text-secondary);
		text-decoration: line-through;
		background: var(--stage-bubble);
	}
	.forwarded {
		background: var(--stage-execute);
		box-shadow: inset 0 0 0 2px var(--forwarding-indicator);
	}

	p {
		white-space: nowrap;
	}

	p a {
		color: inherit;
		text-decoration: underline;
		text-decoration-color: var(--border-strong);
		text-underline-offset: 2px;
	}

	p a:hover {
		color: var(--text-primary);
	}

	/* A phone on its side has no height to spare */
	@media (max-height: 480px) and (pointer: coarse) {
		footer {
			display: none;
		}
	}

	.version {
		margin-left: 0.5rem;
		color: var(--text-tertiary);
	}
</style>
