<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import BrandMark from '$lib/components/BrandMark.svelte';
	import DragSegment from '$lib/components/DragSegment.svelte';
	import DragToggle from '$lib/components/DragToggle.svelte';
	import ModuleSetupForm from '$lib/components/ModuleSetupForm.svelte';
	import type { ExternalModuleSummary, ModuleFieldStatus } from '$lib/server/modules';
	import {
		applyThemePreference,
		loadPreferences,
		resetAllTours,
		savePreferences
	} from '$lib/preferences';
	import { safeHref } from '$lib/safe-url';
	import type {
		YswsBrandingMode,
		YswsConfigOverride,
		YswsReviewerTourStep,
		YswsTourAudience,
		YswsTourPageId
	} from '$lib/ysws-config';

	interface RubricRow {
		id: string;
		key: string;
		label: string;
		kind: 'both' | 'hardware' | 'software';
		required?: boolean;
		description?: string;
	}

	interface EnvRow {
		key: string;
		group: string;
		label: string;
		description: string;
		placeholder: string;
		secret: boolean;
		isSet: boolean;
		value: string;
		masked: string | null;
		source: 'env_file' | 'process' | 'unset';
	}

	const ENV_GROUP_LABELS: Record<string, string> = {
		Database: 'Database',
		'Auth & roles': 'Auth',
		'Time trackers': 'Trackers',
		'Services & engine': 'Services',
		'Security & audit': 'Security',
		Runtime: 'Runtime'
	};

	const GIT_AUTH_OPTIONS = [
		{ id: 'app', label: 'GitHub App' },
		{ id: 'pat', label: 'PAT' },
		{ id: 'none', label: 'None (60/hr)' }
	];

	const GH_ISSUER_OPTIONS = [
		{ id: 'client_id', label: 'Client ID' },
		{ id: 'app_id', label: 'App ID' }
	];

	const BRANDING_OPTIONS = [
		{ id: 'icon_text', label: 'Icon + Name' },
		{ id: 'wordmark', label: 'Wordmark' }
	];

	const KIND_OPTIONS = [
		{ id: 'both', label: 'Both' },
		{ id: 'hardware', label: 'Hardware' },
		{ id: 'software', label: 'Software' }
	];

	const TOUR_PAGE_OPTIONS = [
		{ id: 'overview', label: 'Overview' },
		{ id: 'queue', label: 'Queue' },
		{ id: 'review', label: 'Review' },
		{ id: 'completed', label: 'Completed' },
		{ id: 'completed_review', label: 'Read-only' }
	];

	const TOUR_AUDIENCE_OPTIONS = [
		{ id: 'all', label: 'Everyone' },
		{ id: 'first_pass', label: '1st pass' },
		{ id: 'elevated', label: '2nd pass & POC' }
	];

	const TOUR_TARGETS: Record<YswsTourPageId, Array<{ value: string; label: string }>> = {
		overview: [
			{ value: '', label: 'Centered card (no spotlight)' },
			{ value: '[data-tour="ov-kpis"]', label: 'KPI metric cards' },
			{ value: '[data-tour="ov-open-queue"]', label: 'Open Queue button' },
			{ value: '[data-tour="bn-bar"]', label: 'Bottom navigation pill' }
		],
		queue: [
			{ value: '', label: 'Centered card (no spotlight)' },
			{ value: '[data-tour="q-pass-switcher"]', label: '1st / 2nd pass switcher' },
			{ value: '[data-tour="q-kpis"]', label: 'Queue KPI strip' },
			{ value: '[data-tour="q-prio-btn"]', label: 'Priority rule button' },
			{ value: '[data-tour="q-toolbar"]', label: 'Filters, search & sort bar' }
		],
		review: [
			{ value: '', label: 'Centered card (no spotlight)' },
			{ value: '[data-tour="rw-tabs"]', label: 'Bottom evidence tabs' },
			{ value: '[data-tour="rw-drawer"]', label: 'Right sidebar & Pinboard' },
			{ value: '[data-tour="rw-actions"]', label: 'Decision buttons' }
		],
		completed: [
			{ value: '', label: 'Centered card (no spotlight)' },
			{ value: '[data-tour="c-kpis"]', label: 'Outcome filter KPIs' },
			{ value: '[data-tour="c-toolbar"]', label: 'Completed search & filters' }
		],
		completed_review: [
			{ value: '', label: 'Centered card (no spotlight)' },
			{ value: '[data-tour="rw-tabs"]', label: 'Read-only evidence tabs' },
			{ value: '[data-tour="ro-reopen"]', label: 'Reopen / Edit menu' },
			{ value: '[data-tour="rw-drawer"]', label: 'Recorded decision sidebar' }
		]
	};

	const HARDWARE_STARTER = [
		{
			key: 'schematics_readable',
			label: 'Schematics are readable with labeled power rails',
			kind: 'hardware' as const,
			description: 'Verify net labels, decoupling caps, and clear block separation.'
		},
		{
			key: 'bom_costs_verified',
			label: 'BOM pricing & supplier links match declared budget',
			kind: 'hardware' as const,
			description: 'Spot-check major components and shipping assumptions.'
		}
	];

	const SOFTWARE_STARTER = [
		{
			key: 'live_demo_works',
			label: 'Deployed demo or local build launches without errors',
			kind: 'software' as const,
			description: 'Verify core feature path matches the README and journal.'
		},
		{
			key: 'meaningful_commits',
			label: 'Commit history reflects steady original progress',
			kind: 'software' as const,
			description: 'Scan diffs for copied templates or unexplained bulk drops.'
		}
	];

	let { data } = $props();

	let stepIndex = $state(0);
	let theme = $state<'light' | 'dark'>('light');
	let checkingHealth = $state(false);
	let saving = $state(false);
	let statusMsg = $state<{ text: string; tone: 'ok' | 'err' } | null>(null);
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	let liveDb = $state(untrack(() => data.database));
	let liveEngine = $state(untrack(() => data.engine));
	let liveHwViewer = $state(untrack(() => data.hwViewer));

	// Editable wizard draft (initialized from server load for elevated users)
	let programId = $state(untrack(() => data.initialConfig?.id ?? 'default'));
	let programName = $state(untrack(() => data.initialConfig?.name ?? 'URTK Default'));
	let brandingMode = $state<YswsBrandingMode>(
		untrack(() => data.initialConfig?.brandingMode ?? 'icon_text')
	);
	let brandingName = $state(untrack(() => data.initialConfig?.brandingName ?? 'URTK'));
	let iconPreviewUrl = $state(untrack(() => data.initialConfig?.iconUrl ?? ''));
	let pendingIconDataUrl = $state<string | null | undefined>(undefined);
	let iconFileEl = $state<HTMLInputElement | null>(null);

	let preventSelfReview = $state(untrack(() => data.initialConfig?.preventSelfReview ?? true));
	let showExpressQueue = $state(untrack(() => data.initialConfig?.showExpressQueue ?? true));
	let showDateGroups = $state(untrack(() => data.initialConfig?.showDateGroups ?? true));
	let onboardingEnabled = $state(untrack(() => data.initialConfig?.onboardingEnabled ?? true));
	let onboardingAllowSkip = $state(untrack(() => data.initialConfig?.onboardingAllowSkip ?? true));

	let checklist = $state<RubricRow[]>(untrack(() => [...(data.rubricItems ?? [])]));
	let newItemLabel = $state('');
	let newItemKind = $state<'both' | 'hardware' | 'software'>('both');
	let newItemRequired = $state(true);
	let addingItem = $state(false);

	// First-boot setup password unlock state
	let setupPassword = $state('');
	let showSetupPassword = $state(false);
	let unlockingSetup = $state(false);
	let setupUnlockError = $state<string | null>(null);

	async function submitSetupPassword(e: SubmitEvent) {
		e.preventDefault();
		if (unlockingSetup) return;
		setupUnlockError = null;
		const pw = setupPassword.trim();
		if (!pw) {
			setupUnlockError = 'Enter the setup password printed in your server terminal.';
			return;
		}
		unlockingSetup = true;
		try {
			const res = await fetch('/api/onboarding/unlock', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ password: pw })
			});
			const payload = (await res.json().catch(() => ({}))) as { error?: string };
			if (!res.ok) {
				setupUnlockError = payload.error || 'Incorrect setup password.';
				return;
			}
			// Full reload mounts the wizard with fresh SSR health checks, config, and checklist state.
			window.location.reload();
		} catch {
			setupUnlockError = 'Network error verifying setup password.';
		} finally {
			unlockingSetup = false;
		}
	}

	// Environment keys modal state (keeps /onboarding self-contained before setup completes)
	let envModalOpen = $state(false);
	let envLoading = $state(false);
	let envSaving = $state(false);
	let envLoadError = $state<string | null>(null);
	let envFile = $state('.env');
	let envVars = $state<EnvRow[]>([]);
	let envDrafts = $state<Record<string, string>>({});
	let envClears = $state<Record<string, boolean>>({});
	let envGroupFilter = $state('All');
	let envQuery = $state('');

	let envGroupOptions = $derived.by(() => {
		const groups = Array.from(new Set(envVars.map((v) => v.group)));
		return [
			{ id: 'All', label: 'All' },
			...groups.map((g) => ({ id: g, label: ENV_GROUP_LABELS[g] ?? g }))
		];
	});

	let visibleEnvRows = $derived.by(() => {
		const q = envQuery.trim().toLowerCase();
		return envVars.filter((row) => {
			if (envGroupFilter !== 'All' && row.group !== envGroupFilter) return false;
			if (!q) return true;
			return (
				row.key.toLowerCase().includes(q) ||
				row.label.toLowerCase().includes(q) ||
				row.description.toLowerCase().includes(q)
			);
		});
	});

	let envPendingUpdates = $derived.by(() => {
		const updates: Record<string, string | null> = {};
		for (const row of envVars) {
			if (envClears[row.key]) {
				if (row.isSet) updates[row.key] = null;
				continue;
			}
			const draft = envDrafts[row.key] ?? '';
			if (row.secret) {
				if (draft.trim()) updates[row.key] = draft.trim();
			} else if (draft.trim() !== (row.value ?? '').trim()) {
				updates[row.key] = draft.trim() || null;
			}
		}
		return updates;
	});

	let envPendingCount = $derived(Object.keys(envPendingUpdates).length);

	function syncEnvDrafts(rows: EnvRow[]) {
		const nextDrafts: Record<string, string> = {};
		const nextClears: Record<string, boolean> = {};
		for (const row of rows) {
			nextDrafts[row.key] = row.secret ? '' : row.value ?? '';
			nextClears[row.key] = false;
		}
		envDrafts = nextDrafts;
		envClears = nextClears;
	}

	async function openEnvModal() {
		envModalOpen = true;
		envLoadError = null;
		envQuery = '';
		envGroupFilter = 'All';
		envLoading = true;
		try {
			const res = await fetch('/api/config/env', { cache: 'no-store' });
			const payload = (await res.json().catch(() => ({}))) as {
				envFile?: string;
				vars?: EnvRow[];
				error?: string;
			};
			if (!res.ok) {
				envLoadError = payload.error || 'Could not load environment keys.';
				return;
			}
			envFile = payload.envFile ?? '.env';
			envVars = payload.vars ?? [];
			syncEnvDrafts(envVars);
		} catch {
			envLoadError = 'Network error loading environment keys.';
		} finally {
			envLoading = false;
		}
	}

	function closeEnvModal() {
		envModalOpen = false;
	}

	async function saveEnvModal() {
		if (envSaving || envPendingCount === 0) return;
		envSaving = true;
		try {
			const res = await fetch('/api/config/env', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ updates: envPendingUpdates })
			});
			const payload = (await res.json().catch(() => ({}))) as {
				vars?: EnvRow[];
				error?: string;
			};
			if (!res.ok) {
				notify(payload.error || 'Failed to save environment keys', 'err');
				return;
			}
			if (payload.vars) {
				envVars = payload.vars;
				syncEnvDrafts(envVars);
			}
			notify('Saved environment keys to .env');
			await recheckHealth();
		} catch {
			notify('Network error saving environment keys', 'err');
		} finally {
			envSaving = false;
		}
	}

	// Custom reviewer tour builder state
	let reviewerSteps = $state<YswsReviewerTourStep[]>(
		untrack(() =>
			[...(data.initialConfig?.reviewerSteps ?? [])].sort(
				(a, b) => (a.order ?? 0) - (b.order ?? 0)
			)
		)
	);
	let editingStepId = $state<string | null>(null);
	let draftStepPage = $state<YswsTourPageId>('overview');
	let draftStepTitle = $state('');
	let draftStepBody = $state('');
	let draftStepSelector = $state('');
	let draftStepKbd = $state('');
	let draftStepAudience = $state<YswsTourAudience>('all');
	let draftStepImageUrl = $state('');
	let draftStepImageAlt = $state('');
	let tourImageFileEl = $state<HTMLInputElement | null>(null);
	let targetMenuOpen = $state(false);

	let draftTargetOptions = $derived(TOUR_TARGETS[draftStepPage]);
	let draftTargetLabel = $derived(
		draftTargetOptions.find((t) => t.value === draftStepSelector)?.label ?? draftTargetOptions[0].label
	);
	let draftSafeImage = $derived(draftStepImageUrl ? safeHref(draftStepImageUrl) : undefined);

	let liveBrandingPreview = $derived({
		mode: brandingMode,
		name: brandingName.trim() || 'URTK',
		iconDataUrl: pendingIconDataUrl === null ? undefined : pendingIconDataUrl || iconPreviewUrl || undefined,
		wordmarkDataUrl: data.initialConfig?.wordmarkUrl || undefined
	});

	// Optional GitHub App / PAT / Forge API settings (shown when Hardware Viewer is enabled)
	let gitAuthMode = $state<'app' | 'pat' | 'none'>(untrack(() => data.gitAuth?.mode ?? 'none'));
	let ghAppClientId = $state(untrack(() => data.gitAuth?.appClientId ?? ''));
	let ghAppId = $state(untrack(() => data.gitAuth?.appId ?? ''));
	let ghAppIssuerKind = $state<'client_id' | 'app_id'>(
		untrack(() => (data.gitAuth?.appClientId ? 'client_id' : data.gitAuth?.appId ? 'app_id' : 'client_id'))
	);
	let ghAppInstallationId = $state(untrack(() => data.gitAuth?.appInstallationId ?? ''));
	let ghPemFileEl = $state<HTMLInputElement | null>(null);
	let uploadingGhPem = $state(false);
	let pemDragActive = $state(false);
	let ghPemFilename = $state('');
	let ghPat = $state('');
	let glToken = $state('');
	let cbToken = $state('');
	let savingGitAuth = $state(false);
	let gitAuthSaveState = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let gitAuthSaveTimer: ReturnType<typeof setTimeout> | null = null;
	let lastSavedGitAuthKey = $state(
		untrack(() =>
			JSON.stringify({
				mode: data.gitAuth?.mode ?? 'none',
				issuerKind: data.gitAuth?.appClientId ? 'client_id' : data.gitAuth?.appId ? 'app_id' : 'client_id',
				clientId: (data.gitAuth?.appClientId ?? '').trim(),
				appId: (data.gitAuth?.appId ?? '').trim(),
				instId: (data.gitAuth?.appInstallationId ?? '').trim()
			})
		)
	);
	let savedGitAuthState = $state(
		untrack(() => ({
			hasAppPrivateKey: data.gitAuth?.hasAppPrivateKey ?? false,
			hasPat: data.gitAuth?.hasPat ?? false,
			hasGitlabToken: data.gitAuth?.hasGitlabToken ?? false,
			hasCodebergToken: data.gitAuth?.hasCodebergToken ?? false
		}))
	);

	async function uploadGhPemFile(file: File | null | undefined) {
		if (!file || uploadingGhPem) return;
		uploadingGhPem = true;
		try {
			const fd = new FormData();
			fd.set('file', file);
			const res = await fetch('/api/config/github-app-key', { method: 'POST', body: fd });
			const payload = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				filename?: string;
				error?: string;
			};
			if (!res.ok) {
				notify(payload.error || 'Could not upload private key', 'err');
				return;
			}
			savedGitAuthState = { ...savedGitAuthState, hasAppPrivateKey: true };
			ghPemFilename = payload.filename || file.name;
			notify('Private key saved securely (outside the repository, chmod 600).');
		} catch {
			notify('Network error uploading private key', 'err');
		} finally {
			uploadingGhPem = false;
			if (ghPemFileEl) ghPemFileEl.value = '';
		}
	}

	async function removeGhPemKey() {
		if (uploadingGhPem) return;
		uploadingGhPem = true;
		try {
			const res = await fetch('/api/config/github-app-key', { method: 'DELETE' });
			if (!res.ok) {
				notify('Could not remove private key', 'err');
				return;
			}
			savedGitAuthState = { ...savedGitAuthState, hasAppPrivateKey: false };
			ghPemFilename = '';
			notify('Removed saved private key.');
		} catch {
			notify('Network error removing private key', 'err');
		} finally {
			uploadingGhPem = false;
		}
	}

	function buildGitAuthUpdates(): { updates: Record<string, string | null>; snapKey: string } {
		const updates: Record<string, string | null> = {};
		const nextSnap = {
			mode: gitAuthMode,
			issuerKind: ghAppIssuerKind,
			clientId: ghAppClientId.trim(),
			appId: ghAppId.trim(),
			instId: ghAppInstallationId.trim()
		};
		const snapKey = JSON.stringify(nextSnap);
		if (gitAuthMode === 'app') {
			const prev = JSON.parse(lastSavedGitAuthKey) as typeof nextSnap;
			if (
				prev.mode !== nextSnap.mode ||
				prev.issuerKind !== nextSnap.issuerKind ||
				prev.clientId !== nextSnap.clientId ||
				prev.appId !== nextSnap.appId ||
				prev.instId !== nextSnap.instId
			) {
				if (ghAppIssuerKind === 'client_id') {
					updates.GITHUB_APP_CLIENT_ID = nextSnap.clientId || null;
					updates.GITHUB_APP_ID = null;
				} else {
					updates.GITHUB_APP_ID = nextSnap.appId || null;
					updates.GITHUB_APP_CLIENT_ID = null;
				}
				updates.GITHUB_APP_INSTALLATION_ID = nextSnap.instId || null;
			}
		}
		if (gitAuthMode === 'pat' && ghPat.trim()) updates.GITHUB_TOKEN = ghPat.trim();
		if (glToken.trim()) updates.GITLAB_TOKEN = glToken.trim();
		if (cbToken.trim()) updates.CODEBERG_TOKEN = cbToken.trim();
		return { updates, snapKey };
	}

	async function saveGitAuthSettings(silent = false) {
		if (gitAuthSaveTimer) {
			clearTimeout(gitAuthSaveTimer);
			gitAuthSaveTimer = null;
		}
		const { updates, snapKey } = buildGitAuthUpdates();
		if (Object.keys(updates).length === 0) return;
		if (savingGitAuth) return;
		savingGitAuth = true;
		gitAuthSaveState = 'saving';
		try {
			const res = await fetch('/api/config/env', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ updates })
			});
			const payload = (await res.json().catch(() => ({}))) as {
				vars?: EnvRow[];
				error?: string;
			};
			if (!res.ok) {
				gitAuthSaveState = 'error';
				if (!silent) notify(payload.error || 'Failed to save API settings', 'err');
				return;
			}
			const map = new Map((payload.vars ?? []).map((v) => [v.key, v]));
			savedGitAuthState = {
				...savedGitAuthState,
				hasPat: Boolean(map.get('GITHUB_TOKEN')?.isSet),
				hasGitlabToken: Boolean(map.get('GITLAB_TOKEN')?.isSet),
				hasCodebergToken: Boolean(map.get('CODEBERG_TOKEN')?.isSet)
			};
			lastSavedGitAuthKey = snapKey;
			if (updates.GITHUB_TOKEN) ghPat = '';
			if (updates.GITLAB_TOKEN) glToken = '';
			if (updates.CODEBERG_TOKEN) cbToken = '';
			gitAuthSaveState = 'saved';
		} catch {
			gitAuthSaveState = 'error';
			if (!silent) notify('Network error saving API settings', 'err');
		} finally {
			savingGitAuth = false;
		}
	}

	$effect(() => {
		const { updates } = buildGitAuthUpdates();
		if (Object.keys(updates).length === 0) return;
		if (gitAuthSaveTimer) clearTimeout(gitAuthSaveTimer);
		gitAuthSaveTimer = setTimeout(() => {
			void saveGitAuthSettings(true);
		}, 600);
		return () => {
			if (gitAuthSaveTimer) {
				clearTimeout(gitAuthSaveTimer);
				gitAuthSaveTimer = null;
			}
		};
	});

	let configurableModules = $state<ExternalModuleSummary[]>(
		untrack(() => (data.configurableModules ?? []) as ExternalModuleSummary[])
	);

	function updateModuleFieldStatuses(moduleId: string, next: Record<string, ModuleFieldStatus>) {
		configurableModules = configurableModules.map((m) => {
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

	let showGitAuthStep = $derived(liveHwViewer.ok || liveHwViewer.mode !== 'disabled');

	let STEPS = $derived([
		{ id: 'system', title: 'System check', short: 'Services & connector' },
		...(showGitAuthStep
			? [{ id: 'git_auth', title: 'GitHub & APIs', short: 'Optional rate limits' }]
			: []),
		{ id: 'branding', title: 'Program branding', short: 'Name & logo' },
		{ id: 'policy', title: 'Queue & policy', short: 'Workflow defaults' },
		{ id: 'checklist', title: "Reviewer's checklist", short: 'Starter items' },
		{ id: 'tour', title: 'Reviewer tour', short: 'Steps & screenshots' },
		...configurableModules.map((m) => ({
			id: `mod:${m.id}`,
			title: m.setup?.title || m.name,
			short: `Optional · ${m.category}`
		})),
		{ id: 'launch', title: 'Ready to launch', short: 'Save & go live' }
	]);

	let activeStep = $derived(STEPS[Math.min(stepIndex, STEPS.length - 1)]);
	let activeModuleStep = $derived(
		activeStep?.id.startsWith('mod:')
			? configurableModules.find((m) => `mod:${m.id}` === activeStep.id) ?? null
			: null
	);
	let isLastStep = $derived(stepIndex === STEPS.length - 1);

	let connectedServicesCount = $derived(
		(liveDb.connected || data.usingMock ? 1 : 0) +
			(liveEngine.ok ? 1 : 0) +
			(liveHwViewer.ok ? 1 : 0)
	);

	function notify(text: string, tone: 'ok' | 'err' = 'ok') {
		statusMsg = { text, tone };
		if (toastTimer) clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			if (statusMsg?.text === text) statusMsg = null;
		}, 2800);
	}

	function toggleTheme() {
		const prefs = loadPreferences();
		const next = theme === 'light' ? 'dark' : 'light';
		savePreferences({ ...prefs, theme: next });
		theme = applyThemePreference(next);
	}

	function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
	}

	function slugKey(raw: string): string {
		return raw
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '_')
			.replace(/^_+|_+$/g, '')
			.slice(0, 48);
	}

	function targetLabel(pageId: YswsTourPageId, selector?: string): string {
		if (!selector) return 'Centered card';
		return TOUR_TARGETS[pageId].find((t) => t.value === selector)?.label ?? selector;
	}

	function audienceLabel(aud?: YswsTourAudience): string {
		if (aud === 'elevated') return '2nd pass & POC';
		if (aud === 'first_pass') return '1st pass only';
		return 'Everyone';
	}

	function resetTourDraft() {
		editingStepId = null;
		draftStepTitle = '';
		draftStepBody = '';
		draftStepSelector = '';
		draftStepKbd = '';
		draftStepAudience = 'all';
		draftStepImageUrl = '';
		draftStepImageAlt = '';
	}

	function editTourStep(step: YswsReviewerTourStep) {
		editingStepId = step.id;
		draftStepPage = step.page;
		draftStepTitle = step.title;
		draftStepBody = step.body;
		draftStepSelector = step.selector ?? '';
		draftStepKbd = step.kbd ?? '';
		draftStepAudience = step.audience ?? 'all';
		draftStepImageUrl = step.imageUrl ?? '';
		draftStepImageAlt = step.imageAlt ?? '';
	}

	function handleTourImageUpload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
			notify('Use a PNG, JPEG, or WEBP image', 'err');
			input.value = '';
			return;
		}
		if (file.size > 380_000) {
			notify('Screenshot must be under 380 KB', 'err');
			input.value = '';
			return;
		}
		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === 'string') {
				draftStepImageUrl = reader.result;
			}
		};
		reader.readAsDataURL(file);
		input.value = '';
	}

	function saveTourDraftStep() {
		const title = draftStepTitle.trim();
		if (!title) {
			notify('Enter a title for this step', 'err');
			return;
		}
		const imgTrimmed = draftStepImageUrl.trim();
		if (imgTrimmed && !safeHref(imgTrimmed) && !imgTrimmed.startsWith('data:image/')) {
			notify('Image must be an uploaded PNG/JPEG/WEBP or an https:// URL', 'err');
			return;
		}
		const id = editingStepId || `${slugKey(title) || 'step'}_${Date.now().toString(36).slice(-4)}`;
		const nextOrder = editingStepId
			? (reviewerSteps.find((s) => s.id === editingStepId)?.order ?? (reviewerSteps.length + 1) * 10)
			: (reviewerSteps.length + 1) * 10;

		const nextStep: YswsReviewerTourStep = {
			id,
			page: draftStepPage,
			title,
			body: draftStepBody.trim(),
			...(imgTrimmed ? { imageUrl: imgTrimmed } : {}),
			...(draftStepImageAlt.trim() ? { imageAlt: draftStepImageAlt.trim() } : {}),
			...(draftStepSelector ? { selector: draftStepSelector } : {}),
			...(draftStepKbd.trim() ? { kbd: draftStepKbd.trim() } : {}),
			audience: draftStepAudience,
			order: nextOrder
		};

		if (editingStepId) {
			reviewerSteps = reviewerSteps.map((s) => (s.id === editingStepId ? nextStep : s));
			notify('Updated tour step (remember to save on the last step)');
		} else {
			if (reviewerSteps.length >= 25) {
				notify('Maximum of 25 custom tour steps reached', 'err');
				return;
			}
			reviewerSteps = [...reviewerSteps, nextStep];
			notify('Added tour step (remember to save on the last step)');
		}
		resetTourDraft();
	}

	function moveTourStep(index: number, delta: -1 | 1) {
		const target = index + delta;
		if (target < 0 || target >= reviewerSteps.length) return;
		const copy = [...reviewerSteps];
		const [item] = copy.splice(index, 1);
		copy.splice(target, 0, item);
		reviewerSteps = copy.map((s, i) => ({ ...s, order: (i + 1) * 10 }));
	}

	function removeTourStep(id: string) {
		reviewerSteps = reviewerSteps.filter((s) => s.id !== id).map((s, i) => ({ ...s, order: (i + 1) * 10 }));
		if (editingStepId === id) resetTourDraft();
	}

	onMount(() => {
		const prefs = loadPreferences();
		theme = applyThemePreference(prefs.theme);
		const onDocClick = () => {
			targetMenuOpen = false;
		};
		const onDocKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				targetMenuOpen = false;
				if (envModalOpen) envModalOpen = false;
			}
		};
		window.addEventListener('click', onDocClick);
		window.addEventListener('keydown', onDocKey);
		return () => {
			if (toastTimer) clearTimeout(toastTimer);
			window.removeEventListener('click', onDocClick);
			window.removeEventListener('keydown', onDocKey);
		};
	});

	async function recheckHealth() {
		if (checkingHealth) return;
		checkingHealth = true;
		try {
			const res = await fetch('/api/health', { cache: 'no-store' });
			if (res.ok) {
				const payload = (await res.json()) as {
					database?: { configured: boolean; connected: boolean };
					engine?: { ok: boolean };
				};
				if (payload.database) liveDb = { ...liveDb, ...payload.database };
				if (payload.engine) liveEngine = { ok: payload.engine.ok };
				notify('Health checks refreshed');
			} else {
				notify('Health check returned an error', 'err');
			}
		} catch {
			notify('Could not reach /api/health', 'err');
		} finally {
			checkingHealth = false;
		}
	}

	function handleIconChange(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
			notify('Use a PNG, JPEG, or WEBP image', 'err');
			input.value = '';
			return;
		}
		if (file.size > 380_000) {
			notify('Icon must be under 380 KB', 'err');
			input.value = '';
			return;
		}
		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === 'string') {
				pendingIconDataUrl = reader.result;
				iconPreviewUrl = reader.result;
			}
		};
		reader.readAsDataURL(file);
		input.value = '';
	}

	async function addChecklistItem(item: {
		key: string;
		label: string;
		kind: 'both' | 'hardware' | 'software';
		description?: string;
		required?: boolean;
	}) {
		const cleanKey = slugKey(item.key || item.label);
		if (!cleanKey || !item.label.trim()) return;
		if (checklist.some((c) => c.key === cleanKey)) {
			notify(`"${item.label}" is already on the checklist`);
			return;
		}
		addingItem = true;
		try {
			const res = await fetch('/api/checklist', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					key: cleanKey,
					label: item.label.trim(),
					kind: item.kind,
					description: item.description,
					required: item.required ?? true,
					sortOrder: (checklist.length + 1) * 10
				})
			});
			const payload = (await res.json().catch(() => ({}))) as { item?: RubricRow; error?: string };
			if (!res.ok || !payload.item) {
				notify(payload.error || 'Could not add checklist item', 'err');
				return;
			}
			checklist = [...checklist, payload.item];
			newItemLabel = '';
			notify('Added checklist item');
		} catch {
			notify('Network error adding checklist item', 'err');
		} finally {
			addingItem = false;
		}
	}

	async function applyStarterPack(pack: 'hardware' | 'software') {
		const source = pack === 'hardware' ? HARDWARE_STARTER : SOFTWARE_STARTER;
		let added = 0;
		for (const item of source) {
			if (checklist.some((c) => c.key === item.key)) continue;
			await addChecklistItem(item);
			added++;
		}
		if (added === 0) notify(`All ${pack} starter items are already present`);
	}

	async function removeChecklistItem(id: string) {
		try {
			const res = await fetch(`/api/checklist?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
			if (!res.ok) {
				const payload = (await res.json().catch(() => ({}))) as { error?: string };
				notify(payload.error || 'Could not remove item', 'err');
				return;
			}
			checklist = checklist.filter((c) => c.id !== id);
			notify('Removed item');
		} catch {
			notify('Network error removing item', 'err');
		}
	}

	async function saveSetup(destination: 'overview' | 'tour' | 'config') {
		if (saving) return;
		saving = true;
		try {
			const currentRes = await fetch('/api/config', { cache: 'no-store' });
			const currentJson = currentRes.ok
				? ((await currentRes.json()) as { override?: YswsConfigOverride | null })
				: { override: null };
			const baseOverride = currentJson.override ?? {};

			const nextBranding: NonNullable<YswsConfigOverride['branding']> = {
				...(baseOverride.branding ?? {}),
				mode: brandingMode,
				name: brandingName.trim() || 'URTK'
			};
			if (pendingIconDataUrl === null) {
				delete nextBranding.iconDataUrl;
			} else if (typeof pendingIconDataUrl === 'string') {
				nextBranding.iconDataUrl = pendingIconDataUrl;
			}

			const payload: YswsConfigOverride = {
				...baseOverride,
				id: slugKey(programId) || 'default',
				name: programName.trim() || 'URTK Default',
				branding: nextBranding,
				review: {
					...(baseOverride.review ?? {}),
					preventSelfReview
				},
				queue: {
					...(baseOverride.queue ?? {}),
					showExpressQueue,
					showDateGroups
				},
				onboarding: {
					completed: true,
					completedAt: new Date().toISOString(),
					enabled: onboardingEnabled,
					allowSkip: onboardingAllowSkip,
					reviewerSteps: reviewerSteps.map((s, i) => ({ ...s, order: (i + 1) * 10 }))
				}
			};

			const saveRes = await fetch('/api/config', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(payload)
			});
			const saveJson = (await saveRes.json().catch(() => ({}))) as { error?: string };
			if (!saveRes.ok) {
				notify(saveJson.error || 'Could not save setup', 'err');
				return;
			}

			await invalidateAll();
			if (destination === 'tour') {
				resetAllTours();
				await goto('/');
			} else if (destination === 'config') {
				await goto('/config');
			} else {
				await goto('/');
			}
		} catch {
			notify('Network error saving setup', 'err');
		} finally {
			saving = false;
		}
	}

	function startReviewerTour() {
		resetAllTours();
		void goto('/');
	}
</script>

<svelte:head>
	<title>Setup Wizard — URTK</title>
</svelte:head>

<div class="ob-shell">
	<header class="ob-topbar">
		<div class="ob-top-left">
			<BrandMark branding={data.isElevated ? liveBrandingPreview : data.branding} />
			<span class="ob-crumb-sep" aria-hidden="true">/</span>
			<span class="ob-crumb">Setup</span>
			{#if data.onboardingCompleted}
				<span class="ob-pill is-ok">Configured</span>
			{:else if data.usingMock}
				<span class="ob-pill is-info">Demo</span>
			{/if}
		</div>

		<nav class="ob-top-nav" aria-label="Setup navigation">
			<a class="ob-nav-link" href="/">Overview</a>
			<a class="ob-nav-link" href="/queue">Queue</a>
			<a class="ob-nav-link" href="/docs">Docs</a>
			<button
				type="button"
				class="ob-icon-btn"
				onclick={toggleTheme}
				aria-label="Toggle color theme"
				title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
			>
				{#if theme === 'light'}
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
				{:else}
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
				{/if}
			</button>
			<a class="ob-me" href="/settings" title="{data.reviewerName} — Settings">
				{#if data.reviewerAvatarUrl}
					<img src={data.reviewerAvatarUrl} alt={data.reviewerName} />
				{:else}
					{initials(data.reviewerName)}
				{/if}
			</a>
		</nav>
	</header>

	<main class="ob-scroll">
		<div class="ob-inner">
			{#if !data.isElevated}
				<section class="ob-tray ob-locked">
					<div class="ob-tray-head">
						<h2>Organizer setup</h2>
						<span class="ob-pill">Restricted</span>
					</div>
					<div class="ob-tray-body ob-locked-body">
						<h1>Welcome to URTK</h1>
						<p>
							Program setup is reserved for Second-pass reviewers, POCs, and Organizers.
							Ready to learn the review workspace instead?
						</p>
						<div class="ob-actions-inline">
							<button type="button" class="ob-btn-primary" onclick={startReviewerTour}>
								Start reviewer tour
							</button>
							<a class="ob-btn" href="/queue">Open Queue</a>
							<a class="ob-btn" href="/settings">Settings</a>
						</div>
					</div>
				</section>
			{:else if data.requiresSetupPassword}
				<section class="ob-tray ob-setup-gate">
					<div class="ob-tray-head">
						<span class="ob-gate-title">
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
							<h2>First-time setup locked</h2>
						</span>
						<span class="ob-pill">Admin only</span>
					</div>
					<form class="ob-tray-body ob-gate-body" onsubmit={submitSetupPassword}>
						<h1>Enter setup password</h1>
						<p>
							URTK generated a temporary setup password when the server booted and printed it
							below the startup logs in the terminal. Other pages return <code>404</code> until
							onboarding finishes.
						</p>
						<div class="ob-gate-input-row">
							<div class="ob-gate-field">
								<input
									type={showSetupPassword ? 'text' : 'password'}
									class="ob-input ob-gate-input"
									placeholder="XXXX-XXXX-XXXX-XXXX"
									bind:value={setupPassword}
									autocomplete="off"
									spellcheck="false"
									aria-label="Setup password"
									disabled={unlockingSetup}
								/>
								<button
									type="button"
									class="ob-gate-eye"
									onclick={() => (showSetupPassword = !showSetupPassword)}
									aria-label={showSetupPassword ? 'Hide setup password' : 'Show setup password'}
								>
									{#if showSetupPassword}
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>
									{:else}
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
									{/if}
								</button>
							</div>
							<button type="submit" class="ob-btn-primary ob-gate-submit" disabled={unlockingSetup}>
								{unlockingSetup ? 'Checking…' : 'Unlock setup'}
							</button>
						</div>
						{#if setupUnlockError}
							<p class="ob-gate-err" role="alert">{setupUnlockError}</p>
						{/if}
					</form>
				</section>
			{:else}
				<div class="ob-hero">
					<div>
						<span class="ob-eyebrow">Organizer onboarding</span>
						<h1>Set up your review workspace</h1>
						<p>Configure connector health, branding, policy defaults, checklist items, and custom reviewer tour steps.</p>
					</div>
					{#if statusMsg}
						<span class="ob-toast" class:is-err={statusMsg.tone === 'err'} role="status">
							{statusMsg.text}
						</span>
					{/if}
				</div>

				<div class="ob-layout">
					<aside class="ob-steps" aria-label="Setup steps">
						{#each STEPS as s, i (s.id)}
							{@const active = i === stepIndex}
							{@const done = i < stepIndex}
							<button
								type="button"
								class="ob-step"
								class:is-active={active}
								class:is-done={done}
								onclick={() => (stepIndex = i)}
							>
								<span class="ob-step-num num">
									{#if done}
										<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
									{:else}
										{i + 1}
									{/if}
								</span>
								<span class="ob-step-copy">
									<strong>{s.title}</strong>
									<small>{s.short}</small>
								</span>
							</button>
						{/each}
					</aside>

					<section class="ob-stage">
						<div class="ob-tray">
							<div class="ob-tray-head">
								<h2>{activeStep.title}</h2>
								<span class="ob-pill num">Step {stepIndex + 1} of {STEPS.length}</span>
							</div>

							<div class="ob-tray-body">
								{#if activeStep.id === 'system'}
									<div class="ob-status-grid">
										<div class="ob-status-card">
											<div class="ob-status-top">
												<strong>Host Connector</strong>
												<span
													class="ob-badge"
													class:is-ok={liveDb.connected}
													class:is-info={!liveDb.connected && data.usingMock}
													class:is-warn={!liveDb.connected && !data.usingMock}
												>
													{liveDb.connected ? 'Connected' : data.usingMock ? 'Mock mode' : liveDb.configured ? 'Unreachable' : 'Not set'}
												</span>
											</div>
											<p>
												{#if liveDb.connected}
													Live database / connector responded cleanly.
												{:else if data.usingMock}
													Running with offline mock ships (<code>URTK_USE_MOCK=1</code>).
												{:else if liveDb.configured}
													{liveDb.error || 'Check connector credentials and network access.'}
												{:else}
													Set <code>URTK_CONNECTOR</code> to load live submissions from your YSWS backend.
												{/if}
											</p>
										</div>

										<div class="ob-status-card">
											<div class="ob-status-top">
												<strong>Verification Engine</strong>
												<span class="ob-badge" class:is-ok={liveEngine.ok} class:is-idle={!liveEngine.ok}>
													{liveEngine.ok ? 'Online' : 'Optional'}
												</span>
											</div>
											<p>
												{liveEngine.ok
													? 'Automated diff, precheck, and inspect workers are reachable.'
													: 'Optional sidecar for diffs and automated prechecks (URTK_ENGINE_URL).'}
											</p>
										</div>

										<div class="ob-status-card">
											<div class="ob-status-top">
												<strong>Hardware Viewer</strong>
												<span class="ob-badge" class:is-ok={liveHwViewer.ok} class:is-idle={!liveHwViewer.ok}>
													{liveHwViewer.ok ? 'Ready' : 'Optional'}
												</span>
											</div>
											<p>
												{liveHwViewer.ok
													? `Active (${liveHwViewer.mode} mode) for KiCad, STEP, and Gerber inspection.`
													: 'Optional 3D CAD/PCB viewer sidecar for hardware YSWS programs.'}
											</p>
										</div>

										<div class="ob-status-card">
											<div class="ob-status-top">
												<strong>External Modules</strong>
												<span class="ob-badge" class:is-ok={data.loadedModules.length > 0} class:is-idle={data.loadedModules.length === 0}>
													{data.loadedModules.length} loaded
												</span>
											</div>
											<p>
												{#if data.loadedModules.length > 0}
													{data.loadedModules.map((m) => m.name).join(', ')}
												{:else}
													Load optional tracker or past-project modules via <code>URTK_MODULES</code>.
												{/if}
											</p>
										</div>
									</div>

									<div class="ob-inline-bar">
										<span class="ob-muted">
											{connectedServicesCount}/3 core services online. You can finish setup now and connect optional services later in Program Config.
										</span>
										<div class="ob-actions-inline">
											<button type="button" class="ob-btn" onclick={recheckHealth} disabled={checkingHealth}>
												{checkingHealth ? 'Checking…' : 'Re-check health'}
											</button>
											<button type="button" class="ob-btn" onclick={openEnvModal}>
												Environment keys
											</button>
										</div>
									</div>

								{:else if activeStep.id === 'git_auth'}
									<div class="ob-form">
										<p class="ob-muted" style="margin: 0 0 6px;">
											Optional. Controls how the Hardware Viewer authenticates to public repositories. Priority order: <strong>GitHub App</strong> → <strong>PAT</strong> → <strong>Anonymous (60 req/hr)</strong>. You can skip this step and configure it later in Environment keys.
										</p>
										<div class="ob-row">
											<div class="ob-row-copy">
												<strong>GitHub API auth</strong>
												<span>Choose an isolated GitHub App, a personal token, or no auth</span>
											</div>
											<DragSegment
												options={GIT_AUTH_OPTIONS}
												value={gitAuthMode}
												ariaLabel="GitHub API auth mode"
												onchange={(v) => (gitAuthMode = v as 'app' | 'pat' | 'none')}
											/>
										</div>

										{#if gitAuthMode === 'app'}
											<div class="ob-row" style="flex-direction: column; align-items: stretch; gap: 8px;">
												<div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
													<label class="ob-field-label" for="ob-gh-issuer">
														{ghAppIssuerKind === 'client_id' ? 'Client ID (recommended)' : 'App ID'}
													</label>
													<DragSegment
														options={GH_ISSUER_OPTIONS}
														value={ghAppIssuerKind}
														ariaLabel="GitHub App identifier type"
														onchange={(v) => (ghAppIssuerKind = v as 'client_id' | 'app_id')}
													/>
												</div>
												{#if ghAppIssuerKind === 'client_id'}
													<input
														id="ob-gh-issuer"
														class="ob-input"
														style="width: 100%;"
														placeholder="e.g. Iv23li…"
														bind:value={ghAppClientId}
													/>
												{:else}
													<input
														id="ob-gh-issuer"
														class="ob-input"
														style="width: 100%;"
														placeholder="e.g. 1234567"
														bind:value={ghAppId}
													/>
												{/if}
											</div>
											<div class="ob-row" style="flex-direction: column; align-items: stretch; gap: 6px;">
												<label class="ob-field-label" for="ob-gh-inst-id">Installation ID</label>
												<input
													id="ob-gh-inst-id"
													class="ob-input"
													style="width: 100%;"
													placeholder="e.g. 123456789 (from github.com/settings/installations/<ID>)"
													bind:value={ghAppInstallationId}
												/>
											</div>
											<div
												class="ob-row"
												role="region"
												aria-label="GitHub App private key upload"
												style="align-items: center; gap: 12px;"
												ondragover={(e) => {
													e.preventDefault();
													pemDragActive = true;
												}}
												ondragleave={() => (pemDragActive = false)}
												ondrop={(e) => {
													e.preventDefault();
													pemDragActive = false;
													void uploadGhPemFile(e.dataTransfer?.files?.[0]);
												}}
											>
												<div class="ob-row-copy">
													<strong style="display: inline-flex; align-items: center; gap: 8px;">
														Private key (.pem)
														{#if savedGitAuthState.hasAppPrivateKey}
															<span class="ob-badge is-ok">Uploaded</span>
														{/if}
													</strong>
													<span>
														{#if savedGitAuthState.hasAppPrivateKey}
															{ghPemFilename ? `${ghPemFilename} saved securely on the server.` : 'Key stored securely outside the repository (chmod 600).'}
														{:else}
															Upload or drop the <code>.pem</code> file downloaded from GitHub (stored outside the repo, chmod 600).
														{/if}
													</span>
												</div>
												<div class="ob-actions-inline" style={pemDragActive ? 'outline: 2px dashed var(--fg); outline-offset: 4px; border-radius: 10px;' : ''}>
													<input
														bind:this={ghPemFileEl}
														type="file"
														accept=".pem,.key"
														hidden
														onchange={(e) => void uploadGhPemFile((e.currentTarget as HTMLInputElement).files?.[0])}
													/>
													{#if savedGitAuthState.hasAppPrivateKey}
														<button type="button" class="ob-btn" onclick={removeGhPemKey} disabled={uploadingGhPem}>
															Remove
														</button>
													{/if}
													<button
														type="button"
														class="ob-btn"
														onclick={() => ghPemFileEl?.click()}
														disabled={uploadingGhPem}
													>
														{uploadingGhPem ? 'Uploading…' : savedGitAuthState.hasAppPrivateKey ? 'Replace .pem' : 'Upload .pem'}
													</button>
												</div>
											</div>
										{:else if gitAuthMode === 'pat'}
											<div class="ob-row" style="flex-direction: column; align-items: stretch; gap: 6px;">
												<label class="ob-field-label" for="ob-gh-pat">
													GitHub Personal Access Token {#if savedGitAuthState.hasPat}<span class="ob-badge is-ok">Set</span>{/if}
												</label>
												<input
													id="ob-gh-pat"
													type="password"
													class="ob-input"
													style="width: 100%;"
													placeholder={savedGitAuthState.hasPat ? 'Leave blank to keep saved token' : 'ghp_… (public read-only)'}
													bind:value={ghPat}
												/>
											</div>
										{:else}
											<div class="ob-status-card">
												<div class="ob-status-top">
													<strong>Anonymous mode</strong>
													<span class="ob-badge is-idle">60 req/hr</span>
												</div>
												<p>Works without any account or token for small reviews. You can switch to a GitHub App or PAT anytime in Environment keys.</p>
											</div>
										{/if}

										<div class="ob-row" style="flex-direction: column; align-items: stretch; gap: 6px; border-top: 1px solid var(--border); padding-top: 12px; margin-top: 4px;">
											<span class="ob-field-label">Other Git hosts (optional)</span>
											<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; width: 100%;">
												<input
													type="password"
													class="ob-input"
													style="width: 100%;"
													placeholder={savedGitAuthState.hasGitlabToken ? 'GitLab token (saved)' : 'GitLab read_api token'}
													bind:value={glToken}
												/>
												<input
													type="password"
													class="ob-input"
													style="width: 100%;"
													placeholder={savedGitAuthState.hasCodebergToken ? 'Codeberg token (saved)' : 'Codeberg read token'}
													bind:value={cbToken}
												/>
											</div>
										</div>

										<div class="ob-inline-bar">
											<span class="ob-muted">
												Stored only in your server's <code>.env</code> (never sent to browsers). Changes autosave.
											</span>
											{#if gitAuthSaveState === 'saving'}
												<span class="ob-badge is-idle">Saving…</span>
											{:else if gitAuthSaveState === 'saved'}
												<span class="ob-badge is-ok">Saved</span>
											{:else if gitAuthSaveState === 'error'}
												<span class="ob-badge is-idle">Save failed</span>
											{/if}
										</div>
									</div>

								{:else if activeStep.id === 'branding'}
									<div class="ob-form">
										<div class="ob-row">
											<div class="ob-row-copy">
												<strong>Display mode</strong>
												<span>Choose an icon beside your name or a wide wordmark</span>
											</div>
											<DragSegment
												options={BRANDING_OPTIONS}
												value={brandingMode}
												ariaLabel="Branding mode"
												onchange={(v) => (brandingMode = v as YswsBrandingMode)}
											/>
										</div>

										<div class="ob-row">
											<div class="ob-row-copy">
												<strong>Topbar label</strong>
												<span>Short YSWS name displayed in navigation</span>
											</div>
											<input class="ob-input" type="text" bind:value={brandingName} placeholder="My YSWS" />
										</div>

										<div class="ob-row">
											<div class="ob-row-copy">
												<strong>Program name</strong>
												<span>Human-readable title saved with config exports</span>
											</div>
											<input class="ob-input" type="text" bind:value={programName} placeholder="Summer Hardware YSWS" />
										</div>

										<div class="ob-row">
											<div class="ob-row-copy">
												<strong>Program ID</strong>
												<span>Short slug identifier (letters, numbers, underscores)</span>
											</div>
											<input class="ob-input" type="text" bind:value={programId} placeholder="default" />
										</div>

										{#if brandingMode === 'icon_text'}
											<div class="ob-row">
												<div class="ob-row-copy">
													<strong>Square icon (1:1)</strong>
													<span>PNG, JPEG, or WEBP under 380 KB</span>
												</div>
												<div class="ob-actions-inline">
													<input
														bind:this={iconFileEl}
														type="file"
														accept="image/png,image/jpeg,image/webp"
														class="ob-hidden-file"
														onchange={handleIconChange}
													/>
													<button type="button" class="ob-btn" onclick={() => iconFileEl?.click()}>
														Upload icon
													</button>
													{#if liveBrandingPreview.iconDataUrl}
														<button
															type="button"
															class="ob-btn-ghost"
															onclick={() => {
																pendingIconDataUrl = null;
																iconPreviewUrl = '';
															}}
														>
															Remove
														</button>
													{/if}
												</div>
											</div>
										{/if}

										<div class="ob-preview-box">
											<span class="ob-muted">Live topbar preview</span>
											<BrandMark branding={liveBrandingPreview} />
										</div>
									</div>

								{:else if activeStep.id === 'policy'}
									<div class="ob-form">
										<div class="ob-row">
											<div class="ob-row-copy">
												<strong>Prevent self-review</strong>
												<span>Block reviewers from claiming, checking, flagging, deciding, or reopening their own ships</span>
											</div>
											<DragToggle
												checked={preventSelfReview}
												ariaLabel="Prevent self-review"
												onchange={(v) => (preventSelfReview = v)}
											/>
										</div>

										<div class="ob-row">
											<div class="ob-row-copy">
												<strong>Show Express Queue</strong>
												<span>Pin recent same-reviewer resubmissions to the top of the review queue</span>
											</div>
											<DragToggle
												checked={showExpressQueue}
												ariaLabel="Show Express Queue"
												onchange={(v) => (showExpressQueue = v)}
											/>
										</div>

										<div class="ob-row">
											<div class="ob-row-copy">
												<strong>Group queue by submission day</strong>
												<span>Organize pending ships inside clean date cards sorted oldest day first</span>
											</div>
											<DragToggle
												checked={showDateGroups}
												ariaLabel="Group queue by submission day"
												onchange={(v) => (showDateGroups = v)}
											/>
										</div>
									</div>

								{:else if activeStep.id === 'checklist'}
									<div class="ob-checklist-top">
										<div class="ob-actions-inline">
											<button type="button" class="ob-btn" disabled={addingItem} onclick={() => applyStarterPack('hardware')}>
												+ Hardware essentials
											</button>
											<button type="button" class="ob-btn" disabled={addingItem} onclick={() => applyStarterPack('software')}>
												+ Software essentials
											</button>
										</div>
										<span class="ob-pill num">{checklist.length} item{checklist.length === 1 ? '' : 's'}</span>
									</div>

									<form
										class="ob-add-row"
										onsubmit={(e) => {
											e.preventDefault();
											void addChecklistItem({
												key: newItemLabel,
												label: newItemLabel,
												kind: newItemKind,
												required: newItemRequired
											});
										}}
									>
										<input
											class="ob-input is-grow"
											type="text"
											bind:value={newItemLabel}
											placeholder="Add a checklist item (e.g. Demo video linked in README)"
										/>
										<DragSegment
											options={KIND_OPTIONS}
											value={newItemKind}
											ariaLabel="Checklist item project type"
											onchange={(v) => (newItemKind = v as 'both' | 'hardware' | 'software')}
										/>
										<button type="submit" class="ob-btn-primary" disabled={addingItem || !newItemLabel.trim()}>
											Add
										</button>
									</form>

									<div class="ob-checklist-list">
										{#if checklist.length === 0}
											<div class="ob-empty">No checklist items yet. Add one above or apply a starter pack.</div>
										{:else}
											{#each checklist as item (item.id)}
												<div class="ob-check-row">
													<div class="ob-check-copy">
														<strong>{item.label}</strong>
														<small>{item.kind === 'both' ? 'All ships' : item.kind} · {item.required ? 'Required' : 'Optional'}</small>
													</div>
													<button
														type="button"
														class="ob-btn-ghost"
														onclick={() => removeChecklistItem(item.id)}
													>
														Remove
													</button>
												</div>
											{/each}
										{/if}
									</div>

								{:else if activeStep.id === 'tour'}
									<div class="ob-form ob-tour-settings">
										<div class="ob-row">
											<div class="ob-row-copy">
												<strong>Enable reviewer onboarding tour</strong>
												<span>Auto-show the walkthrough once per page for new reviewers across this program</span>
											</div>
											<DragToggle
												checked={onboardingEnabled}
												ariaLabel="Enable reviewer onboarding tour"
												onchange={(v) => (onboardingEnabled = v)}
											/>
										</div>
										<div class="ob-row">
											<div class="ob-row-copy">
												<strong>Allow reviewers to skip</strong>
												<span>When off, reviewers must click through every step (Skip button, backdrop click, and Esc are locked)</span>
											</div>
											<DragToggle
												checked={onboardingAllowSkip}
												ariaLabel="Allow reviewers to skip onboarding"
												onchange={(v) => (onboardingAllowSkip = v)}
											/>
										</div>
									</div>

									<p class="ob-muted ob-tour-intro">
										Add custom walkthrough cards with screenshots for your program's reviewers. Custom steps appear first on the chosen page and respect audience targeting.
									</p>

									<div class="ob-tour-builder">
										<div class="ob-tour-row">
											<span class="ob-field-lbl">Show on page</span>
											<DragSegment
												options={TOUR_PAGE_OPTIONS}
												value={draftStepPage}
												ariaLabel="Tour step page"
												onchange={(v) => {
													draftStepPage = v as YswsTourPageId;
													draftStepSelector = '';
												}}
											/>
										</div>

										<div class="ob-tour-row">
											<span class="ob-field-lbl">Audience</span>
											<DragSegment
												options={TOUR_AUDIENCE_OPTIONS}
												value={draftStepAudience}
												ariaLabel="Tour step audience"
												onchange={(v) => (draftStepAudience = v as YswsTourAudience)}
											/>
										</div>

										<div class="ob-tour-grid2">
											<div class="ob-field">
												<span>Spotlight target</span>
												<div class="ob-dd-wrap">
													<button
														type="button"
														class="ob-dd-btn"
														class:is-open={targetMenuOpen}
														aria-haspopup="listbox"
														aria-expanded={targetMenuOpen}
														onclick={(e) => {
															e.stopPropagation();
															targetMenuOpen = !targetMenuOpen;
														}}
													>
														<span class="ob-dd-text">{draftTargetLabel}</span>
														<svg class="ob-dd-caret" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
													</button>
													{#if targetMenuOpen}
														<!-- svelte-ignore a11y_click_events_have_key_events -->
														<!-- svelte-ignore a11y_no_static_element_interactions -->
														<div class="ob-dd-menu" role="listbox" tabindex="-1" aria-label="Spotlight target" onclick={(e) => e.stopPropagation()}>
															{#each draftTargetOptions as opt (opt.value)}
																{@const selected = draftStepSelector === opt.value}
																<button
																	type="button"
																	role="option"
																	aria-selected={selected}
																	class="ob-dd-opt"
																	class:is-selected={selected}
																	onclick={() => {
																		draftStepSelector = opt.value;
																		targetMenuOpen = false;
																	}}
																>
																	<span>{opt.label}</span>
																	{#if selected}
																		<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
																	{/if}
																</button>
															{/each}
														</div>
													{/if}
												</div>
											</div>

											<label class="ob-field">
												<span>Shortcut badge (optional)</span>
												<input class="ob-input is-full" type="text" bind:value={draftStepKbd} placeholder="e.g. Alt + 1..7" />
											</label>
										</div>

										<label class="ob-field">
											<span>Step title</span>
											<input class="ob-input is-full" type="text" bind:value={draftStepTitle} placeholder="e.g. Check PCB silkscreen & DRC first" />
										</label>

										<label class="ob-field">
											<span>Guidance text</span>
											<textarea
												class="ob-textarea"
												rows="3"
												bind:value={draftStepBody}
												placeholder="Explain what reviewers should look for, common pitfalls, or your program's rubric expectations."
											></textarea>
										</label>

										<div class="ob-field">
											<span>Screenshot or diagram (optional)</span>
											<div class="ob-img-controls">
												<input
													bind:this={tourImageFileEl}
													type="file"
													accept="image/png,image/jpeg,image/webp"
													class="ob-hidden-file"
													onchange={handleTourImageUpload}
												/>
												<button type="button" class="ob-btn" onclick={() => tourImageFileEl?.click()}>
													Upload image
												</button>
												<input
													class="ob-input is-grow"
													type="url"
													bind:value={draftStepImageUrl}
													placeholder="…or paste an https:// screenshot URL"
												/>
												{#if draftStepImageUrl}
													<button
														type="button"
														class="ob-btn-ghost"
														onclick={() => {
															draftStepImageUrl = '';
															draftStepImageAlt = '';
														}}
													>
														Clear
													</button>
												{/if}
											</div>
										</div>

										{#if draftSafeImage || draftStepTitle.trim() || draftStepBody.trim()}
											<div class="ob-tour-preview">
												<div class="ob-prev-head">
													<span class="ob-pill is-info">Program guide</span>
													<span class="ob-muted">{draftStepPage} · {audienceLabel(draftStepAudience)}</span>
												</div>
												{#if draftSafeImage}
													<div class="ob-prev-img-wrap">
														<img src={draftSafeImage} alt={draftStepImageAlt || draftStepTitle || 'Step preview'} />
													</div>
												{/if}
												<strong>{draftStepTitle.trim() || 'Step title preview'}</strong>
												<p>{draftStepBody.trim() || 'Guidance text will appear here.'}</p>
												{#if draftStepKbd.trim()}
													<span class="ob-kbd">{draftStepKbd.trim()}</span>
												{/if}
											</div>
										{/if}

										<div class="ob-actions-inline">
											<button type="button" class="ob-btn-primary" onclick={saveTourDraftStep}>
												{editingStepId ? 'Update step' : 'Add tour step'}
											</button>
											{#if editingStepId}
												<button type="button" class="ob-btn-ghost" onclick={resetTourDraft}>
													Cancel edit
												</button>
											{/if}
										</div>
									</div>

									<div class="ob-checklist-list">
										{#if reviewerSteps.length === 0}
											<div class="ob-empty">No custom steps yet. Reviewers will see the built-in walkthrough until you add steps above.</div>
										{:else}
											{#each reviewerSteps as s, idx (s.id)}
												{@const thumbSrc = s.imageUrl ? safeHref(s.imageUrl) : undefined}
												<div class="ob-tour-item">
													{#if thumbSrc}
														<img class="ob-tour-thumb" src={thumbSrc} alt="" />
													{/if}
													<div class="ob-check-copy is-grow">
														<strong>{s.title}</strong>
														<small>
															{s.page} · {targetLabel(s.page, s.selector)} · {audienceLabel(s.audience)}
														</small>
													</div>
													<div class="ob-actions-inline">
														<button
															type="button"
															class="ob-btn-ghost"
															disabled={idx === 0}
															onclick={() => moveTourStep(idx, -1)}
															aria-label="Move step up"
														>↑</button>
														<button
															type="button"
															class="ob-btn-ghost"
															disabled={idx === reviewerSteps.length - 1}
															onclick={() => moveTourStep(idx, 1)}
															aria-label="Move step down"
														>↓</button>
														<button type="button" class="ob-btn-ghost" onclick={() => editTourStep(s)}>
															Edit
														</button>
														<button type="button" class="ob-btn-ghost" onclick={() => removeTourStep(s.id)}>
															Remove
														</button>
													</div>
												</div>
											{/each}
										{/if}
									</div>

								{:else if activeModuleStep && activeModuleStep.setup}
									<div class="ob-form">
										<div class="ob-inline-bar" style="border-top: 0; padding-top: 0; margin-bottom: 10px;">
											<span class="ob-muted">
												Optional external module (<strong>{activeModuleStep.name}</strong>). You can skip this step and update settings anytime under <a href="/config/modules">Program Config → Modules</a>.
											</span>
											<span
												class="ob-badge"
												class:is-ok={activeModuleStep.configured}
												class:is-idle={!activeModuleStep.configured}
											>
												{activeModuleStep.configured ? 'Configured' : 'Optional'}
											</span>
										</div>
										<ModuleSetupForm
											moduleId={activeModuleStep.id}
											setup={activeModuleStep.setup}
											fieldStatuses={activeModuleStep.fieldStatuses}
											hasTest={activeModuleStep.hasTest}
											onstatuschange={(next) =>
												updateModuleFieldStatuses(activeModuleStep.id, next)}
										/>
									</div>

								{:else}
									<div class="ob-summary">
										<div class="ob-summary-row">
											<span>Branding</span>
											<strong>{brandingName.trim() || 'URTK'} ({brandingMode === 'wordmark' ? 'Wordmark' : 'Icon + Name'})</strong>
										</div>
										<div class="ob-summary-row">
											<span>Self-review guard</span>
											<strong>{preventSelfReview ? 'Enabled' : 'Disabled'}</strong>
										</div>
										<div class="ob-summary-row">
											<span>Queue layout</span>
											<strong>
												{showExpressQueue ? 'Express Queue on' : 'Express Queue off'} · {showDateGroups ? 'Date cards on' : 'Flat list'}
											</strong>
										</div>
										<div class="ob-summary-row">
											<span>Reviewer's checklist</span>
											<strong class="num">{checklist.length} item{checklist.length === 1 ? '' : 's'}</strong>
										</div>
										<div class="ob-summary-row">
											<span>Reviewer onboarding</span>
											<strong>
												{onboardingEnabled ? 'Enabled' : 'Disabled'} · {onboardingAllowSkip ? 'Skippable' : 'Required'} · {reviewerSteps.length} custom step{reviewerSteps.length === 1 ? '' : 's'}
											</strong>
										</div>
										<div class="ob-summary-row">
											<span>Host connector</span>
											<strong>{liveDb.connected ? 'Connected' : data.usingMock ? 'Mock mode' : 'Pending setup'}</strong>
										</div>
									</div>

									<p class="ob-launch-note">
										Clicking <strong>Save &amp; open overview</strong> saves branding, queue/self-review policy, and your custom reviewer tour steps for the whole team, marks setup complete, and takes you to Overview.
									</p>

									<div class="ob-launch-grid">
										<button type="button" class="ob-btn" disabled={saving} onclick={() => saveSetup('tour')}>
											Save &amp; preview reviewer tour
										</button>
										<button type="button" class="ob-btn-ghost" disabled={saving} onclick={() => saveSetup('config')}>
											Fine-tune in Program Config
										</button>
									</div>
								{/if}
							</div>

							<div class="ob-tray-foot">
								<button
									type="button"
									class="ob-btn"
									disabled={stepIndex === 0}
									onclick={() => (stepIndex = Math.max(0, stepIndex - 1))}
								>
									Back
								</button>
								<div class="ob-dots" aria-hidden="true">
									{#each STEPS as s, i (s.id)}
										<span class="ob-dot" class:is-active={i === stepIndex}></span>
									{/each}
								</div>
								{#if !isLastStep}
									<button
										type="button"
										class="ob-btn-primary"
										disabled={savingGitAuth}
										onclick={async () => {
											if (activeStep.id === 'git_auth') {
												await saveGitAuthSettings(false);
											}
											stepIndex = Math.min(STEPS.length - 1, stepIndex + 1);
										}}
									>
										{savingGitAuth ? 'Saving…' : 'Continue'}
									</button>
								{:else}
									<button
										type="button"
										class="ob-btn-primary"
										disabled={saving}
										onclick={() => saveSetup('overview')}
									>
										{saving ? 'Saving…' : 'Save & open overview'}
									</button>
								{/if}
							</div>
						</div>
					</section>
				</div>
			{/if}
		</div>
	</main>

	{#if envModalOpen}
		<div
			class="ob-modal-backdrop"
			role="presentation"
			onclick={(e) => {
				if (e.target === e.currentTarget) closeEnvModal();
			}}
		>
			<div
				class="ob-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="ob-env-title"
			>
				<div class="ob-modal-head">
					<div class="ob-modal-title">
						<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<rect x="3" y="11" width="18" height="11" rx="2" />
							<path d="M7 11V7a5 5 0 0 1 10 0v4" />
						</svg>
						<h3 id="ob-env-title">Environment keys</h3>
						<span class="ob-pill mono">{envFile}</span>
					</div>
					<button
						type="button"
						class="ob-modal-close"
						aria-label="Close environment keys"
						onclick={closeEnvModal}
					>
						<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<line x1="18" y1="6" x2="6" y2="18" />
							<line x1="6" y1="6" x2="18" y2="18" />
						</svg>
					</button>
				</div>

				<div class="ob-modal-tools">
					<input
						class="ob-input ob-env-search"
						type="search"
						bind:value={envQuery}
						placeholder="Filter keys..."
						aria-label="Filter environment keys"
					/>
					{#if envGroupOptions.length > 2}
						<DragSegment
							options={envGroupOptions}
							bind:value={envGroupFilter}
							ariaLabel="Filter environment group"
						/>
					{/if}
				</div>

				<div class="ob-modal-body">
					<p class="ob-env-note">
						Allowlisted URTK keys only. Secret values are never sent back in plaintext — leave blank to keep the current value.
					</p>

					{#if envLoading}
						<div class="ob-env-empty">Loading environment keys…</div>
					{:else if envLoadError}
						<div class="ob-gate-err" role="alert">{envLoadError}</div>
					{:else if visibleEnvRows.length === 0}
						<div class="ob-env-empty">No matching environment keys.</div>
					{:else}
						<div class="ob-env-list">
							{#each visibleEnvRows as row (row.key)}
								<div class="ob-env-row">
									<div class="ob-env-meta">
										<div class="ob-env-meta-top">
											<strong>{row.label}</strong>
											<code>{row.key}</code>
											{#if row.isSet}
												<span class="ob-badge is-ok">
													{row.source === 'env_file' ? 'In .env' : 'From process'}
												</span>
											{:else}
												<span class="ob-badge is-idle">Unset</span>
											{/if}
											{#if row.secret}
												<span class="ob-badge is-info">Secret</span>
											{/if}
										</div>
										<span class="ob-env-desc">{row.description}</span>
									</div>
									<div class="ob-env-controls">
										{#if row.secret}
											<input
												class="ob-input ob-env-input"
												type="password"
												autocomplete="new-password"
												disabled={!!envClears[row.key]}
												placeholder={row.isSet
													? `Set (${row.masked}) — paste to replace`
													: row.placeholder}
												bind:value={envDrafts[row.key]}
												aria-label={row.key}
											/>
										{:else}
											<input
												class="ob-input ob-env-input"
												type="text"
												disabled={!!envClears[row.key]}
												placeholder={row.placeholder}
												bind:value={envDrafts[row.key]}
												aria-label={row.key}
											/>
										{/if}
										{#if row.isSet}
											<button
												type="button"
												class="ob-env-clear-btn"
												class:is-active={!!envClears[row.key]}
												onclick={() => (envClears[row.key] = !envClears[row.key])}
											>
												{envClears[row.key] ? 'Undo' : 'Clear'}
											</button>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>

				<div class="ob-modal-foot">
					<span class="ob-muted">
						{envPendingCount > 0 ? `${envPendingCount} unsaved change${envPendingCount === 1 ? '' : 's'}` : 'All changes saved'}
					</span>
					<div class="ob-actions-inline">
						<button type="button" class="ob-btn" onclick={closeEnvModal}>Close</button>
						<button
							type="button"
							class="ob-btn-primary"
							disabled={envSaving || envPendingCount === 0}
							onclick={saveEnvModal}
						>
							{envSaving ? 'Saving…' : envPendingCount > 0 ? `Save ${envPendingCount} change${envPendingCount === 1 ? '' : 's'}` : 'Saved'}
						</button>
					</div>
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	.ob-shell {
		height: 100vh;
		display: flex;
		flex-direction: column;
		background: var(--color-tray);
		color: var(--color-fg);
		font-family: var(--font-sans);
		overflow: hidden;
	}
	.ob-topbar {
		height: 48px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-shrink: 0;
	}
	.ob-top-left,
	.ob-top-nav {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.ob-crumb-sep {
		color: var(--color-fg-faint);
		font-size: 13px;
	}
	.ob-crumb {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-fg);
	}
	.ob-nav-link {
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-fg-muted);
		text-decoration: none;
		padding: 5px 8px;
		border-radius: 8px;
	}
	.ob-nav-link:hover {
		color: var(--color-fg);
		background: var(--color-surface);
	}
	.ob-icon-btn {
		width: 30px;
		height: 30px;
		border-radius: 999px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.ob-me {
		width: 28px;
		height: 28px;
		border-radius: 999px;
		overflow: hidden;
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 11px;
		font-weight: 700;
		display: grid;
		place-items: center;
		text-decoration: none;
	}
	.ob-me img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.ob-scroll {
		flex: 1;
		overflow-y: auto;
		padding: 18px 24px 48px;
	}
	.ob-inner {
		max-width: 980px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 18px;
	}
	.ob-hero {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}
	.ob-eyebrow {
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg-muted);
		letter-spacing: 0.01em;
	}
	.ob-hero h1 {
		margin: 3px 0 0;
		font-family: var(--font-display);
		font-size: 24px;
		font-weight: 700;
		letter-spacing: -0.025em;
	}
	.ob-hero p {
		margin: 5px 0 0;
		font-size: 13px;
		color: var(--color-fg-muted);
	}
	.ob-layout {
		display: grid;
		grid-template-columns: 230px minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.ob-steps {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.ob-step {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 10px 12px;
		border-radius: 12px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg-muted);
		text-align: left;
		cursor: pointer;
		transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
	}
	.ob-step:hover {
		background: var(--color-surface);
		color: var(--color-fg);
	}
	.ob-step.is-active {
		background: var(--color-surface);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
	}
	.ob-step-num {
		width: 24px;
		height: 24px;
		border-radius: 999px;
		display: grid;
		place-items: center;
		font-size: 11.5px;
		font-weight: 700;
		flex-shrink: 0;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
	}
	.ob-step.is-active .ob-step-num {
		background: var(--color-cta);
		border-color: var(--color-cta);
		color: var(--color-on-cta);
	}
	.ob-step.is-done .ob-step-num {
		background: var(--color-ok-soft);
		border-color: transparent;
		color: var(--color-ok-text);
	}
	.ob-step-copy {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}
	.ob-step-copy strong {
		font-size: 12.5px;
		font-weight: 600;
	}
	.ob-step-copy small {
		font-size: 11px;
		color: var(--color-fg-faint);
	}
	.ob-tray {
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		border-radius: 16px;
		padding: 6px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.ob-tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 6px 12px 4px;
	}
	.ob-tray-head h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 700;
	}
	.ob-tray-body {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: 12px;
		padding: 18px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.ob-tray-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 6px 10px 4px;
	}
	.ob-dots {
		display: flex;
		gap: 6px;
	}
	.ob-dot {
		width: 6px;
		height: 6px;
		border-radius: 999px;
		background: var(--color-border-strong);
	}
	.ob-dot.is-active {
		width: 18px;
		background: var(--color-cta);
	}
	.ob-status-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}
	.ob-status-card {
		padding: 13px 14px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-surface-2);
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.ob-status-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.ob-status-card strong {
		font-size: 12.5px;
		font-weight: 600;
	}
	.ob-status-card p {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--color-fg-muted);
	}
	.ob-status-card code {
		font-family: var(--font-mono);
		font-size: 11px;
		padding: 1px 4px;
		border-radius: 4px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
	}
	.ob-badge,
	.ob-pill {
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: 999px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		white-space: nowrap;
	}
	.ob-badge.is-ok,
	.ob-pill.is-ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
		border-color: transparent;
	}
	.ob-badge.is-info,
	.ob-pill.is-info {
		background: var(--color-info-soft);
		color: var(--color-info-text);
		border-color: transparent;
	}
	.ob-badge.is-warn {
		background: color-mix(in srgb, #f59e0b 16%, transparent);
		color: #b45309;
		border-color: transparent;
	}
	:global([data-theme='dark']) .ob-badge.is-warn {
		color: #fcd34d;
	}
	.ob-inline-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
		padding-top: 6px;
		border-top: 1px solid var(--color-border);
	}
	.ob-muted {
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.ob-form {
		display: flex;
		flex-direction: column;
	}
	.ob-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 12px 0;
		border-bottom: 1px solid var(--color-border);
	}
	.ob-row:first-child {
		padding-top: 0;
	}
	.ob-row:last-child {
		border-bottom: 0;
		padding-bottom: 0;
	}
	.ob-row-copy {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.ob-row-copy strong {
		font-size: 13px;
		font-weight: 600;
	}
	.ob-row-copy span {
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.ob-input,
	.ob-textarea {
		min-width: 220px;
		padding: 0 11px;
		border-radius: 9px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
	}
	.ob-input {
		height: 34px;
	}
	.ob-textarea {
		padding: 9px 11px;
		resize: vertical;
		line-height: 1.45;
		width: 100%;
		min-width: 0;
	}
	.ob-input.is-grow {
		flex: 1;
		min-width: 0;
	}
	.ob-input.is-full {
		width: 100%;
		min-width: 0;
	}
	.ob-hidden-file {
		display: none;
	}
	.ob-preview-box {
		margin-top: 14px;
		padding: 12px 14px;
		border-radius: 11px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.ob-checklist-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
	}
	.ob-add-row {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.ob-checklist-list {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--color-border);
		border-radius: 11px;
		overflow: hidden;
	}
	.ob-check-row,
	.ob-tour-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 13px;
		border-bottom: 1px solid var(--color-border);
	}
	.ob-check-row:last-child,
	.ob-tour-item:last-child {
		border-bottom: 0;
	}
	.ob-tour-thumb {
		width: 56px;
		height: 36px;
		object-fit: cover;
		border-radius: 6px;
		border: 1px solid var(--color-border);
		flex-shrink: 0;
	}
	.ob-check-copy {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.ob-check-copy.is-grow {
		flex: 1;
	}
	.ob-check-copy strong {
		font-size: 12.5px;
		font-weight: 600;
	}
	.ob-check-copy small {
		font-size: 11px;
		color: var(--color-fg-muted);
	}
	.ob-empty {
		padding: 22px;
		text-align: center;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.ob-tour-settings {
		padding-bottom: 12px;
		border-bottom: 1px solid var(--color-border);
	}
	.ob-tour-intro {
		margin: 0;
		line-height: 1.48;
	}
	.ob-tour-builder {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 14px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-surface-2);
	}
	.ob-tour-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
	}
	.ob-tour-grid2 {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}
	.ob-field {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}
	.ob-dd-wrap {
		position: relative;
		width: 100%;
	}
	.ob-dd-btn {
		width: 100%;
		height: 34px;
		padding: 0 11px;
		border-radius: 9px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 500;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		cursor: pointer;
		text-align: left;
		transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
	}
	.ob-dd-btn:hover {
		background: var(--color-surface-2);
	}
	.ob-dd-btn.is-open,
	.ob-dd-btn:focus-visible {
		outline: none;
		border-color: var(--color-cta);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-cta) 18%, transparent);
	}
	.ob-dd-text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ob-dd-caret {
		color: var(--color-fg-muted);
		flex-shrink: 0;
		transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	.ob-dd-btn.is-open .ob-dd-caret {
		transform: rotate(180deg);
	}
	.ob-dd-menu {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		right: 0;
		z-index: 40;
		padding: 5px;
		border-radius: 11px;
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	:global([data-theme='dark']) .ob-dd-menu {
		box-shadow: 0 14px 36px rgba(0, 0, 0, 0.48);
	}
	.ob-dd-opt {
		width: 100%;
		padding: 7px 10px;
		border: 0;
		border-radius: 7px;
		background: transparent;
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 500;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		text-align: left;
		cursor: pointer;
		transition: background-color 110ms ease;
	}
	.ob-dd-opt:hover {
		background: var(--color-surface-2);
	}
	.ob-dd-opt.is-selected {
		background: var(--color-surface-2);
		font-weight: 600;
	}
	.ob-field > span,
	.ob-field-lbl {
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg-muted);
	}
	.ob-img-controls {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.ob-tour-preview {
		padding: 13px 14px;
		border-radius: 12px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		display: flex;
		flex-direction: column;
		gap: 7px;
	}
	.ob-prev-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.ob-prev-img-wrap {
		border-radius: 8px;
		overflow: hidden;
		border: 1px solid var(--color-border);
		background: var(--color-surface-2);
		max-height: 160px;
	}
	.ob-prev-img-wrap img {
		width: 100%;
		max-height: 160px;
		object-fit: cover;
		display: block;
	}
	.ob-tour-preview strong {
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 700;
	}
	.ob-tour-preview p {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--color-fg-muted);
		white-space: pre-line;
	}
	.ob-kbd {
		align-self: flex-start;
		font-family: var(--font-mono);
		font-size: 10.5px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: 6px;
		background: var(--color-surface-2);
		border: 1px solid var(--color-border-strong);
		color: var(--color-fg-muted);
	}
	.ob-summary {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--color-border);
		border-radius: 11px;
		overflow: hidden;
	}
	.ob-summary-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 14px;
		padding: 11px 14px;
		font-size: 12.5px;
		border-bottom: 1px solid var(--color-border);
	}
	.ob-summary-row:last-child {
		border-bottom: 0;
	}
	.ob-summary-row span {
		color: var(--color-fg-muted);
	}
	.ob-summary-row strong {
		color: var(--color-fg);
		font-weight: 600;
	}
	.ob-launch-note {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.48;
		color: var(--color-fg-muted);
	}
	.ob-launch-note strong {
		color: var(--color-fg);
		font-weight: 600;
	}
	.ob-launch-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.ob-actions-inline {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
	}
	.ob-btn-primary,
	.ob-btn,
	.ob-btn-ghost {
		height: 34px;
		padding: 0 14px;
		border-radius: 999px;
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 600;
		text-decoration: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		cursor: pointer;
		border: 1px solid transparent;
		white-space: nowrap;
	}
	.ob-btn-ghost {
		height: 30px;
		padding: 0 10px;
		font-size: 12px;
	}
	.ob-btn-primary {
		background: var(--color-cta);
		color: var(--color-on-cta);
	}
	.ob-btn {
		background: var(--color-surface);
		color: var(--color-fg);
		border-color: var(--color-border-strong);
	}
	.ob-btn-ghost {
		background: transparent;
		color: var(--color-fg-muted);
	}
	.ob-btn-ghost:hover:not(:disabled) {
		color: var(--color-fg);
		background: var(--color-surface-2);
	}
	.ob-btn-primary:disabled,
	.ob-btn:disabled,
	.ob-btn-ghost:disabled {
		opacity: 0.48;
		cursor: default;
	}
	.ob-locked {
		max-width: 560px;
		margin: 40px auto 0;
	}
	.ob-locked-body h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 22px;
	}
	.ob-locked-body p {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-fg-muted);
	}
	.ob-toast {
		font-size: 12px;
		font-weight: 600;
		padding: 5px 11px;
		border-radius: 999px;
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.ob-toast.is-err {
		background: color-mix(in srgb, #ef4444 15%, transparent);
		color: #dc2626;
	}
	@media (max-width: 820px) {
		.ob-layout,
		.ob-status-grid,
		.ob-tour-grid2 {
			grid-template-columns: 1fr;
		}
		.ob-row {
			flex-direction: column;
			align-items: flex-start;
		}
		.ob-input {
			width: 100%;
			min-width: 0;
		}
	}
	.ob-setup-gate {
		max-width: 520px;
		margin: 56px auto 0;
	}
	.ob-gate-title {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}
	.ob-gate-body {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 22px 24px 24px;
	}
	.ob-gate-body h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 20px;
		font-weight: 700;
		letter-spacing: -0.02em;
	}
	.ob-gate-body p {
		margin: 0;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-fg-muted);
	}
	.ob-gate-body code {
		font-family: var(--font-mono);
		font-size: 11.5px;
		padding: 1px 5px;
		border-radius: 5px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg);
	}
	.ob-gate-input-row {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 4px;
	}
	.ob-gate-field {
		position: relative;
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
	}
	.ob-gate-input {
		width: 100%;
		font-family: var(--font-mono);
		font-size: 13.5px;
		letter-spacing: 0.06em;
		padding-right: 36px;
	}
	.ob-gate-eye {
		position: absolute;
		right: 6px;
		width: 26px;
		height: 26px;
		border: none;
		border-radius: 6px;
		background: transparent;
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.ob-gate-eye:hover {
		background: var(--color-tray);
		color: var(--color-fg);
	}
	.ob-gate-submit {
		white-space: nowrap;
		flex-shrink: 0;
	}
	.ob-gate-err {
		margin: 0;
		font-size: 12px;
		color: var(--color-danger-text, #dc2626);
		background: var(--color-danger-soft);
		padding: 8px 11px;
		border-radius: 8px;
	}
	.ob-modal-backdrop {
		position: fixed;
		inset: 0;
		z-index: 80;
		background: color-mix(in srgb, #000 48%, transparent);
		backdrop-filter: blur(4px);
		display: grid;
		place-items: center;
		padding: 20px;
	}
	.ob-modal {
		width: min(760px, 100%);
		max-height: min(82vh, 720px);
		display: flex;
		flex-direction: column;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		box-shadow: 0 24px 60px rgba(0, 0, 0, 0.28);
		overflow: hidden;
	}
	.ob-modal-head {
		padding: 14px 18px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		border-bottom: 1px solid var(--color-border);
		background: var(--color-tray);
	}
	.ob-modal-title {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		color: var(--color-fg);
	}
	.ob-modal-title h3 {
		margin: 0;
		font-size: 14.5px;
		font-weight: 650;
		letter-spacing: -0.015em;
	}
	.ob-pill.mono {
		font-family: var(--font-mono);
		font-size: 10.5px;
	}
	.ob-modal-close {
		width: 28px;
		height: 28px;
		border-radius: 8px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.ob-modal-close:hover {
		background: var(--color-surface);
		border-color: var(--color-border);
		color: var(--color-fg);
	}
	.ob-modal-tools {
		padding: 12px 18px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
		border-bottom: 1px solid var(--color-border);
	}
	.ob-env-search {
		flex: 1 1 200px;
		min-width: 160px;
	}
	.ob-modal-body {
		padding: 14px 18px;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.ob-env-note {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--color-fg-muted);
	}
	.ob-env-empty {
		padding: 28px 12px;
		text-align: center;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.ob-env-list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.ob-env-row {
		padding: 12px;
		border-radius: 11px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.ob-env-meta {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.ob-env-meta-top {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
	}
	.ob-env-meta-top strong {
		font-size: 12.5px;
		font-weight: 600;
	}
	.ob-env-meta-top code {
		font-family: var(--font-mono);
		font-size: 10.5px;
		padding: 1px 5px;
		border-radius: 5px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.ob-env-desc {
		font-size: 11.5px;
		line-height: 1.4;
		color: var(--color-fg-muted);
	}
	.ob-env-controls {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.ob-env-input {
		flex: 1;
		width: 100%;
		font-family: var(--font-mono);
		font-size: 12px;
	}
	.ob-env-clear-btn {
		height: 36px;
		padding: 0 12px;
		border-radius: 9px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
		white-space: nowrap;
		flex-shrink: 0;
		transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
	}
	.ob-env-clear-btn:hover {
		color: var(--color-fg);
		border-color: var(--color-border-strong, var(--color-fg-muted));
	}
	.ob-env-clear-btn.is-active {
		border-color: var(--color-danger-text, #dc2626);
		background: var(--color-danger-soft);
		color: var(--color-danger-text, #dc2626);
	}
	.ob-modal-foot {
		padding: 12px 18px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		border-top: 1px solid var(--color-border);
		background: var(--color-tray);
	}
	@media (max-width: 560px) {
		.ob-gate-input-row {
			flex-direction: column;
			align-items: stretch;
		}
		.ob-modal {
			max-height: 90vh;
		}
	}
</style>
