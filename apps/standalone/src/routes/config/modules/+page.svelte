<script lang="ts">
	import { untrack } from 'svelte';
	import ModuleSetupForm from '$lib/components/ModuleSetupForm.svelte';
	import type {
		ExternalModuleKind,
		ExternalModuleSummary,
		ModuleFieldStatus
	} from '$lib/server/modules';

	const KIND_LABELS: Record<ExternalModuleKind, string> = {
		tracker: 'Tracker',
		past_projects: 'Past projects',
		connector: 'Connector',
		upload: 'Upload',
		sidecar: 'Sidecar'
	};

	let { data } = $props();

	let modules = $state<ExternalModuleSummary[]>(
		untrack(() => (data.moduleSummaries ?? []) as ExternalModuleSummary[])
	);
	let testingId = $state<string | null>(null);
	let testResults = $state<Record<string, { ok: boolean; message: string }>>({});

	$effect(() => {
		modules = (data.moduleSummaries ?? []) as ExternalModuleSummary[];
	});

	function updateFieldStatuses(moduleId: string, next: Record<string, ModuleFieldStatus>) {
		modules = modules.map((m) => {
			if (m.id !== moduleId) return m;
			const merged = { ...m.fieldStatuses, ...next };
			const missingEnv = m.requiredEnv.filter((key) => {
				if (merged[key]) return !merged[key].isSet;
				return m.missingEnv.includes(key);
			});
			return {
				...m,
				fieldStatuses: merged,
				missingEnv,
				configured: missingEnv.length === 0
			};
		});
	}

	async function runStandaloneTest(moduleId: string) {
		if (testingId) return;
		testingId = moduleId;
		try {
			const res = await fetch('/api/modules', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'test', moduleId })
			});
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				message?: string;
				error?: string;
			};
			if (!res.ok) {
				testResults = {
					...testResults,
					[moduleId]: { ok: false, message: payload.error || 'Connection test failed' }
				};
				return;
			}
			testResults = {
				...testResults,
				[moduleId]: {
					ok: Boolean(payload.ok),
					message: payload.message || (payload.ok ? 'Connection succeeded' : 'Connection failed')
				}
			};
		} catch {
			testResults = {
				...testResults,
				[moduleId]: { ok: false, message: 'Network error running test' }
			};
		} finally {
			testingId = null;
		}
	}
</script>

<svelte:head>
	<title>Modules — Program Config — URTK</title>
</svelte:head>

