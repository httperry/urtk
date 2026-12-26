<script lang="ts">
	import type { ShipSnapshot } from '@urtk/types';
	import {
		buildPassiveDownloadCommand,
		buildSandboxedScript,
		buildSpacesCommand,
		getSpacesInfo
	} from '@urtk/sandbox';

	let {
		ship,
		open,
		onClose
	}: {
		ship: ShipSnapshot;
		open: boolean;
		onClose: () => void;
	} = $props();

	let mode = $state<'spaces' | 'sandbox' | 'passive'>('spaces');
	let runtime = $state<'docker' | 'podman'>('docker');
	let allowNetwork = $state(false);
	let copiedKey = $state<string | null>(null);
	let copyFailedKey = $state<string | null>(null);

	let repoUrl = $derived(ship.repoUrl ?? '');
	let spacesInfo = $derived(getSpacesInfo(ship.kind));
	let spacesCmd = $derived(repoUrl ? buildSpacesCommand(repoUrl, ship.repoCommitSha) : '');
	let sandboxScript = $derived(
		repoUrl
			? buildSandboxedScript({
					repoUrl,
					commitSha: ship.repoCommitSha,
					kind: ship.kind,
					runtime,
					allowNetwork
				})
			: ''
	);
	let passiveCmd = $derived(repoUrl ? buildPassiveDownloadCommand(repoUrl, ship.repoCommitSha) : '');

	async function copy(text: string, key: string) {
		try {
			if (!navigator.clipboard?.writeText) {
				throw new Error('Clipboard API unavailable');
			}
			await navigator.clipboard.writeText(text);
			copyFailedKey = null;
			copiedKey = key;
			setTimeout(() => {
				if (copiedKey === key) copiedKey = null;
			}, 1600);
		} catch {
			copiedKey = null;
			copyFailedKey = key;
			setTimeout(() => {
				if (copyFailedKey === key) copyFailedKey = null;
			}, 2000);
		}
	}
</script>

