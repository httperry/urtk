<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HardwarePreviewAsset } from '@urtk/types';
	import ArrowSquareOut from 'phosphor-svelte/lib/ArrowSquareOut';
	import ArrowsOutSimple from 'phosphor-svelte/lib/ArrowsOutSimple';
	import Code from 'phosphor-svelte/lib/Code';

	interface HwBridgeState {
		name: string;
		dir: string;
		path: string;
		fileCount: number;
		external: string | null;
		site: string;
		canRaw: boolean;
		raw: boolean;
		sidebar: boolean;
		fullscreen: boolean;
	}

	let {
		cadFiles = [],
		pcbFiles = [],
		previews: _previews = [],
		repoUrl = '',
		repoCommitSha: _repoCommitSha = '',
		viewerBaseUrl = '/hw-viewer',
		pane = 'viewer',
		headerLeft,
		checks,
		onSidebarChange,
		onTextSelect,
		collapseSignal = 0,
		openSignal = 0,
		focusRequest = null,
		onLiveChecks
	}: {
		cadFiles?: string[];
		pcbFiles?: string[];
		previews?: HardwarePreviewAsset[];
		repoUrl?: string;
		repoCommitSha?: string;
		/** Same-origin proxy base path (or external viewer origin). Defaults to `/hw-viewer`. */
		viewerBaseUrl?: string;
		pane?: 'viewer' | 'checks';
		headerLeft?: Snippet;
		checks?: Snippet;
		onSidebarChange?: (open: boolean) => void;
		onTextSelect?: (
			text: string,
			rect: { left: number; top: number; width: number; height: number } | null
		) => void;
		collapseSignal?: number;
		openSignal?: number;
		focusRequest?: {
			id: number;
			xMm: number;
			yMm: number;
			layer?: string;
			path?: string;
			label: string;
			severity: 'error' | 'warning' | 'info';
		} | null;
		onLiveChecks?: (
			drc: {
				tool: string;
				passed: boolean;
				errors: number;
				warnings: number;
				violations: { severity: 'error' | 'warning' | 'info'; code: string; message: string; location?: string }[];
			},
			erc: {
				tool: string;
				passed: boolean;
				errors: number;
				warnings: number;
				violations: { severity: 'error' | 'warning' | 'info'; code: string; message: string; location?: string }[];
			}
		) => void;
	} = $props();

	let iframeEl = $state<HTMLIFrameElement | null>(null);
	let loaded = $state(false);
	let initialTheme = $state<'dark' | 'light'>('dark');
	let bridge = $state<HwBridgeState>({
		name: '',
		dir: '',
		path: '',
		fileCount: 0,
		external: null,
		site: 'GitHub',
		canRaw: false,
		raw: false,
		sidebar: false,
		fullscreen: false
	});

	const SAFE_SLUG_SEG = /^[A-Za-z0-9._-]+$/;

	function encodeSlugSegments(rawSegments: string[]): string | null {
		if (rawSegments.length < 2) return null;
		const encoded: string[] = [];
		for (const seg of rawSegments) {
			if (!seg || seg === '.' || seg === '..' || !SAFE_SLUG_SEG.test(seg)) return null;
			encoded.push(encodeURIComponent(seg));
		}
		return encoded.join('/');
	}

	function safeViewerBaseUrl(raw: string, fallback = '/hw-viewer'): string {
		const trimmed = (raw || fallback).trim().replace(/\/+$/, '');
		if (!trimmed) return fallback;
		if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
			return trimmed;
		}
		try {
			const parsed = new URL(trimmed);
			if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
				return trimmed;
			}
		} catch {}
		return fallback;
	}

	function safeHttpUrl(raw: unknown): string | null {
		if (typeof raw !== 'string') return null;
		const trimmed = raw.trim();
		if (!trimmed) return null;
		try {
			const parsed = new URL(trimmed);
			if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
		} catch {}
		return null;
	}

	const repoSlug = $derived.by(() => {
		if (!repoUrl) return null;
		const gh = repoUrl.match(/github\.com\/([^/]+)\/([^/#?]+)/i);
		if (gh) {
			return encodeSlugSegments([gh[1], gh[2].replace(/\.git$/i, '')]);
		}
		const gl = repoUrl.match(/gitlab\.com\/(.+?)(?:\.git)?(?:[#?]|$)/i);
		if (gl) {
			const parts = gl[1].replace(/\/+$/, '').split('/');
			const enc = encodeSlugSegments(parts);
			return enc ? `gitlab.com/${enc}` : null;
		}
		const cb = repoUrl.match(/codeberg\.org\/([^/]+)\/([^/#?]+)/i);
		if (cb) {
			const enc = encodeSlugSegments([cb[1], cb[2].replace(/\.git$/i, '')]);
			return enc ? `codeberg.org/${enc}` : null;
		}
		return null;
	});

	const cleanViewerBase = $derived(safeViewerBaseUrl(viewerBaseUrl, '/hw-viewer'));

	const expectedOrigin = $derived.by(() => {
		if (typeof window === 'undefined') return null;
		try {
			return new URL(cleanViewerBase, window.location.origin).origin;
		} catch {
			return null;
		}
	});

	const engineUrl = $derived.by(() => {
		if (!repoSlug) return null;
		return `${cleanViewerBase}/${repoSlug}?embed=1&theme=${initialTheme}`;
	});

	function currentTheme(): 'dark' | 'light' {
		if (typeof document === 'undefined') return 'dark';
		return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
	}

	function postToViewer(payload: Record<string, unknown>) {
		if (!expectedOrigin || !iframeEl?.contentWindow) return;
		iframeEl.contentWindow.postMessage(payload, expectedOrigin);
	}

	function syncTheme() {
		postToViewer({ type: 'urtk-theme', theme: currentTheme() });
	}

	function sendCmd(cmd: 'toggleRaw' | 'fullscreen' | 'setSidebar', value?: boolean) {
		postToViewer({ type: 'urtk-hw-cmd', cmd, value });
	}

	let prevCollapse = 0;
	$effect(() => {
		if (collapseSignal !== prevCollapse) {
			prevCollapse = collapseSignal;
			if (bridge.sidebar) sendCmd('setSidebar', false);
		}
	});

	let prevOpen = 0;
	$effect(() => {
		if (openSignal !== prevOpen) {
			prevOpen = openSignal;
			if (!bridge.sidebar) sendCmd('setSidebar', true);
		}
	});

	let prevFocusId = 0;
	$effect(() => {
		const req = focusRequest;
		if (!req || req.id === prevFocusId) return;
		prevFocusId = req.id;
		const post = () => {
			if (req.path && !req.xMm && !req.yMm) {
				postToViewer({ type: 'urtk-hw-cmd', cmd: 'openFile', path: req.path });
				return;
			}
			postToViewer({
				type: 'urtk-hw-cmd',
				cmd: 'focusPoint',
				xMm: req.xMm,
				yMm: req.yMm,
				layer: req.layer ?? '',
				path: req.path ?? '',
				label: req.label,
				severity: req.severity
			});
		};
		// Wait briefly for the viewer canvas to become visible after switching from DRC & ERC
		const timer = setTimeout(post, 40);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		initialTheme = currentTheme();
		if (typeof document === 'undefined') return;
		const obs = new MutationObserver(() => syncTheme());
		obs.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['data-theme']
		});
		const onMsg = (e: MessageEvent) => {
			if (!e.data) return;
			if (!expectedOrigin || e.origin !== expectedOrigin || e.source !== iframeEl?.contentWindow) {
				return;
			}
			if (e.data.type === 'urtk-hw-selection') {
				const text = typeof e.data.text === 'string' ? e.data.text : '';
				if (!text || !e.data.rect || !iframeEl) {
					onTextSelect?.('', null);
					return;
				}
				const box = iframeEl.getBoundingClientRect();
				onTextSelect?.(text, {
					left: box.left + Number(e.data.rect.left ?? 0),
					top: box.top + Number(e.data.rect.top ?? 0),
					width: Number(e.data.rect.width ?? 0),
					height: Number(e.data.rect.height ?? 0)
				});
				return;
			}
			if (e.data.type !== 'urtk-hw-state') return;
			const nextSidebar = Boolean(e.data.sidebar);
			const changed = nextSidebar !== bridge.sidebar;
			bridge = {
				name: e.data.name ?? '',
				dir: e.data.dir ?? '',
				path: e.data.path ?? '',
				fileCount: Number(e.data.fileCount ?? 0),
				external: safeHttpUrl(e.data.external),
				site: e.data.site ?? 'GitHub',
				canRaw: Boolean(e.data.canRaw),
				raw: Boolean(e.data.raw),
				sidebar: nextSidebar,
				fullscreen: Boolean(e.data.fullscreen)
			};
			if (changed) onSidebarChange?.(nextSidebar);
		};
		window.addEventListener('message', onMsg);
		return () => {
			obs.disconnect();
			window.removeEventListener('message', onMsg);
		};
	});

	// Inspect live repo tree from FART API (via URTK single-port proxy) and produce real EDA checks
	$effect(() => {
		if (!repoSlug || !onLiveChecks) return;
		let cancelled = false;
		fetch(`${cleanViewerBase}/api/repos/${repoSlug}`)
			.then((r) => (r.ok ? r.json() : null))
			.then((data: { files?: { path: string; size?: number }[] } | null) => {
				if (cancelled || !data?.files) return;
				const files = data.files;
				const extOf = (p: string) => p.split('.').pop()?.toLowerCase() ?? '';
				const epro = files.filter((f) => ['epro', 'epro2'].includes(extOf(f.path)));
				const kicadPcb = files.filter((f) => extOf(f.path) === 'kicad_pcb');
				const kicadSch = files.filter((f) => extOf(f.path) === 'kicad_sch');
				const altiumPcb = files.filter((f) => extOf(f.path) === 'pcbdoc');
				const altiumSch = files.filter((f) => extOf(f.path) === 'schdoc');
				const eagleBrd = files.filter((f) => extOf(f.path) === 'brd');
				const eagleSch = files.filter((f) => extOf(f.path) === 'sch');
				const gerberZip = files.filter((f) => extOf(f.path) === 'zip' && /gerber/i.test(f.path));
				const pnp = files.filter((f) => /pick.*place|cpl|pos/i.test(f.path) && ['csv', 'txt', 'pos'].includes(extOf(f.path)));
				const bom = files.filter((f) => /bom/i.test(f.path) && ['csv', 'xlsx', 'xls', 'tsv'].includes(extOf(f.path)));
				const schPdf = files.filter((f) => extOf(f.path) === 'pdf' && /sch|pwr|sata|nvme|io|hdmi|usb|eth/i.test(f.path));
				const stepFiles = files.filter((f) => ['step', 'stp', 'stl', 'obj', '3mf', 'f3d'].includes(extOf(f.path)));

				const eda =
					epro.length > 0
						? 'EasyEDA Pro'
						: kicadPcb.length > 0 || kicadSch.length > 0
							? 'KiCad'
							: altiumPcb.length > 0 || altiumSch.length > 0
								? 'Altium'
								: eagleBrd.length > 0 || eagleSch.length > 0
									? 'Eagle'
									: 'Hardware Repo';

				type V = { severity: 'error' | 'warning' | 'info'; code: string; message: string; location?: string };
				const drcItems: V[] = [];
				const ercItems: V[] = [];

				const primaryPcb = epro[0] ?? kicadPcb[0] ?? altiumPcb[0] ?? eagleBrd[0] ?? gerberZip[0];
				if (!primaryPcb) {
					drcItems.push({
						severity: 'error',
						code: 'missing_pcb',
						message: 'No PCB source file (.epro, .kicad_pcb, .pcbdoc, .brd) found in repository.'
					});
				}
				if (gerberZip.length === 0) {
					drcItems.push({
						severity: 'warning',
						code: 'missing_gerbers',
						message: 'No Gerber manufacturing archive (.zip) detected for fabrication.'
					});
				}
				if (pnp.length === 0) {
					drcItems.push({
						severity: 'warning',
						code: 'missing_pnp',
						message: 'No Pick & Place / CPL CSV file found for SMT assembly.',
						location: primaryPcb?.path
					});
				}
				if (stepFiles.length === 0) {
					drcItems.push({
						severity: 'info',
						code: 'no_3d_cad',
						message: 'No 3D CAD enclosure/assembly file (.step / .stp / .f3d) detected in repo.'
					});
				}
				if (eda === 'EasyEDA Pro' || eda === 'Altium') {
					drcItems.push({
						severity: 'info',
						code: 'native_drc_required',
						message: `Live automated DRC is not running yet for ${eda}. Inspect traces, pours, and clearances visually in the viewer.`
					});
				}

				const schCount = kicadSch.length + altiumSch.length + eagleSch.length + epro.length;
				if (schCount === 0) {
					ercItems.push({
						severity: 'error',
						code: 'missing_schematic',
						message: 'No schematic source files detected in repository.'
					});
				}
				if (bom.length === 0) {
					ercItems.push({
						severity: 'warning',
						code: 'missing_bom',
						message: 'No Bill of Materials (BOM) CSV/spreadsheet found.'
					});
				}
				if (schPdf.length === 0 && kicadSch.length === 0) {
					ercItems.push({
						severity: 'info',
						code: 'no_pdf_export',
						message: 'No exported schematic PDFs found for quick offline review.'
					});
				}
				if (schCount > 0 && bom.length > 0 && ercItems.length === 0) {
					ercItems.push({
						severity: 'info',
						code: 'live_scan_ok',
						message: `Detected ${altiumSch.length || kicadSch.length || epro.length} schematic file(s), ${schPdf.length} PDF export(s), and ${bom.length} BOM file(s).`
					});
				}

				const count = (arr: V[], sev: V['severity']) => arr.filter((x) => x.severity === sev).length;
				const drcErr = count(drcItems, 'error');
				const drcWarn = count(drcItems, 'warning');
				const ercErr = count(ercItems, 'error');
				const ercWarn = count(ercItems, 'warning');

				onLiveChecks(
					{
						tool: `${eda} · live scan`,
						passed: drcErr === 0 && drcWarn === 0,
						errors: drcErr,
						warnings: drcWarn,
						violations: drcItems
					},
					{
						tool: `${eda} · live scan`,
						passed: ercErr === 0 && ercWarn === 0,
						errors: ercErr,
						warnings: ercWarn,
						violations: ercItems
					}
				);
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		void engineUrl;
		loaded = false;
	});
</script>

<section class="hw-shell" aria-label="Hardware viewer">
	<header class="hw-topbar" class:has-border={pane === 'checks'}>
		<div class="hw-top-left">
			{#if headerLeft}
				{@render headerLeft()}
			{/if}
			{#if pane === 'viewer' && bridge.name}
				<div class="hw-file-crumb" title={bridge.path}>
					<span class="hw-fname">{bridge.name}</span>
					{#if bridge.dir}
						<span class="hw-fdir mono">{bridge.dir}</span>
					{/if}
				</div>
			{/if}
		</div>

		{#if pane === 'viewer' && engineUrl}
			<div class="hw-top-right">
				{#if bridge.canRaw}
					<button
						type="button"
						class="hw-ic"
						class:active={bridge.raw}
						onclick={() => sendCmd('toggleRaw')}
						aria-label={bridge.raw ? 'Show viewer' : 'Show raw file'}
						title={bridge.raw ? 'Show viewer' : 'Show raw file'}
					>
						<Code size={14} weight="regular" />
					</button>
				{/if}
				{#if bridge.external}
					<a
						class="hw-ic"
						href={bridge.external}
						target="_blank"
						rel="noreferrer"
						aria-label="Open on {bridge.site}"
						title="Open on {bridge.site}"
					>
						<ArrowSquareOut size={14} weight="regular" />
					</a>
				{/if}
				<button
					type="button"
					class="hw-ic"
					onclick={() => sendCmd('fullscreen')}
					aria-label="Fullscreen"
					title="Fullscreen"
				>
					<ArrowsOutSimple size={14} weight="regular" />
				</button>
			</div>
		{/if}
	</header>

	<div class="hw-canvas" class:is-hidden={pane !== 'viewer'}>
		{#if engineUrl}
			{#if !loaded}
				<div class="hw-loading">
					<span class="hw-dot"></span>
					<span>Loading hardware engine for {repoSlug}…</span>
				</div>
			{/if}
			<iframe
				bind:this={iframeEl}
				class="hw-frame"
				class:ready={loaded}
				src={engineUrl}
				title=""
				aria-label="Hardware file viewer for {repoSlug}"
				allow="fullscreen; clipboard-write"
				referrerpolicy="no-referrer"
				onload={() => {
					loaded = true;
					syncTheme();
				}}
			></iframe>
		{:else}
			<div class="hw-empty">
				<p class="hw-empty-title">No repository connected</p>
				<p class="hw-empty-sub">
					{#if pcbFiles.length + cadFiles.length > 0}
						Detected {pcbFiles.length + cadFiles.length} hardware file(s), but no GitHub, GitLab, or
						Codeberg repository URL is attached to this ship.
					{:else}
						Attach a repository URL to inspect CAD, PCB, schematic, and Gerber files here.
					{/if}
				</p>
			</div>
		{/if}
	</div>

	{#if pane === 'checks' && checks}
		<div class="hw-checks-scroll t-fade">
			{@render checks()}
		</div>
	{/if}
</section>

<style>
	.hw-shell {
		position: relative;
		width: 100%;
		flex: 1;
		min-height: 0;
		height: 100%;
		display: flex;
		flex-direction: column;
		background: var(--color-surface);
		overflow: hidden;
	}

	/* Single persistent topbar locked at exact same pixel offset across Files & CAD / DRC & ERC */
	.hw-topbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 8px 48px 8px 14px;
		background: var(--color-surface);
		flex-shrink: 0;
		min-width: 0;
	}
	.hw-topbar.has-border {
		border-bottom: 1px solid var(--color-border);
	}
	.hw-top-left {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
		flex: 1;
	}
	.hw-file-crumb {
		display: flex;
		align-items: baseline;
		gap: 7px;
		min-width: 0;
		overflow: hidden;
		padding-left: 10px;
		border-left: 1px solid var(--color-border);
	}
	.hw-fname {
		font-family: var(--font-display);
		font-size: 12.5px;
		font-weight: 700;
		color: var(--color-fg);
		white-space: nowrap;
		flex-shrink: 0;
	}
	.hw-fdir {
		font-size: 11px;
		color: var(--color-fg-faint);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.hw-top-right {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		flex-shrink: 0;
	}
	.hw-ic {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		padding: 0;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		color: var(--color-fg-2);
		font-family: var(--font-display);
		font-size: 12px;
		font-weight: 700;
		text-decoration: none;
		cursor: pointer;
		white-space: nowrap;
		transition:
			background-color 120ms var(--ease-out),
			border-color 120ms var(--ease-out),
			color 120ms var(--ease-out);
	}
	.hw-ic:hover {
		background: var(--color-surface-2);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.hw-ic.active {
		background: var(--color-fg);
		border-color: var(--color-fg);
		color: var(--color-bg);
	}

	/* Pure edge-to-edge rendered output stage */
	.hw-canvas {
		position: relative;
		flex: 1;
		min-height: 0;
		width: 100%;
		overflow: hidden;
		background: var(--color-code-bg);
	}
	.hw-canvas.is-hidden {
		display: none;
	}
	.hw-checks-scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 18px 56px 84px 20px;
		background: var(--color-bg);
		scrollbar-width: none;
	}
	.hw-checks-scroll::-webkit-scrollbar {
		display: none;
	}
	.hw-frame {
		width: 100%;
		height: 100%;
		border: 0;
		display: block;
		background: var(--color-code-bg);
		opacity: 0;
		transition: opacity 180ms var(--ease-out);
	}
	.hw-frame.ready {
		opacity: 1;
	}

	.hw-loading {
		position: absolute;
		inset: 0;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		font-family: var(--font-display);
		font-size: 12.5px;
		font-weight: 700;
		color: var(--color-fg-muted);
		pointer-events: none;
	}
	.hw-dot {
		width: 7px;
		height: 7px;
		border-radius: 999px;
		background: var(--color-fg-muted);
		animation: hw-pulse 1s ease-in-out infinite;
	}
	@keyframes hw-pulse {
		0%,
		100% {
			opacity: 0.35;
			transform: scale(0.85);
		}
		50% {
			opacity: 1;
			transform: scale(1.1);
		}
	}
	.hw-empty {
		height: 100%;
		display: grid;
		place-content: center;
		text-align: center;
		padding: 28px;
		gap: 6px;
	}
	.hw-empty-title {
		margin: 0;
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 800;
		color: var(--color-fg);
	}
	.hw-empty-sub {
		margin: 0;
		max-width: 400px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
</style>
