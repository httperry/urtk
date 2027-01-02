<script lang="ts">
	import { untrack } from 'svelte';
	import DragSegment from '$lib/components/DragSegment.svelte';
	import DragToggle from '$lib/components/DragToggle.svelte';
	import type {
		ModuleFieldStatus,
		ModuleSetupField,
		ModuleSetupSchema
	} from '$lib/server/modules';

	let {
		moduleId,
		setup,
		fieldStatuses,
		hasTest = false,
		onstatuschange
	}: {
		moduleId: string;
		setup: ModuleSetupSchema;
		fieldStatuses: Record<string, ModuleFieldStatus>;
		hasTest?: boolean;
		onstatuschange?: (next: Record<string, ModuleFieldStatus>) => void;
	} = $props();

	function initDrafts(
		schema: ModuleSetupSchema,
		statuses: Record<string, ModuleFieldStatus>
	): Record<string, string> {
		const out: Record<string, string> = {};
		for (const f of schema.fields) {
			const st = statuses[f.key];
			if (f.type === 'secret' || f.type === 'file') {
				out[f.key] = '';
			} else if (st?.isSet) {
				out[f.key] = st.value;
			} else {
				out[f.key] = f.defaultValue ?? '';
			}
		}
		return out;
	}

	let statuses = $state<Record<string, ModuleFieldStatus>>(untrack(() => ({ ...fieldStatuses })));
	let drafts = $state<Record<string, string>>(untrack(() => initDrafts(setup, fieldStatuses)));
	let saveState = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let saveMessage = $state<string | null>(null);
	let uploadBusyKey = $state<string | null>(null);
	let uploadedNames = $state<Record<string, string>>({});
	let dragKey = $state<string | null>(null);
	let testing = $state(false);
	let testResult = $state<{ ok: boolean; message: string } | null>(null);
	let pendingTimer: ReturnType<typeof setTimeout> | null = null;
	let queuedUpdates: Record<string, string | null> = {};
	let fileInputs: Record<string, HTMLInputElement | null> = {};

	$effect(() => {
		const incoming = fieldStatuses;
		const next: Record<string, ModuleFieldStatus> = {};
		for (const f of setup.fields) {
			if (incoming[f.key]) next[f.key] = incoming[f.key];
		}
		untrack(() => {
			statuses = { ...statuses, ...next };
		});
	});

	function isFieldVisible(field: ModuleSetupField): boolean {
		if (!field.when) return true;
		const controlling = drafts[field.when.field] ?? statuses[field.when.field]?.value ?? '';
		return controlling === field.when.equals;
	}

	function applyEnvResponse(
		vars: Array<{
			key: string;
			isSet: boolean;
			value: string;
			masked: string | null;
			source: 'env_file' | 'process' | 'unset';
		}>
	) {
		const map = new Map(vars.map((v) => [v.key, v]));
		const nextStatuses: Record<string, ModuleFieldStatus> = { ...statuses };
		for (const f of setup.fields) {
			const row = map.get(f.key);
			if (!row) continue;
			const redacted = f.type === 'secret' || f.type === 'file' || Boolean(f.secret);
			nextStatuses[f.key] = {
				key: f.key,
				type: f.type,
				isSet: row.isSet,
				value: redacted ? '' : row.value,
				masked: redacted && row.isSet ? row.masked || '••••••••' : null,
				source: row.source
			};
		}
		statuses = nextStatuses;
		onstatuschange?.(nextStatuses);
	}

	async function flushUpdates(immediate?: Record<string, string | null>) {
		if (pendingTimer) {
			clearTimeout(pendingTimer);
			pendingTimer = null;
		}
		const updates: Record<string, string | null> = { ...queuedUpdates, ...(immediate ?? {}) };
		queuedUpdates = {};
		if (Object.keys(updates).length === 0) return;

		saveState = 'saving';
		saveMessage = null;
		try {
			const res = await fetch('/api/config/env', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ updates })
			});
			const payload = (await res.json().catch(() => ({}))) as {
				vars?: Array<{
					key: string;
					isSet: boolean;
					value: string;
					masked: string | null;
					source: 'env_file' | 'process' | 'unset';
				}>;
				error?: string;
			};
			if (!res.ok) {
				saveState = 'error';
				saveMessage = payload.error || 'Failed to save';
				return;
			}
			if (payload.vars) {
				applyEnvResponse(payload.vars);
			}
			for (const f of setup.fields) {
				if (f.type === 'secret' && updates[f.key]) {
					drafts[f.key] = '';
				}
			}
			saveState = 'saved';
			testResult = null;
		} catch {
			saveState = 'error';
			saveMessage = 'Network error saving setting';
		}
	}

	function scheduleSave(updates: Record<string, string | null>, delayMs = 550) {
		queuedUpdates = { ...queuedUpdates, ...updates };
		if (pendingTimer) clearTimeout(pendingTimer);
		pendingTimer = setTimeout(() => {
			void flushUpdates();
		}, delayMs);
	}

	function handleTextInput(field: ModuleSetupField, value: string) {
		drafts[field.key] = value;
		if (field.type === 'secret') {
			const trimmed = value.trim();
			if (trimmed) scheduleSave({ [field.key]: trimmed }, 750);
		} else {
			scheduleSave({ [field.key]: value.trim() || null }, 550);
		}
	}

	function handleToggle(field: ModuleSetupField, checked: boolean) {
		const next = checked ? '1' : '0';
		drafts[field.key] = next;
		void flushUpdates({ [field.key]: next });
	}

	function handleSegment(field: ModuleSetupField, optionId: string) {
		drafts[field.key] = optionId;
		const updates: Record<string, string | null> = { [field.key]: optionId };
		const selected = field.options?.find((o) => o.id === optionId);
		if (selected?.clears) {
			for (const keyToClear of selected.clears) {
				updates[keyToClear] = null;
				drafts[keyToClear] = '';
			}
		}
		void flushUpdates(updates);
	}

	function clearField(field: ModuleSetupField) {
		drafts[field.key] = '';
		void flushUpdates({ [field.key]: null });
	}

	async function uploadFile(field: ModuleSetupField, file: File | null | undefined) {
		if (!file || uploadBusyKey) return;
		uploadBusyKey = field.key;
		saveMessage = null;
		try {
			const fd = new FormData();
			fd.set('moduleId', moduleId);
			fd.set('fieldKey', field.key);
			fd.set('file', file);
			const res = await fetch('/api/modules', { method: 'POST', body: fd });
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				filename?: string;
				error?: string;
				modules?: Array<{ id: string; fieldStatuses: Record<string, ModuleFieldStatus> }>;
			};
			if (!res.ok) {
				saveState = 'error';
				saveMessage = payload.error || 'Could not upload file';
				return;
			}
			const updated = payload.modules?.find((m) => m.id === moduleId);
			if (updated) {
				statuses = { ...updated.fieldStatuses };
				onstatuschange?.(statuses);
			} else {
				statuses = {
					...statuses,
					[field.key]: {
						key: field.key,
						type: 'file',
						isSet: true,
						value: '',
						masked: '••••••••',
						source: 'env_file'
					}
				};
				onstatuschange?.(statuses);
			}
			uploadedNames = { ...uploadedNames, [field.key]: payload.filename || file.name };
			saveState = 'saved';
			testResult = null;
		} catch {
			saveState = 'error';
			saveMessage = 'Network error uploading file';
		} finally {
			uploadBusyKey = null;
			const input = fileInputs[field.key];
			if (input) input.value = '';
		}
	}

	async function removeFile(field: ModuleSetupField) {
		if (uploadBusyKey) return;
		uploadBusyKey = field.key;
		saveMessage = null;
		try {
			const res = await fetch(
				`/api/modules?moduleId=${encodeURIComponent(moduleId)}&fieldKey=${encodeURIComponent(field.key)}`,
				{ method: 'DELETE' }
			);
			const payload = (await res.json().catch(() => ({}))) as {
				error?: string;
				modules?: Array<{ id: string; fieldStatuses: Record<string, ModuleFieldStatus> }>;
			};
			if (!res.ok) {
				saveState = 'error';
				saveMessage = payload.error || 'Could not remove file';
				return;
			}
			const updated = payload.modules?.find((m) => m.id === moduleId);
			if (updated) {
				statuses = { ...updated.fieldStatuses };
				onstatuschange?.(statuses);
			} else {
				statuses = {
					...statuses,
					[field.key]: {
						key: field.key,
						type: 'file',
						isSet: false,
						value: '',
						masked: null,
						source: 'unset'
					}
				};
				onstatuschange?.(statuses);
			}
			const nextNames = { ...uploadedNames };
			delete nextNames[field.key];
			uploadedNames = nextNames;
			saveState = 'saved';
			testResult = null;
		} catch {
			saveState = 'error';
			saveMessage = 'Network error removing file';
		} finally {
			uploadBusyKey = null;
		}
	}

	async function runTest() {
		if (testing) return;
		await flushUpdates();
		testing = true;
		testResult = null;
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
				testResult = { ok: false, message: payload.error || 'Test failed' };
				return;
			}
			testResult = {
				ok: Boolean(payload.ok),
				message: payload.message || (payload.ok ? 'Connection succeeded' : 'Connection failed')
			};
		} catch {
			testResult = { ok: false, message: 'Network error running test' };
		} finally {
			testing = false;
		}
	}