{#if open}
	<div class="backdrop" role="presentation" onclick={onClose}>
		<div
			class="modal"
			role="dialog"
			aria-modal="true"
			aria-label="Hands-on testing launcher"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => {
				if (e.key === 'Escape') onClose();
			}}
		>
			<header>
				<div>
					<h3>Test {ship.projectName} hands-on</h3>
					<p class="sub">
						Pinned at <code>{ship.repoCommitSha?.slice(0, 7) ?? 'HEAD'}</code> · no sudo needed
					</p>
				</div>
				<button type="button" class="close" onclick={onClose} aria-label="Close">✕</button>
			</header>

			<div class="tabs">
				<button type="button" class:active={mode === 'spaces'} onclick={() => (mode = 'spaces')}>
					Open in Spaces
				</button>
				<button type="button" class:active={mode === 'sandbox'} onclick={() => (mode = 'sandbox')}>
					Sandboxed Local
				</button>
				<button type="button" class:active={mode === 'passive'} onclick={() => (mode = 'passive')}>
					Passive Download
				</button>
			</div>

			{#if !repoUrl}
				<div class="empty">This ship does not have a repository URL attached.</div>
			{:else if mode === 'spaces'}
				<div class="panel">
					<div class="info-box">
						<strong>Recommended tool:</strong> {spacesInfo.recommendedTool}<br />
						<span>{spacesInfo.note}</span>
					</div>

					<div class="actions">
						<a class="btn-primary" href={spacesInfo.url} target="_blank" rel="noreferrer">
							Launch spaces.hackclub.com ↗
						</a>
					</div>

					<p class="label">Copy &amp; paste inside your Space terminal (user-space only):</p>
					<pre class="code">{spacesCmd}</pre>
					<button type="button" class="btn-secondary" onclick={() => copy(spacesCmd, 'spaces')}>
						{copiedKey === 'spaces' ? 'Copied!' : copyFailedKey === 'spaces' ? 'Copy failed — select manually' : 'Copy clone command'}
					</button>
				</div>
			{:else if mode === 'sandbox'}
				<div class="panel">
					<div class="toggles">
						<label>
							Runtime:
							<select bind:value={runtime}>
								<option value="docker">Docker</option>
								<option value="podman">Podman</option>
							</select>
						</label>
						<label class="check">
							<input type="checkbox" bind:checked={allowNetwork} />
							Allow network (off by default for isolation)
						</label>
					</div>

					<p class="hint">
						Runs non-root with <code>--cap-drop=ALL</code>, <code>--read-only</code> rootfs, no host
						<code>$HOME</code>/SSH/dotfiles mounted, and deletes the throwaway volume on exit.
					</p>

					<pre class="code tall">{sandboxScript}</pre>
					<button type="button" class="btn-secondary" onclick={() => copy(sandboxScript, 'sandbox')}>
						{copiedKey === 'sandbox' ? 'Copied script!' : copyFailedKey === 'sandbox' ? 'Copy failed — select manually' : 'Copy sandbox script'}
					</button>
				</div>
			{:else}
				<div class="panel">
					<p class="hint">
						No-Docker fallback for passive hardware inspection (`.kicad_pcb`, `.step`, `.pdf`).
						Downloads into a fresh temporary folder without executing any scripts.
					</p>
					<pre class="code">{passiveCmd}</pre>
					<button type="button" class="btn-secondary" onclick={() => copy(passiveCmd, 'passive')}>
						{copiedKey === 'passive' ? 'Copied!' : copyFailedKey === 'passive' ? 'Copy failed — select manually' : 'Copy download command'}
					</button>
				</div>
			{/if}
		</div>
	</div>
{/if}

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		background: rgba(20, 18, 12, 0.45);
		backdrop-filter: blur(4px);
		display: grid;
		place-items: center;
		padding: 20px;
		z-index: 60;
	}
	.modal {
		width: min(680px, 100%);
		max-height: 88vh;
		overflow: auto;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--r-hero);
		box-shadow: var(--shadow-pop);
		padding: 20px 22px;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 12px;
		margin-bottom: 14px;
	}
	h3 {
		margin: 0;
		font-size: 18px;
		font-weight: 700;
	}
	.sub {
		margin: 2px 0 0;
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.close {
		border: 0;
		background: var(--color-surface-2);
		width: 32px;
		height: 32px;
		border-radius: var(--r-pill);
		cursor: pointer;
	}
	.tabs {
		display: inline-flex;
		gap: 4px;
		padding: 4px;
		background: var(--color-surface-2);
		border-radius: var(--r-pill);
		margin-bottom: 16px;
	}
	.tabs button {
		border: 0;
		background: transparent;
		padding: 7px 14px;
		border-radius: var(--r-pill);
		font-size: 13px;
		font-weight: 600;
		color: var(--color-fg-muted);
		cursor: pointer;
	}
	.tabs button.active {
		background: var(--color-surface);
		color: var(--color-fg);
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
	}
	.panel {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.info-box {
		padding: 12px 14px;
		border-radius: var(--r-card);
		background: var(--color-accent-soft);
		color: var(--color-fg);
		font-size: 13px;
		line-height: 1.5;
	}
	.toggles {
		display: flex;
		flex-wrap: wrap;
		gap: 14px;
		align-items: center;
		font-size: 13px;
	}
	.toggles select {
		margin-left: 6px;
		padding: 5px 10px;
		border-radius: var(--r-control);
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface-2);
	}
	.check {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.hint,
	.label,
	.empty {
		margin: 0;
		font-size: 12.5px;
		color: var(--color-fg-muted);
		line-height: 1.5;
	}
	.code {
		margin: 0;
		padding: 12px 14px;
		border-radius: var(--r-control);
		border: 1px solid var(--color-border);
		background: var(--color-code-bg);
		font-family: var(--font-mono);
		font-size: 12px;
		overflow-x: auto;
		white-space: pre-wrap;
		word-break: break-word;
	}
	.code.tall {
		max-height: 260px;
		overflow: auto;
		white-space: pre;
		word-break: normal;
	}
	.actions {
		display: flex;
		gap: 10px;
	}
	.btn-primary,
	.btn-secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 9px 18px;
		border-radius: var(--r-pill);
		font-size: 13px;
		font-weight: 700;
		text-decoration: none;
		cursor: pointer;
		align-self: flex-start;
		border: 1px solid transparent;
	}
	.btn-primary {
		background: var(--color-accent);
		color: var(--color-on-accent);
	}
	.btn-primary:hover {
		background: var(--color-accent-hover);
	}
	.btn-secondary {
		background: var(--color-surface-2);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.btn-secondary:hover {
		background: var(--color-surface-hover);
	}
	code {
		font-family: var(--font-mono);
		font-size: 11.5px;
	}
</style>
