<script lang="ts">
	import { onMount, tick } from 'svelte';
	import ArrowSquareOut from 'phosphor-svelte/lib/ArrowSquareOut';
	import CaretDown from 'phosphor-svelte/lib/CaretDown';
	import CaretRight from 'phosphor-svelte/lib/CaretRight';
	import Check from 'phosphor-svelte/lib/Check';
	import ClockCounterClockwise from 'phosphor-svelte/lib/ClockCounterClockwise';
	import Copy from 'phosphor-svelte/lib/Copy';
	import Eye from 'phosphor-svelte/lib/Eye';
	import FileCode from 'phosphor-svelte/lib/FileCode';
	import Files from 'phosphor-svelte/lib/Files';
	import Folder from 'phosphor-svelte/lib/Folder';
	import FolderOpen from 'phosphor-svelte/lib/FolderOpen';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
	import SidebarSimple from 'phosphor-svelte/lib/SidebarSimple';
	import TextAlignLeft from 'phosphor-svelte/lib/TextAlignLeft';
	import X from 'phosphor-svelte/lib/X';
	import MarkdownViewer from './MarkdownViewer.svelte';
	import {
		ensureHighlightLang,
		getFileLogoSvg,
		highlightCodeVsCode
	} from './codeHighlight.js';

	interface RepoTreeFile {
		path: string;
		size: number;
	}

	interface RepoTreePayload {
		repoUrl: string;
		cloneUrl: string;
		label: string;
		headSha: string;
		branch: string;
		fileCount: number;
		truncated: boolean;
		files: RepoTreeFile[];
		error?: string;
	}

	interface RepoFilePayload {
		path: string;
		size: number;
		lines: number;
		language: string;
		binary: boolean;
		truncated: boolean;
		content: string;
		error?: string;
	}

	interface RepoSearchMatch {
		path: string;
		line: number;
		text: string;
	}

	interface RepoCommitSummary {
		sha: string;
		shortSha: string;
		author: string;
		date: string;
		message: string;
	}

	interface TreeRow {
		key: string;
		name: string;
		path: string;
		depth: number;
		isDir: boolean;
		size?: number;
		expanded?: boolean;
		childCount?: number;
	}

	interface FolderNode {
		name: string;
		path: string;
		dirs: Map<string, FolderNode>;
		files: RepoTreeFile[];
	}

	let {
		repoUrl,
		commitSha = '',
		apiBase = '/api/repo-code',
		onOpenSpaces
	}: {
		repoUrl: string;
		commitSha?: string;
		apiBase?: string;
		onOpenSpaces?: () => void;
	} = $props();

	let activity = $state<'explorer' | 'search' | 'commits'>('explorer');
	let sidebarOpen = $state(true);
	let sidebarWidth = $state(256);
	let treeLoading = $state(true);
	let treeError = $state<string | null>(null);
	let repoMeta = $state<RepoTreePayload | null>(null);
	let files = $state<RepoTreeFile[]>([]);
	let treeFilter = $state('');
	let expandedDirs = $state<Set<string>>(new Set());

	let openTabs = $state<string[]>([]);
	let activePath = $state<string | null>(null);
	let fileCache = $state<Record<string, RepoFilePayload>>({});
	let fileLoading = $state<Record<string, boolean>>({});
	let fileErrors = $state<Record<string, string>>({});
	let highlightTick = $state(0);

	let wordWrap = $state(false);
	let mdPreview = $state<Record<string, boolean>>({});
	let copied = $state(false);
	let targetLine = $state<number | null>(null);
	let editorScrollEl = $state<HTMLDivElement | null>(null);

	// Search state (server-side git grep)
	let searchQuery = $state('');
	let searchLoading = $state(false);
	let searchTruncated = $state(false);
	let searchMatches = $state<RepoSearchMatch[]>([]);
	let searchTimer: ReturnType<typeof setTimeout> | null = null;

	// Commits state
	let commitsLoading = $state(false);
	let commits = $state<RepoCommitSummary[]>([]);
	let commitsLoadedFor = $state('');

	// Quick Open (⌘P / Ctrl+P)
	let quickOpen = $state(false);
	let quickQuery = $state('');
	let quickInputEl = $state<HTMLInputElement | null>(null);
	let quickIdx = $state(0);

	let activeFile = $derived(activePath ? (fileCache[activePath] ?? null) : null);
	let activeLoading = $derived(activePath ? Boolean(fileLoading[activePath]) : false);
	let activeError = $derived(activePath ? (fileErrors[activePath] ?? null) : null);
	let isMarkdownActive = $derived(
		Boolean(activePath && /\.(md|mdx|markdown)$/i.test(activePath))
	);
	let showingMdPreview = $derived(
		Boolean(activePath && isMarkdownActive && (mdPreview[activePath] ?? true))
	);

	let breadcrumbs = $derived(activePath ? activePath.split('/') : []);

	let rootFolder = $derived.by(() => {
		const root: FolderNode = { name: '', path: '', dirs: new Map(), files: [] };
		for (const f of files) {
			const parts = f.path.split('/');
			let cur = root;
			for (let i = 0; i < parts.length - 1; i++) {
				const seg = parts[i];
				const dirPath = cur.path ? `${cur.path}/${seg}` : seg;
				let next = cur.dirs.get(seg);
				if (!next) {
					next = { name: seg, path: dirPath, dirs: new Map(), files: [] };
					cur.dirs.set(seg, next);
				}
				cur = next;
			}
			cur.files.push(f);
		}
		return root;
	});

	let visibleTreeRows = $derived.by<TreeRow[]>(() => {
		const q = treeFilter.trim().toLowerCase();
		if (q) {
			return files
				.filter((f) => f.path.toLowerCase().includes(q))
				.slice(0, 300)
				.map((f) => ({
					key: f.path,
					name: f.path.split('/').pop() || f.path,
					path: f.path,
					depth: 0,
					isDir: false,
					size: f.size
				}));
		}

		const rows: TreeRow[] = [];
		const walk = (node: FolderNode, depth: number) => {
			const dirs = [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name));
			for (const d of dirs) {
				const isOpen = expandedDirs.has(d.path);
				rows.push({
					key: `dir:${d.path}`,
					name: d.name,
					path: d.path,
					depth,
					isDir: true,
					expanded: isOpen,
					childCount: d.dirs.size + d.files.length
				});
				if (isOpen) walk(d, depth + 1);
			}
			const sortedFiles = [...node.files].sort((a, b) => {
				const na = a.path.split('/').pop() || a.path;
				const nb = b.path.split('/').pop() || b.path;
				return na.localeCompare(nb);
			});
			for (const f of sortedFiles) {
				rows.push({
					key: f.path,
					name: f.path.split('/').pop() || f.path,
					path: f.path,
					depth,
					isDir: false,
					size: f.size
				});
			}
		};
		walk(rootFolder, 0);
		return rows;
	});

	let groupedMatches = $derived.by(() => {
		const map = new Map<string, RepoSearchMatch[]>();
		for (const m of searchMatches) {
			const list = map.get(m.path);
			if (list) list.push(m);
			else map.set(m.path, [m]);
		}
		return [...map.entries()];
	});

	let quickResults = $derived.by(() => {
		const q = quickQuery.trim().toLowerCase();
		if (!q) return files.slice(0, 60);
		return files
			.filter((f) => f.path.toLowerCase().includes(q))
			.sort((a, b) => {
				const na = (a.path.split('/').pop() || '').toLowerCase();
				const nb = (b.path.split('/').pop() || '').toLowerCase();
				const aBase = na.includes(q) ? 0 : 1;
				const bBase = nb.includes(q) ? 0 : 1;
				if (aBase !== bBase) return aBase - bBase;
				return a.path.length - b.path.length;
			})
			.slice(0, 60);
	});

	let highlightedLines = $derived.by<string[]>(() => {
		void highlightTick;
		if (!activeFile || activeFile.binary || showingMdPreview) return [];
		const rawLines = activeFile.content.split('\n');
		// For huge files (> 4000 lines), keep instant plain rendering to avoid jank.
		if (rawLines.length > 4000) return [];
		const { html } = highlightCodeVsCode(activeFile.content, activeFile.language);
		const match = html.match(/<code[^>]*>([\s\S]*?)<\/code>/);
		if (!match) return [];
		return match[1].split('\n');
	});

	let plainLines = $derived(
		activeFile && !activeFile.binary && !showingMdPreview ? activeFile.content.split('\n') : []
	);

	function resolveRelativeRepoPath(baseFilePath: string, rawTarget: string): string | null {
		const cleaned = rawTarget.trim().split('#')[0].split('?')[0];
		if (!cleaned) return null;
		let decoded = cleaned;
		try {
			decoded = decodeURIComponent(cleaned);
		} catch {}
		if (/^https?:\/\//i.test(decoded) || /^data:/i.test(decoded) || /^mailto:/i.test(decoded)) {
			return null;
		}
		const baseDir = baseFilePath.includes('/')
			? baseFilePath.slice(0, baseFilePath.lastIndexOf('/'))
			: '';
		const combined = decoded.startsWith('/')
			? decoded.slice(1).split('/')
			: [...(baseDir ? baseDir.split('/') : []), ...decoded.split('/')];
		const out: string[] = [];
		for (const seg of combined) {
			if (!seg || seg === '.') continue;
			if (seg === '..') out.pop();
			else out.push(seg);
		}
		return out.length > 0 ? out.join('/') : null;
	}

	function toRepoImageUrl(baseFilePath: string, rawSrc: string): string {
		const trimmed = rawSrc.trim();
		if (/^https?:\/\//i.test(trimmed)) return trimmed;
		const rel = resolveRelativeRepoPath(baseFilePath, trimmed);
		if (!rel) return trimmed;
		const qs = new URLSearchParams({ action: 'raw', url: repoUrl, path: rel });
		if (commitSha) qs.set('ref', commitSha);
		return `${apiBase}?${qs.toString()}`;
	}

	function prepareMarkdownForPreview(md: string, baseFilePath: string): string {
		const isAlreadyProxied = (u: string) =>
			u.startsWith(apiBase) || u.startsWith('/') || /^https?:\/\//i.test(u) || /^data:/i.test(u);

		// Convert HTML <picture> blocks into clean sanitized <img> (preserving width/height hints).
		let out = md.replace(/<picture\b[^>]*>([\s\S]*?)<\/picture>/gi, (_, inner: string) => {
			const imgMatch = inner.match(/<img\b[^>]*>/i);
			if (!imgMatch) return '';
			const srcMatch = imgMatch[0].match(/src=["']([^"']+)["']/i);
			const altMatch = imgMatch[0].match(/alt=["']([^"']*)["']/i);
			const widthMatch = imgMatch[0].match(/\bwidth=["']?(\d{1,4})["']?/i);
			if (!srcMatch) return '';
			const src = srcMatch[1].trim();
			const url = isAlreadyProxied(src) ? src : toRepoImageUrl(baseFilePath, src);
			if (widthMatch) {
				const altEsc = (altMatch?.[1] ?? 'image').replace(/"/g, '&quot;');
				return `\n\n<img src="${url}" alt="${altEsc}" width="${widthMatch[1]}" />\n\n`;
			}
			return `\n\n![${altMatch?.[1] ?? 'image'}](${url})\n\n`;
		});
		// Convert standalone <img> tags into clean sanitized <img> (preserving width hints).
		out = out.replace(/<img\b[^>]*>/gi, (tag: string) => {
			const srcMatch = tag.match(/src=["']([^"']+)["']/i);
			const altMatch = tag.match(/alt=["']([^"']*)["']/i);
			const widthMatch = tag.match(/\bwidth=["']?(\d{1,4})["']?/i);
			if (!srcMatch) return '';
			const src = srcMatch[1].trim();
			const url = isAlreadyProxied(src) ? src : toRepoImageUrl(baseFilePath, src);
			if (widthMatch) {
				const altEsc = (altMatch?.[1] ?? 'image').replace(/"/g, '&quot;');
				return `<img src="${url}" alt="${altEsc}" width="${widthMatch[1]}" />`;
			}
			return `![${altMatch?.[1] ?? 'image'}](${url})`;
		});
		// Rewrite relative Markdown image paths: ![alt](Resources/foo%20bar.png)
		// Skip already-proxied /api/repo-code, root-absolute, http(s), and data URLs.
		out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (full, alt: string, src: string) => {
			if (isAlreadyProxied(src)) return full;
			return `![${alt}](${toRepoImageUrl(baseFilePath, src)})`;
		});
		return out;
	}

	let renderedMarkdown = $derived(
		showingMdPreview && activeFile && activePath
			? prepareMarkdownForPreview(activeFile.content, activePath)
			: ''
	);

	function startSidebarResize(e: PointerEvent) {
		if (e.button !== 0 && e.pointerType === 'mouse') return;
		const startX = e.clientX;
		const startW = sidebarWidth;
		const onMove = (ev: PointerEvent) => {
			sidebarWidth = Math.max(190, Math.min(440, startW + (ev.clientX - startX)));
		};
		const onUp = () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
	}

	function formatSize(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
	}

	function formatDate(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
	}

	function toggleDir(path: string) {
		const next = new Set(expandedDirs);
		if (next.has(path)) next.delete(path);
		else next.add(path);
		expandedDirs = next;
	}

	function expandParents(filePath: string) {
		const parts = filePath.split('/');
		if (parts.length <= 1) return;
		const next = new Set(expandedDirs);
		let cur = '';
		for (let i = 0; i < parts.length - 1; i++) {
			cur = cur ? `${cur}/${parts[i]}` : parts[i];
			next.add(cur);
		}
		expandedDirs = next;
	}

	async function loadTree(url: string, sha: string) {
		treeLoading = true;
		treeError = null;
		repoMeta = null;
		files = [];
		openTabs = [];
		activePath = null;
		fileCache = {};
		fileErrors = {};
		expandedDirs = new Set();
		searchMatches = [];
		commits = [];
		commitsLoadedFor = '';

		try {
			const qs = new URLSearchParams({ action: 'tree', url });
			if (sha) qs.set('ref', sha);
			const res = await fetch(`${apiBase}?${qs.toString()}`);
			const payload = (await res.json().catch(() => ({}))) as RepoTreePayload;
			if (!res.ok) {
				treeError = payload.error || 'Could not load repository files.';
				return;
			}
			repoMeta = payload;
			files = payload.files ?? [];

			// Pre-expand src/app if present and auto-open README or package.json for instant orientation.
			const initialDirs = new Set<string>();
			for (const f of files) {
				const top = f.path.split('/')[0];
				if (f.path.includes('/') && (top === 'src' || top === 'app' || top === 'lib')) {
					initialDirs.add(top);
				}
			}
			expandedDirs = initialDirs;

			const readme =
				files.find((f) => /^readme\.(md|mdx|markdown)$/i.test(f.path)) ??
				files.find((f) => f.path === 'package.json') ??
				files[0];
			if (readme) {
				void openFile(readme.path);
			}
		} catch {
			treeError = 'Network error loading repository from git cache.';
		} finally {
			treeLoading = false;
		}
	}

	async function openFile(path: string, line: number | null = null) {
		if (!openTabs.includes(path)) {
			openTabs = [...openTabs, path];
		}
		activePath = path;
		targetLine = line;
		expandParents(path);

		const existing = fileCache[path];
		if (existing) {
			if (!existing.binary) {
				void ensureHighlightLang(existing.language).then((loaded) => {
					if (loaded) highlightTick++;
				});
			}
			if (line) void scrollToLine(line);
			return;
		}

		fileLoading = { ...fileLoading, [path]: true };
		const nextErrors = { ...fileErrors };
		delete nextErrors[path];
		fileErrors = nextErrors;

		try {
			const qs = new URLSearchParams({ action: 'file', url: repoUrl, path });
			if (commitSha) qs.set('ref', commitSha);
			const res = await fetch(`${apiBase}?${qs.toString()}`);
			const payload = (await res.json().catch(() => ({}))) as RepoFilePayload;
			if (!res.ok) {
				fileErrors = { ...fileErrors, [path]: payload.error || 'Could not read file.' };
				return;
			}
			fileCache = { ...fileCache, [path]: payload };
			if (!payload.binary) {
				void ensureHighlightLang(payload.language).then((loaded) => {
					if (loaded) highlightTick++;
				});
			}
			if (line) void scrollToLine(line);
		} catch {
			fileErrors = { ...fileErrors, [path]: 'Network error reading file.' };
		} finally {
			const nextLoading = { ...fileLoading };
			delete nextLoading[path];
			fileLoading = nextLoading;
		}
	}

	async function scrollToLine(line: number) {
		await tick();
		if (!editorScrollEl) return;
		const row = editorScrollEl.querySelector(`[data-ln="${line}"]`);
		if (row instanceof HTMLElement) {
			row.scrollIntoView({ block: 'center', behavior: 'smooth' });
		}
	}

	function closeTab(path: string, e: MouseEvent) {
		e.stopPropagation();
		const idx = openTabs.indexOf(path);
		if (idx < 0) return;
		const next = openTabs.filter((p) => p !== path);
		openTabs = next;
		if (activePath === path) {
			activePath = next[Math.max(0, idx - 1)] ?? null;
			targetLine = null;
		}
	}

	function scheduleSearch() {
		if (searchTimer) clearTimeout(searchTimer);
		const q = searchQuery.trim();
		if (!q) {
			searchMatches = [];
			searchTruncated = false;
			searchLoading = false;
			return;
		}
		searchLoading = true;
		searchTimer = setTimeout(async () => {
			try {
				const qs = new URLSearchParams({ action: 'search', url: repoUrl, q });
				if (commitSha) qs.set('ref', commitSha);
				const res = await fetch(`${apiBase}?${qs.toString()}`);
				if (res.ok) {
					const payload = (await res.json()) as {
						truncated: boolean;
						matches: RepoSearchMatch[];
					};
					searchMatches = payload.matches ?? [];
					searchTruncated = Boolean(payload.truncated);
				}
			} finally {
				searchLoading = false;
			}
		}, 220);
	}

	async function loadCommits() {
		if (commitsLoadedFor === repoUrl || commitsLoading) return;
		commitsLoading = true;
		try {
			const qs = new URLSearchParams({ action: 'commits', url: repoUrl });
			const res = await fetch(`${apiBase}?${qs.toString()}`);
			if (res.ok) {
				const payload = (await res.json()) as { commits: RepoCommitSummary[] };
				commits = payload.commits ?? [];
				commitsLoadedFor = repoUrl;
			}
		} finally {
			commitsLoading = false;
		}
	}

	async function copyActiveFile() {
		if (!activeFile || activeFile.binary) return;
		try {
			await navigator.clipboard.writeText(activeFile.content);
			copied = true;
			setTimeout(() => (copied = false), 1500);
		} catch {}
	}

	async function openQuickPicker() {
		quickOpen = true;
		quickQuery = '';
		quickIdx = 0;
		await tick();
		quickInputEl?.focus();
	}

	function handleKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
			e.preventDefault();
			e.stopPropagation();
			void openQuickPicker();
		} else if (e.key === 'Escape' && quickOpen) {
			e.preventDefault();
			quickOpen = false;
		}
	}

	$effect(() => {
		const url = repoUrl;
		const sha = commitSha;
		if (url) {
			void loadTree(url, sha);
		}
	});

	$effect(() => {
		if (activity === 'commits' && repoUrl) {
			void loadCommits();
		}
	});

	onMount(() => {
		window.addEventListener('keydown', handleKeydown);
		return () => {
			window.removeEventListener('keydown', handleKeydown);
			if (searchTimer) clearTimeout(searchTimer);
		};
	});
</script>

<div class="ide-shell">
	<div class="ide-main">
		<!-- Slim activity rail -->
		<aside class="ide-rail" aria-label="Code explorer views">
			<button
				type="button"
				class="ide-rail-btn"
				class:is-active={sidebarOpen && activity === 'explorer'}
				title="Explorer"
				aria-label="Explorer"
				onclick={() => {
					if (activity === 'explorer' && sidebarOpen) sidebarOpen = false;
					else {
						activity = 'explorer';
						sidebarOpen = true;
					}
				}}
			>
				<Files size={17} weight={activity === 'explorer' && sidebarOpen ? 'fill' : 'regular'} />
			</button>
			<button
				type="button"
				class="ide-rail-btn"
				class:is-active={sidebarOpen && activity === 'search'}
				title="Search in repo"
				aria-label="Search in repo"
				onclick={() => {
					if (activity === 'search' && sidebarOpen) sidebarOpen = false;
					else {
						activity = 'search';
						sidebarOpen = true;
					}
				}}
			>
				<MagnifyingGlass size={17} weight={activity === 'search' && sidebarOpen ? 'bold' : 'regular'} />
			</button>
			<button
				type="button"
				class="ide-rail-btn"
				class:is-active={sidebarOpen && activity === 'commits'}
				title="Recent commits"
				aria-label="Recent commits"
				onclick={() => {
					if (activity === 'commits' && sidebarOpen) sidebarOpen = false;
					else {
						activity = 'commits';
						sidebarOpen = true;
					}
				}}
			>
				<ClockCounterClockwise size={17} weight={activity === 'commits' && sidebarOpen ? 'bold' : 'regular'} />
			</button>
			<div class="ide-rail-spacer"></div>
			<button
				type="button"
				class="ide-rail-btn"
				title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
				aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
				onclick={() => (sidebarOpen = !sidebarOpen)}
			>
				<SidebarSimple size={16} weight="regular" />
			</button>
		</aside>

		<!-- Sidebar panel -->
		{#if sidebarOpen}
			<aside class="ide-side" style="width: {sidebarWidth}px">
				<header class="ide-side-head">
					<span class="ide-side-title" class:is-repo={activity === 'explorer'}>
						{activity === 'explorer'
							? repoMeta?.label?.split('/').pop() || 'Explorer'
							: activity === 'search'
								? 'Search'
								: 'Commits'}
					</span>
					{#if activity === 'explorer' && files.length > 0}
						<span class="ide-side-count num">{files.length}</span>
					{/if}
				</header>

				{#if activity === 'explorer'}
					<div class="ide-side-search">
						<MagnifyingGlass size={12} weight="regular" />
						<input
							type="search"
							bind:value={treeFilter}
							placeholder="Filter files…"
							aria-label="Filter repository files"
						/>
					</div>
					<div class="ide-side-scroll">
						{#if treeLoading}
							<div class="ide-side-msg">Cloning read-only snapshot…</div>
						{:else if treeError}
							<div class="ide-side-msg is-err">{treeError}</div>
						{:else if visibleTreeRows.length === 0}
							<div class="ide-side-msg">No matching files.</div>
						{:else}
							{#each visibleTreeRows as row (row.key)}
								{#if row.isDir}
									<button
										type="button"
										class="ide-tree-row is-dir"
										style="--d: {row.depth}"
										onclick={() => toggleDir(row.path)}
										title={row.path}
									>
										<span class="ide-caret">
											{#if row.expanded}
												<CaretDown size={11} weight="bold" />
											{:else}
												<CaretRight size={11} weight="bold" />
											{/if}
										</span>
										<span class="ide-ico">
											{#if row.expanded}
												<FolderOpen size={14} weight="duotone" />
											{:else}
												<Folder size={14} weight="duotone" />
											{/if}
										</span>
										<span class="ide-name">{row.name}</span>
									</button>
								{:else}
									{@const logo = getFileLogoSvg(row.name)}
									<button
										type="button"
										class="ide-tree-row"
										class:is-active={activePath === row.path}
										style="--d: {row.depth}"
										onclick={() => openFile(row.path)}
										title={row.path}
									>
										<span class="ide-caret"></span>
										<span class="ide-ico">
											{#if logo}
												<!-- eslint-disable-next-line svelte/no-at-html-tags -->
												<span class="ide-svg-ico">{@html logo}</span>
											{:else}
												<FileCode size={13} weight="regular" />
											{/if}
										</span>
										<span class="ide-name">{row.name}</span>
										{#if treeFilter.trim()}
											<span class="ide-hint">{row.path.split('/').slice(0, -1).join('/')}</span>
										{/if}
									</button>
								{/if}
							{/each}
						{/if}
					</div>
				{:else if activity === 'search'}
					<div class="ide-side-search">
						<MagnifyingGlass size={12} weight="regular" />
						<input
							type="search"
							bind:value={searchQuery}
							oninput={scheduleSearch}
							placeholder="Search text (git grep)…"
							aria-label="Search text across repository"
						/>
					</div>
					<div class="ide-side-scroll">
						{#if !searchQuery.trim()}
							<div class="ide-side-msg">Type to search across all text files instantly from the git cache.</div>
						{:else if searchLoading}
							<div class="ide-side-msg">Searching…</div>
						{:else if groupedMatches.length === 0}
							<div class="ide-side-msg">No matches for “{searchQuery.trim()}”.</div>
						{:else}
							{#each groupedMatches as [path, list] (path)}
								<div class="ide-match-group">
									<div class="ide-match-file" title={path}>
										<span>{path.split('/').pop()}</span>
										<span class="ide-side-count num">{list.length}</span>
									</div>
									{#each list as m (`${m.path}:${m.line}`)}
										<button
											type="button"
											class="ide-match-row"
											onclick={() => openFile(m.path, m.line)}
										>
											<span class="ide-match-ln num">{m.line}</span>
											<span class="ide-match-txt">{m.text.trim()}</span>
										</button>
									{/each}
								</div>
							{/each}
							{#if searchTruncated}
								<div class="ide-side-msg">Showing first 120 matches. Narrow your query for more.</div>
							{/if}
						{/if}
					</div>
				{:else}
					<div class="ide-side-scroll">
						{#if commitsLoading}
							<div class="ide-side-msg">Loading commits…</div>
						{:else if commits.length === 0}
							<div class="ide-side-msg">No commits available in shallow snapshot.</div>
						{:else}
							{#each commits as c (c.sha)}
								<div class="ide-commit">
									<div class="ide-commit-msg">{c.message}</div>
									<div class="ide-commit-meta">
										<code>{c.shortSha}</code>
										<span>{c.author}</span>
										<span>{formatDate(c.date)}</span>
									</div>
								</div>
							{/each}
						{/if}
					</div>
				{/if}
			</aside>
			<div
				class="ide-resizer"
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize explorer sidebar"
				onpointerdown={startSidebarResize}
			></div>
		{/if}

		<!-- Editor column -->
		<section class="ide-editor-col">
			<!-- Open tabs + quick actions -->
			<header class="ide-tabbar">
				<div class="ide-tabs" role="tablist" aria-label="Open files">
					{#each openTabs as tabPath (tabPath)}
						{@const tabName = tabPath.split('/').pop() || tabPath}
						{@const tabLogo = getFileLogoSvg(tabName)}
						<div
							role="tab"
							tabindex="0"
							aria-selected={activePath === tabPath}
							class="ide-tab"
							class:is-active={activePath === tabPath}
							onclick={() => openFile(tabPath)}
							onkeydown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									void openFile(tabPath);
								}
							}}
							title={tabPath}
						>
							{#if tabLogo}
								<!-- eslint-disable-next-line svelte/no-at-html-tags -->
								<span class="ide-svg-ico">{@html tabLogo}</span>
							{:else}
								<FileCode size={12} weight="regular" />
							{/if}
							<span>{tabName}</span>
							<button
								type="button"
								class="ide-tab-x"
								aria-label="Close {tabName}"
								onclick={(e) => closeTab(tabPath, e)}
							>
								<X size={11} weight="bold" />
							</button>
						</div>
					{/each}
				</div>

				<div class="ide-bar-actions">
					<button
						type="button"
						class="ide-icon-btn"
						title="Quick open file (⌘P)"
						aria-label="Quick open file"
						onclick={openQuickPicker}
						disabled={files.length === 0}
					>
						<MagnifyingGlass size={13} weight="regular" />
						<span class="ide-kbd">⌘P</span>
					</button>
					{#if activeFile && !activeFile.binary}
						{#if isMarkdownActive && activePath}
							<button
								type="button"
								class="ide-icon-btn"
								class:is-on={showingMdPreview}
								title={showingMdPreview ? 'View Markdown source' : 'Preview Markdown'}
								onclick={() => {
									if (activePath) mdPreview = { ...mdPreview, [activePath]: !showingMdPreview };
								}}
							>
								<Eye size={13} weight="regular" />
								<span>{showingMdPreview ? 'Source' : 'Preview'}</span>
							</button>
						{/if}
						{#if !showingMdPreview}
							<button
								type="button"
								class="ide-icon-btn"
								class:is-on={wordWrap}
								title="Toggle word wrap"
								aria-label="Toggle word wrap"
								onclick={() => (wordWrap = !wordWrap)}
							>
								<TextAlignLeft size={13} weight="regular" />
							</button>
						{/if}
						<button
							type="button"
							class="ide-icon-btn"
							title="Copy file contents"
							aria-label="Copy file contents"
							onclick={copyActiveFile}
						>
							{#if copied}
								<Check size={13} weight="bold" />
							{:else}
								<Copy size={13} weight="regular" />
							{/if}
						</button>
					{/if}
					{#if onOpenSpaces}
						<button
							type="button"
							class="ide-spaces-btn"
							onclick={onOpenSpaces}
							title="Open in Hack Club Spaces to run or build code safely"
						>
							<span>Open in Spaces</span>
							<ArrowSquareOut size={12} weight="regular" />
						</button>
					{/if}
				</div>
			</header>

			{#if activePath}
				<div class="ide-crumb">
					{#each breadcrumbs as seg, i (`${i}:${seg}`)}
						{#if i > 0}<span class="ide-crumb-sep">/</span>{/if}
						<span class:is-last={i === breadcrumbs.length - 1}>{seg}</span>
					{/each}
					{#if activeFile?.truncated}
						<span class="ide-trunc-pill">Truncated at 512 KB</span>
					{/if}
				</div>
			{/if}

			<div class="ide-viewport" bind:this={editorScrollEl}>
				{#if treeLoading}
					<div class="ide-empty">
						<span class="ide-spinner"></span>
						<p>Fetching read-only snapshot via git…</p>
						<small>Cached locally on the server so browsing never hits GitHub API rate limits.</small>
					</div>
				{:else if treeError}
					<div class="ide-empty">
						<p class="ide-err-title">Could not open repository</p>
						<small>{treeError}</small>
						{#if onOpenSpaces}
							<button type="button" class="ide-spaces-btn is-lg" onclick={onOpenSpaces}>
								<span>Open in Spaces instead</span>
								<ArrowSquareOut size={13} weight="regular" />
							</button>
						{/if}
					</div>
				{:else if !activePath}
					<div class="ide-empty">
						<p class="ide-empty-title">{repoMeta?.label ?? 'Code Explorer'}</p>
						<small>Select a file in the explorer or press <code>⌘P</code> to jump to any file.</small>
						{#if onOpenSpaces}
							<button type="button" class="ide-spaces-btn is-lg" onclick={onOpenSpaces}>
								<span>Want to run code? Open in Spaces</span>
								<ArrowSquareOut size={13} weight="regular" />
							</button>
						{/if}
					</div>
				{:else if activeLoading}
					<div class="ide-empty">
						<span class="ide-spinner"></span>
						<small>Loading {activePath}…</small>
					</div>
				{:else if activeError}
					<div class="ide-empty">
						<p class="ide-err-title">Could not read file</p>
						<small>{activeError}</small>
					</div>
				{:else if activeFile?.binary}
					<div class="ide-empty">
						<p class="ide-empty-title">Binary file</p>
						<small>{activeFile.path} ({formatSize(activeFile.size)}) cannot be previewed as text.</small>
						{#if onOpenSpaces}
							<button type="button" class="ide-spaces-btn is-lg" onclick={onOpenSpaces}>
								<span>Inspect in Spaces</span>
								<ArrowSquareOut size={13} weight="regular" />
							</button>
						{/if}
					</div>
				{:else if showingMdPreview && activeFile}
					<div class="ide-md-pad">
						<MarkdownViewer markdown={renderedMarkdown} allowHtml />
					</div>
				{:else if activeFile}
					<div class="ide-code-wrap" class:is-wrap={wordWrap}>
						<table class="ide-code-table">
							<tbody>
								{#if highlightedLines.length > 0}
									{#each highlightedLines as htmlLine, idx (idx)}
										{@const ln = idx + 1}
										<tr data-ln={ln} class:is-hit={targetLine === ln}>
											<td class="ide-ln num">{ln}</td>
											<!-- eslint-disable-next-line svelte/no-at-html-tags -->
											<td class="ide-src">{@html htmlLine || ' '}</td>
										</tr>
									{/each}
								{:else}
									{#each plainLines as line, idx (idx)}
										{@const ln = idx + 1}
										<tr data-ln={ln} class:is-hit={targetLine === ln}>
											<td class="ide-ln num">{ln}</td>
											<td class="ide-src">{line || ' '}</td>
										</tr>
									{/each}
								{/if}
							</tbody>
						</table>
					</div>
				{/if}
			</div>

			<!-- Status bar -->
			<footer class="ide-status">
				<div class="ide-st-left">
					<span class="ide-st-pill">git cache · read-only</span>
					{#if repoMeta}
						<span class="ide-st-item mono">{repoMeta.branch} @ {repoMeta.headSha.slice(0, 7)}</span>
					{/if}
				</div>
				<div class="ide-st-right">
					{#if activeFile && !activeFile.binary}
						<span class="ide-st-item mono">{activeFile.language}</span>
						<span class="ide-st-item num">{activeFile.lines} ln</span>
						{#if activeFile.size > 0}
							<span class="ide-st-item num">{formatSize(activeFile.size)}</span>
						{/if}
					{/if}
					{#if onOpenSpaces}
						<button type="button" class="ide-st-cta" onclick={onOpenSpaces}>
							Run in Spaces →
						</button>
					{/if}
				</div>
			</footer>
		</section>
	</div>

	{#if quickOpen}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="ide-qo-backdrop" onclick={() => (quickOpen = false)}>
			<div class="ide-qo" onclick={(e) => e.stopPropagation()} role="dialog" aria-label="Quick open file" tabindex="-1">
				<div class="ide-qo-input-wrap">
					<MagnifyingGlass size={14} weight="regular" />
					<input
						bind:this={quickInputEl}
						type="text"
						bind:value={quickQuery}
						placeholder="Search files by path…"
						oninput={() => (quickIdx = 0)}
						onkeydown={(e) => {
							if (e.key === 'ArrowDown') {
								e.preventDefault();
								quickIdx = Math.min(quickResults.length - 1, quickIdx + 1);
							} else if (e.key === 'ArrowUp') {
								e.preventDefault();
								quickIdx = Math.max(0, quickIdx - 1);
							} else if (e.key === 'Enter' && quickResults[quickIdx]) {
								e.preventDefault();
								void openFile(quickResults[quickIdx].path);
								quickOpen = false;
							} else if (e.key === 'Escape') {
								e.preventDefault();
								quickOpen = false;
							}
						}}
					/>
				</div>
				<div class="ide-qo-list">
					{#if quickResults.length === 0}
						<div class="ide-side-msg">No matching files.</div>
					{:else}
						{#each quickResults as f, i (f.path)}
							{@const qName = f.path.split('/').pop() || f.path}
							{@const qDir = f.path.split('/').slice(0, -1).join('/')}
							<button
								type="button"
								class="ide-qo-row"
								class:is-sel={i === quickIdx}
								onclick={() => {
									void openFile(f.path);
									quickOpen = false;
								}}
							>
								<span class="ide-qo-name">{qName}</span>
								{#if qDir}
									<span class="ide-qo-dir">{qDir}</span>
								{/if}
							</button>
						{/each}
					{/if}
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	.ide-shell {
		position: relative;
		width: 100%;
		height: 100%;
		min-height: 480px;
		padding-bottom: 58px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		background: var(--color-tray);
		color: var(--color-fg);
		font-family: var(--font-sans);
		overflow: hidden;
	}
	.ide-main {
		flex: 1;
		min-height: 0;
		display: flex;
		overflow: hidden;
	}
	.ide-rail {
		width: 40px;
		flex-shrink: 0;
		background: var(--color-tray);
		border-right: 1px solid var(--color-border);
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 6px 0;
		gap: 4px;
	}
	.ide-rail-btn {
		width: 30px;
		height: 30px;
		border: 0;
		border-radius: 8px;
		background: transparent;
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		cursor: pointer;
		transition: background 120ms ease, color 120ms ease;
	}
	.ide-rail-btn:hover {
		background: var(--color-surface-hover);
		color: var(--color-fg);
	}
	.ide-rail-btn.is-active {
		background: var(--color-surface);
		color: var(--color-fg);
		box-shadow: var(--shadow-xs);
	}
	.ide-rail-spacer {
		flex: 1;
	}

	.ide-side {
		width: 256px;
		flex-shrink: 0;
		background: var(--color-tray);
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.ide-resizer {
		width: 5px;
		flex-shrink: 0;
		cursor: col-resize;
		background: transparent;
		border-left: 1px solid var(--color-border);
		transition: background 120ms ease;
	}
	.ide-resizer:hover {
		background: var(--color-border-strong);
	}
	.ide-side-head {
		height: 36px;
		padding: 0 12px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		border-bottom: 1px solid var(--color-border);
	}
	.ide-side-title {
		font-size: 11px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--color-fg-2);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ide-side-title.is-repo {
		text-transform: none;
		letter-spacing: -0.01em;
		font-size: 12.5px;
		color: var(--color-fg);
	}
	.ide-side-count {
		font-size: 10.5px;
		color: var(--color-fg-faint);
		font-family: var(--font-mono);
	}
	.ide-side-search {
		margin: 8px 8px 6px;
		height: 28px;
		padding: 0 8px;
		border-radius: 8px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--color-fg-faint);
	}
	.ide-side-search input {
		width: 100%;
		border: 0;
		background: transparent;
		color: var(--color-fg);
		font-size: 12px;
		outline: none;
	}
	.ide-side-scroll {
		flex: 1;
		overflow: auto;
		padding: 4px 6px 14px;
	}
	.ide-side-msg {
		padding: 12px 8px;
		font-size: 12px;
		line-height: 1.45;
		color: var(--color-fg-muted);
	}
	.ide-side-msg.is-err {
		color: var(--color-danger-text);
	}
	.ide-tree-row {
		width: 100%;
		height: 24px;
		padding: 0 8px 0 calc(6px + var(--d, 0) * 12px);
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--color-fg-2);
		font-size: 12px;
		display: flex;
		align-items: center;
		gap: 5px;
		text-align: left;
		cursor: pointer;
		white-space: nowrap;
		overflow: hidden;
	}
	.ide-tree-row:hover {
		background: var(--color-surface-hover);
		color: var(--color-fg);
	}
	.ide-tree-row.is-active {
		background: var(--color-surface);
		color: var(--color-fg);
		font-weight: 600;
		box-shadow: inset 0 0 0 1px var(--color-border);
	}
	.ide-caret {
		width: 12px;
		display: grid;
		place-items: center;
		flex-shrink: 0;
		color: var(--color-fg-faint);
	}
	.ide-ico {
		width: 15px;
		height: 15px;
		display: grid;
		place-items: center;
		flex-shrink: 0;
		color: var(--color-fg-muted);
	}
	.ide-svg-ico {
		width: 14px;
		height: 14px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}
	.ide-svg-ico :global(svg) {
		width: 13px;
		height: 13px;
		display: block;
	}
	.ide-name {
		overflow: hidden;
		text-overflow: ellipsis;
		flex: 1;
		min-width: 0;
	}
	.ide-hint {
		font-size: 10px;
		color: var(--color-fg-faint);
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 80px;
	}
	.ide-match-group {
		margin-bottom: 8px;
	}
	.ide-match-file {
		padding: 4px 6px;
		font-size: 11.5px;
		font-weight: 600;
		color: var(--color-fg);
		display: flex;
		justify-content: space-between;
		gap: 6px;
	}
	.ide-match-row {
		width: 100%;
		padding: 3px 6px;
		border: 0;
		border-radius: 5px;
		background: transparent;
		color: var(--color-fg-muted);
		font-family: var(--font-mono);
		font-size: 11px;
		display: flex;
		gap: 7px;
		text-align: left;
		cursor: pointer;
	}
	.ide-match-row:hover {
		background: var(--color-surface-hover);
		color: var(--color-fg);
	}
	.ide-match-ln {
		color: var(--color-fg-faint);
		flex-shrink: 0;
		min-width: 24px;
		text-align: right;
	}
	.ide-match-txt {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ide-commit {
		padding: 8px;
		border-bottom: 1px solid var(--color-border);
	}
	.ide-commit-msg {
		font-size: 12px;
		font-weight: 500;
		color: var(--color-fg);
		line-height: 1.35;
	}
	.ide-commit-meta {
		margin-top: 4px;
		display: flex;
		align-items: center;
		gap: 7px;
		font-size: 10.5px;
		color: var(--color-fg-faint);
	}
	.ide-commit-meta code {
		font-family: var(--font-mono);
		font-size: 10px;
		color: var(--color-fg-muted);
	}

	.ide-editor-col {
		flex: 1;
		min-width: 0;
		min-height: 0;
		display: flex;
		flex-direction: column;
		background: var(--color-code-bg);
	}
	.ide-tabbar {
		height: 36px;
		background: var(--color-tray);
		border-bottom: 1px solid var(--color-border);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding-right: 48px;
		flex-shrink: 0;
	}
	.ide-tabs {
		display: flex;
		align-items: stretch;
		height: 100%;
		overflow-x: auto;
		min-width: 0;
		flex: 1;
		scrollbar-width: none;
	}
	.ide-tabs::-webkit-scrollbar {
		display: none;
	}
	.ide-tab {
		height: 100%;
		padding: 0 8px 0 11px;
		border-right: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-fg-muted);
		font-size: 12px;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
		white-space: nowrap;
		flex-shrink: 0;
	}
	.ide-tab:hover {
		background: var(--color-surface-hover);
		color: var(--color-fg);
	}
	.ide-tab.is-active {
		background: var(--color-code-bg);
		color: var(--color-fg);
		font-weight: 600;
		box-shadow: inset 0 2px 0 var(--color-fg);
	}
	.ide-tab-x {
		width: 18px;
		height: 18px;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: var(--color-fg-faint);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.ide-tab-x:hover {
		background: var(--color-surface-hover);
		color: var(--color-fg);
	}
	.ide-bar-actions {
		display: flex;
		align-items: center;
		gap: 4px;
		flex-shrink: 0;
	}
	.ide-icon-btn {
		height: 24px;
		padding: 0 7px;
		border-radius: 6px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg-muted);
		font-size: 11px;
		font-weight: 500;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		cursor: pointer;
	}
	.ide-icon-btn:hover:not(:disabled) {
		background: var(--color-surface);
		border-color: var(--color-border);
		color: var(--color-fg);
	}
	.ide-icon-btn.is-on {
		background: var(--color-surface);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.ide-icon-btn:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.ide-kbd {
		font-family: var(--font-mono);
		font-size: 9.5px;
		color: var(--color-fg-faint);
	}
	.ide-spaces-btn {
		height: 24px;
		padding: 0 9px;
		border-radius: 999px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-cta);
		color: var(--color-on-cta);
		font-size: 11px;
		font-weight: 600;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		cursor: pointer;
		white-space: nowrap;
	}
	.ide-spaces-btn:hover {
		background: var(--color-cta-hover);
	}
	.ide-spaces-btn.is-lg {
		margin-top: 8px;
		height: 30px;
		padding: 0 13px;
		font-size: 12px;
	}

	.ide-crumb {
		height: 26px;
		padding: 0 12px;
		border-bottom: 1px solid var(--color-border);
		background: var(--color-code-bg);
		font-family: var(--font-mono);
		font-size: 11px;
		color: var(--color-fg-faint);
		display: flex;
		align-items: center;
		gap: 5px;
		flex-shrink: 0;
		overflow-x: auto;
	}
	.ide-crumb .is-last {
		color: var(--color-fg);
		font-weight: 500;
	}
	.ide-trunc-pill {
		margin-left: auto;
		font-size: 10px;
		padding: 1px 6px;
		border-radius: 999px;
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}

	.ide-viewport {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.ide-md-pad {
		max-width: 820px;
		padding: 20px 26px 48px;
	}
	.ide-code-wrap {
		padding: 8px 0 40px;
	}
	.ide-code-table {
		width: 100%;
		border-collapse: collapse;
		font-family: var(--font-mono);
		font-size: 12px;
		line-height: 1.58;
	}
	.ide-code-table tr.is-hit {
		background: var(--color-warn-soft);
	}
	.ide-ln {
		width: 52px;
		padding: 0 12px 0 8px;
		text-align: right;
		color: var(--color-fg-faint);
		user-select: none;
		vertical-align: top;
	}
	.ide-src {
		padding: 0 18px 0 6px;
		white-space: pre;
		color: var(--color-fg);
	}
	.ide-code-wrap.is-wrap .ide-src {
		white-space: pre-wrap;
		word-break: break-word;
	}
	:global(:root[data-theme='dark']) .ide-src :global(span[style*='--shiki-dark']) {
		color: var(--shiki-dark) !important;
	}

	.ide-empty {
		height: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 32px;
		text-align: center;
		color: var(--color-fg-muted);
	}
	.ide-empty-title {
		margin: 0;
		font-size: 14px;
		font-weight: 600;
		color: var(--color-fg);
	}
	.ide-err-title {
		margin: 0;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-danger-text);
	}
	.ide-empty small {
		font-size: 12px;
		line-height: 1.45;
		max-width: 420px;
	}
	.ide-empty code {
		font-family: var(--font-mono);
		font-size: 11px;
		padding: 1px 5px;
		border-radius: 5px;
		background: var(--color-tray);
	}
	.ide-spinner {
		width: 18px;
		height: 18px;
		border-radius: 999px;
		border: 2px solid var(--color-border-strong);
		border-top-color: var(--color-fg);
		animation: ide-spin 0.8s linear infinite;
	}
	@keyframes ide-spin {
		to {
			transform: rotate(360deg);
		}
	}

	.ide-status {
		height: 26px;
		padding: 0 50px 0 12px;
		background: var(--color-tray);
		border-top: 1px solid var(--color-border);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		font-size: 11px;
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.ide-st-left,
	.ide-st-right {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.ide-st-pill {
		font-family: var(--font-mono);
		color: var(--color-fg-2);
		font-weight: 500;
	}
	.ide-st-cta {
		border: 0;
		background: transparent;
		color: var(--color-fg);
		font-size: 10.5px;
		font-weight: 600;
		cursor: pointer;
		padding: 0 4px;
	}
	.ide-st-cta:hover {
		text-decoration: underline;
	}

	.ide-qo-backdrop {
		position: absolute;
		inset: 0;
		z-index: 40;
		background: rgba(0, 0, 0, 0.25);
		display: flex;
		align-items: flex-start;
		justify-content: center;
		padding-top: 42px;
	}
	.ide-qo {
		width: min(520px, 92%);
		max-height: 360px;
		border-radius: 12px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		box-shadow: var(--shadow-pop);
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}
	.ide-qo-input-wrap {
		padding: 10px 12px;
		border-bottom: 1px solid var(--color-border);
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--color-fg-faint);
	}
	.ide-qo-input-wrap input {
		width: 100%;
		border: 0;
		background: transparent;
		color: var(--color-fg);
		font-size: 13px;
		outline: none;
	}
	.ide-qo-list {
		overflow: auto;
		padding: 4px;
	}
	.ide-qo-row {
		width: 100%;
		padding: 7px 10px;
		border: 0;
		border-radius: 7px;
		background: transparent;
		color: var(--color-fg);
		font-size: 12px;
		display: flex;
		align-items: baseline;
		gap: 8px;
		text-align: left;
		cursor: pointer;
	}
	.ide-qo-row:hover,
	.ide-qo-row.is-sel {
		background: var(--color-tray);
	}
	.ide-qo-name {
		font-weight: 600;
		white-space: nowrap;
	}
	.ide-qo-dir {
		font-family: var(--font-mono);
		font-size: 10.5px;
		color: var(--color-fg-faint);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