</script>

<div class="msf-root">
	{#if setup.description}
		<p class="msf-intro">{setup.description}</p>
	{/if}

	<div class="msf-fields">
		{#each setup.fields as field (field.key)}
			{#if isFieldVisible(field)}
				{@const st = statuses[field.key]}
				{#if field.type === 'segment' && field.options?.length}
					<div class="msf-row">
						<div class="msf-copy">
							<strong>
								{field.label}
								{#if field.required}<span class="msf-req">Required</span>{/if}
							</strong>
							{#if field.description}<span>{field.description}</span>{/if}
						</div>
						<DragSegment
							options={field.options.map((o) => ({ id: o.id, label: o.label }))}
							value={drafts[field.key] || field.defaultValue || field.options[0].id}
							ariaLabel={field.label}
							onchange={(next) => handleSegment(field, next)}
						/>
					</div>
				{:else if field.type === 'toggle'}
					<div class="msf-row">
						<div class="msf-copy">
							<strong>{field.label}</strong>
							{#if field.description}<span>{field.description}</span>{/if}
						</div>
						<DragToggle
							checked={drafts[field.key] === '1' || drafts[field.key] === 'true'}
							ariaLabel={field.label}
							onchange={(checked) => handleToggle(field, checked)}
						/>
					</div>
				{:else if field.type === 'file'}
					<div
						class="msf-row"
						role="region"
						aria-label={field.label}
						ondragover={(e) => {
							e.preventDefault();
							dragKey = field.key;
						}}
						ondragleave={() => {
							if (dragKey === field.key) dragKey = null;
						}}
						ondrop={(e) => {
							e.preventDefault();
							dragKey = null;
							void uploadFile(field, e.dataTransfer?.files?.[0]);
						}}
					>
						<div class="msf-copy">
							<strong>
								{field.label}
								{#if st?.isSet}
									<span class="msf-badge is-ok">Uploaded</span>
								{:else if field.required}
									<span class="msf-req">Required</span>
								{/if}
							</strong>
							<span>
								{#if st?.isSet}
									{uploadedNames[field.key]
										? `${uploadedNames[field.key]} stored outside the repository (chmod 600).`
										: 'Stored securely outside the repository (chmod 600).'}
								{:else}
									{field.description ||
										`Upload a file (max ${Math.round((field.maxBytes ?? 65536) / 1024)} KB, stored chmod 600).`}
								{/if}
							</span>
						</div>
						<div class="msf-actions" class:is-drag={dragKey === field.key}>
							<input
								bind:this={fileInputs[field.key]}
								type="file"
								accept={field.accept}
								hidden
								onchange={(e) =>
									void uploadFile(field, (e.currentTarget as HTMLInputElement).files?.[0])}
							/>
							{#if st?.isSet}
								<button
									type="button"
									class="msf-btn"
									disabled={uploadBusyKey === field.key}
									onclick={() => void removeFile(field)}
								>
									Remove
								</button>
							{/if}
							<button
								type="button"
								class="msf-btn"
								disabled={uploadBusyKey === field.key}
								onclick={() => fileInputs[field.key]?.click()}
							>
								{uploadBusyKey === field.key ? 'Uploading…' : st?.isSet ? 'Replace' : 'Upload'}
							</button>
						</div>
					</div>
				{:else}
					<div class="msf-row is-stack">
						<div class="msf-label-line">
							<label class="msf-label" for="msf-{moduleId}-{field.key}">
								{field.label}
								{#if st?.isSet && field.type === 'secret'}
									<span class="msf-badge is-ok">Set</span>
								{:else if field.required && !st?.isSet}
									<span class="msf-req">Required</span>
								{/if}
							</label>
							<code class="msf-env-key">{field.key}</code>
						</div>
						{#if field.description}
							<p class="msf-desc">{field.description}</p>
						{/if}
						<div class="msf-input-row">
							<input
								id="msf-{moduleId}-{field.key}"
								class="msf-input"
								type={field.type === 'secret' ? 'password' : field.type === 'url' ? 'url' : 'text'}
								autocomplete={field.type === 'secret' ? 'new-password' : 'off'}
								placeholder={field.type === 'secret' && st?.isSet
									? `Set (${st.masked || '••••••••'}) — paste to replace`
									: field.placeholder || ''}
								value={drafts[field.key] ?? ''}
								oninput={(e) =>
									handleTextInput(field, (e.currentTarget as HTMLInputElement).value)}
								onblur={() => void flushUpdates()}
							/>
							{#if st?.isSet}
								<button
									type="button"
									class="msf-btn"
									onclick={() => clearField(field)}
								>
									Clear
								</button>
							{/if}
						</div>
					</div>
				{/if}
			{/if}
		{/each}
	</div>

	<div class="msf-foot">
		<div class="msf-foot-left">
			{#if saveState === 'saving'}
				<span class="msf-badge">Saving…</span>
			{:else if saveState === 'saved'}
				<span class="msf-badge is-ok">Saved</span>
			{:else if saveState === 'error'}
				<span class="msf-badge is-err">{saveMessage || 'Save failed'}</span>
			{:else}
				<span class="msf-muted">Changes autosave to your server .env</span>
			{/if}
			{#if testResult}
				<span class="msf-badge" class:is-ok={testResult.ok} class:is-err={!testResult.ok}>
					{testResult.message}
				</span>
			{/if}
		</div>
		{#if hasTest}
			<button type="button" class="msf-btn" disabled={testing} onclick={() => void runTest()}>
				{testing ? 'Testing…' : 'Test connection'}
			</button>
		{/if}
	</div>
</div>

<style>
	.msf-root {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.msf-intro {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--color-fg-muted);
	}
	.msf-fields {
		display: flex;
		flex-direction: column;
	}
	.msf-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 14px;
		padding: 11px 0;
		border-bottom: 1px solid var(--color-border);
	}
	.msf-row:first-child {
		padding-top: 2px;
	}
	.msf-row:last-child {
		border-bottom: 0;
		padding-bottom: 2px;
	}
	.msf-row.is-stack {
		flex-direction: column;
		align-items: stretch;
		gap: 6px;
	}
	.msf-copy {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.msf-copy strong {
		font-size: 12.5px;
		font-weight: 600;
		display: inline-flex;
		align-items: center;
		gap: 7px;
		flex-wrap: wrap;
	}
	.msf-copy span {
		font-size: 11.5px;
		color: var(--color-fg-muted);
		line-height: 1.4;
	}
	.msf-label-line {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
	}
	.msf-label {
		font-size: 12px;
		font-weight: 600;
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}
	.msf-env-key {
		font-family: var(--font-mono);
		font-size: 10.5px;
		padding: 1px 6px;
		border-radius: 5px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.msf-desc {
		margin: 0;
		font-size: 11.5px;
		color: var(--color-fg-muted);
		line-height: 1.4;
	}
	.msf-input-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.msf-input {
		flex: 1;
		min-width: 0;
		height: 34px;
		padding: 0 11px;
		border-radius: 9px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
	}
	.msf-input:focus-visible {
		outline: none;
		border-color: var(--color-cta);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-cta) 16%, transparent);
	}
	.msf-actions {
		display: flex;
		align-items: center;
		gap: 7px;
		flex-shrink: 0;
	}
	.msf-actions.is-drag {
		outline: 2px dashed var(--color-fg);
		outline-offset: 4px;
		border-radius: 9px;
	}
	.msf-btn {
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
	.msf-btn:hover:not(:disabled) {
		background: var(--color-surface-2);
	}
	.msf-btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.msf-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
		padding-top: 10px;
		border-top: 1px solid var(--color-border);
	}
	.msf-foot-left {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		min-width: 0;
	}
	.msf-muted {
		font-size: 11.5px;
		color: var(--color-fg-muted);
	}
	.msf-badge,
	.msf-req {
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: var(--color-surface-2);
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.msf-badge.is-ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
		border-color: transparent;
	}
	.msf-badge.is-err {
		background: color-mix(in srgb, #e11d48 14%, transparent);
		color: #be123c;
		border-color: transparent;
	}
	:global([data-theme='dark']) .msf-badge.is-err {
		color: #fda4af;
	}
	.msf-req {
		background: color-mix(in srgb, #f59e0b 14%, transparent);
		color: #b45309;
		border-color: transparent;
	}
	:global([data-theme='dark']) .msf-req {
		color: #fcd34d;
	}
</style>