<section class="em-tray">
	<div class="em-tray-head">
		<span class="em-head-ico">
			<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M12 2v6" />
				<path d="m4.93 10.93 1.41 1.41" />
				<path d="M2 18h2" />
				<path d="M20 18h2" />
				<path d="m19.07 10.93-1.41 1.41" />
				<path d="M22 22H2" />
				<path d="M8 22a4 4 0 0 1 8 0" />
			</svg>
			<h2>External modules</h2>
		</span>
		<span class="em-pill num">{modules.length} loaded</span>
	</div>

	{#if modules.length === 0}
		<div class="em-empty">
			<div class="em-empty-copy">
				<strong>No external modules loaded</strong>
				<p>
					Drop single-file <code>.mjs</code> modules into <code>./modules/</code> and point
					<code>URTK_MODULES</code> at them to add trackers, past-project lookups, connectors,
					upload handlers, or sidecars with self-configuring setup forms.
				</p>
			</div>
			<pre class="em-code"><code>URTK_MODULES=./modules/my-module.mjs</code></pre>
		</div>
	{:else}
		<div class="em-list">
			{#each modules as mod (mod.id)}
				{@const testOut = testResults[mod.id]}
				<article class="em-card">
					<header class="em-card-head">
						<div class="em-card-title">
							<strong>{mod.name}</strong>
							<span class="em-badge">{KIND_LABELS[mod.kind] ?? mod.kind}</span>
							<span
								class="em-badge"
								class:is-ok={mod.configured}
								class:is-warn={!mod.configured}
							>
								{mod.configured ? 'Configured' : 'Needs env'}
							</span>
						</div>
						<code class="em-id">{mod.id}</code>
					</header>

					<p class="em-desc">{mod.description}</p>

					{#if mod.requiredEnv.length > 0 || mod.sidecar}
						<div class="em-meta-row">
							{#each mod.requiredEnv as ek (ek)}
								{@const missing = mod.missingEnv.includes(ek)}
								<span class="em-env-tag" class:is-missing={missing}>{ek}</span>
							{/each}
							{#if mod.sidecar?.proxyPrefix}
								<span class="em-meta-tag">Proxy: {mod.sidecar.proxyPrefix}</span>
							{/if}
							{#if mod.sidecar?.defaultPort}
								<span class="em-meta-tag">Port: {mod.sidecar.defaultPort}</span>
							{/if}
							{#if mod.sidecar?.image}
								<span class="em-meta-tag">Image: {mod.sidecar.image}</span>
							{/if}
						</div>
					{/if}

					{#if mod.hasSetup && mod.setup}
						<div class="em-setup-box">
							<div class="em-setup-title">
								<span>{mod.setup.title}</span>
							</div>
							<ModuleSetupForm
								moduleId={mod.id}
								setup={mod.setup}
								fieldStatuses={mod.fieldStatuses}
								hasTest={mod.hasTest}
								onstatuschange={(next) => updateFieldStatuses(mod.id, next)}
							/>
						</div>
					{:else if mod.hasTest}
						<div class="em-standalone-foot">
							<div class="em-test-msg">
								{#if testOut}
									<span class="em-badge" class:is-ok={testOut.ok} class:is-err={!testOut.ok}>
										{testOut.message}
									</span>
								{/if}
							</div>
							<button
								type="button"
								class="em-btn"
								disabled={testingId === mod.id}
								onclick={() => void runStandaloneTest(mod.id)}
							>
								{testingId === mod.id ? 'Testing…' : 'Test connection'}
							</button>
						</div>
					{/if}
				</article>
			{/each}
		</div>
	{/if}
</section>

<style>
	.em-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		padding: 6px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.em-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 6px 12px 4px;
	}
	.em-head-ico {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	.em-tray-head h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 13.5px;
		font-weight: 700;
	}
	.em-pill,
	.em-badge {
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.em-badge.is-ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
		border-color: transparent;
	}
	.em-badge.is-warn {
		background: color-mix(in srgb, #f59e0b 15%, transparent);
		color: #b45309;
		border-color: transparent;
	}
	.em-badge.is-err {
		background: color-mix(in srgb, #e11d48 14%, transparent);
		color: #be123c;
		border-color: transparent;
	}
	:global([data-theme='dark']) .em-badge.is-warn {
		color: #fcd34d;
	}
	:global([data-theme='dark']) .em-badge.is-err {
		color: #fda4af;
	}
	.em-empty {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 12px;
		padding: 20px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 18px;
		flex-wrap: wrap;
	}
	.em-empty-copy {
		display: flex;
		flex-direction: column;
		gap: 5px;
		max-width: 520px;
	}
	.em-empty-copy strong {
		font-size: 13px;
		font-weight: 600;
	}
	.em-empty-copy p {
		margin: 0;
		font-size: 12px;
		line-height: 1.5;
		color: var(--color-fg-muted);
	}
	.em-empty-copy code {
		font-family: var(--font-mono);
		font-size: 11px;
		padding: 1px 5px;
		border-radius: 5px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
	}
	.em-code {
		margin: 0;
		padding: 10px 13px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		font-family: var(--font-mono);
		font-size: 11.5px;
		color: var(--color-fg);
		overflow-x: auto;
	}
	.em-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.em-card {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 12px;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.em-card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
	}
	.em-card-title {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.em-card-title strong {
		font-size: 13.5px;
		font-weight: 700;
	}
	.em-id {
		font-family: var(--font-mono);
		font-size: 11px;
		padding: 2px 7px;
		border-radius: 6px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.em-desc {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--color-fg-muted);
	}
	.em-meta-row {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
	}
	.em-env-tag,
	.em-meta-tag {
		font-family: var(--font-mono);
		font-size: 10.5px;
		padding: 2px 7px;
		border-radius: 6px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.em-env-tag.is-missing {
		border-color: color-mix(in srgb, #f59e0b 40%, transparent);
		color: #b45309;
	}
	:global([data-theme='dark']) .em-env-tag.is-missing {
		color: #fcd34d;
	}
	.em-setup-box {
		margin-top: 2px;
		padding: 13px 14px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-surface-2);
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.em-setup-title {
		font-size: 12px;
		font-weight: 700;
		color: var(--color-fg);
	}
	.em-standalone-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
		padding-top: 8px;
		border-top: 1px solid var(--color-border);
	}
	.em-test-msg {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.em-btn {
		height: 30px;
		padding: 0 11px;
		border-radius: 9px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
		white-space: nowrap;
	}
	.em-btn:hover:not(:disabled) {
		background: var(--color-surface-2);
	}
	.em-btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
</style>
