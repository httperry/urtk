<script lang="ts">
	import type { DiffFile } from '@urtk/types';
	import {
		ArrowRight,
		ArrowSquareOut,
		CaretDown,
		CaretRight,
		Check,
		FileCode,
		FileMinus,
		FilePlus,
		GitCommit,
		GitDiff,
		ImageSquare,
		MagnifyingGlass
	} from 'phosphor-svelte';
	import { CODE_LANG_LOGOS, FALLBACK_CODE_LOGO } from './codeLogos';

	export interface DiffCommitOption {
		sha: string;
		message: string;
		date?: string;
	}

	let {
		files,
		fromSha,
		toSha,
		commits = [],
		loading = false,
		error = null,
		repoUrl,
		onCompareChange
	}: {
		files: DiffFile[];
		fromSha?: string;
		toSha?: string;
		commits?: DiffCommitOption[];
		loading?: boolean;
		error?: string | null;
		repoUrl?: string;
		onCompareChange?: (baseSha: string, headSha: string) => void;
	} = $props();

	let statusFilter = $state<'all' | 'added' | 'modified' | 'deleted'>('all');
	let collapsed = $state<Record<string, boolean>>({});
	let fileQuery = $state('');
	let activePath = $state<string | null>(null);
	let closedFolders = $state<Record<string, boolean>>({});

	type TreeEntry =
		| { kind: 'folder'; key: string; name: string; depth: number; count: number }
		| { kind: 'file'; key: string; name: string; depth: number; file: DiffFile };

	let treeEntries = $derived.by((): TreeEntry[] => {
		interface FolderNode {
			name: string;
			key: string;
			folders: Map<string, FolderNode>;
			files: DiffFile[];
		}
		const root: FolderNode = { name: '', key: '', folders: new Map(), files: [] };
		for (const f of filteredFiles) {
			const parts = f.path.split('/');
			let cur = root;
			for (let i = 0; i < parts.length - 1; i++) {
				const seg = parts[i];
				const key = cur.key ? `${cur.key}/${seg}` : seg;
				let child = cur.folders.get(seg);
				if (!child) {
					child = { name: seg, key, folders: new Map(), files: [] };
					cur.folders.set(seg, child);
				}
				cur = child;
			}
			cur.files.push(f);
		}
		function countFiles(node: FolderNode): number {
			let n = node.files.length;
			for (const sub of node.folders.values()) n += countFiles(sub);
			return n;
		}
		const out: TreeEntry[] = [];
		const searching = fileQuery.trim().length > 0;
		function walk(node: FolderNode, depth: number) {
			const sortedFolders = [...node.folders.values()].sort((a, b) => a.name.localeCompare(b.name));
			for (const folder of sortedFolders) {
				out.push({ kind: 'folder', key: folder.key, name: folder.name, depth, count: countFiles(folder) });
				if (searching || !closedFolders[folder.key]) {
					walk(folder, depth + 1);
				}
			}
			const sortedFiles = [...node.files].sort((a, b) => a.path.localeCompare(b.path));
			for (const file of sortedFiles) {
				const name = file.path.slice(file.path.lastIndexOf('/') + 1);
				out.push({ kind: 'file', key: file.path, name, depth, file });
			}
		}
		walk(root, 0);
		return out;
	});

	function toggleFolder(key: string) {
		closedFolders = { ...closedFolders, [key]: !closedFolders[key] };
	}

	let openMenu = $state<'base' | 'head' | null>(null);
	let commitQuery = $state('');

	let filteredFiles = $derived.by(() => {
		const q = fileQuery.trim().toLowerCase();
		return files.filter((f) => {
			if (statusFilter !== 'all' && f.status !== statusFilter) return false;
			if (q && !f.path.toLowerCase().includes(q)) return false;
			return true;
		});
	});
	let totalIns = $derived(files.reduce((s, f) => s + f.insertions, 0));
	let totalDel = $derived(files.reduce((s, f) => s + f.deletions, 0));
	let counts = $derived({
		all: files.length,
		added: files.filter((f) => f.status === 'added').length,
		modified: files.filter((f) => f.status === 'modified').length,
		deleted: files.filter((f) => f.status === 'deleted').length
	});

	let allCollapsed = $derived(
		filteredFiles.length > 0 && filteredFiles.every((f) => collapsed[f.path])
	);

	let filteredCommits = $derived.by(() => {
		const q = commitQuery.trim().toLowerCase();
		if (!q) return commits;
		return commits.filter(
			(c) => c.sha.toLowerCase().includes(q) || c.message.toLowerCase().includes(q)
		);
	});

	let groupedCommits = $derived.by(() => {
		const groups: Array<{ key: string; label: string; commits: DiffCommitOption[] }> = [];
		const byKey = new Map<string, { key: string; label: string; commits: DiffCommitOption[] }>();
		for (const c of filteredCommits) {
			const label = formatDate(c.date) || 'Undated';
			let g = byKey.get(label);
			if (!g) {
				g = { key: label, label, commits: [] };
				byKey.set(label, g);
				groups.push(g);
			}
			g.commits.push(c);
		}
		return groups;
	});

	function scrollSelectedIntoCenter(node: HTMLElement) {
		requestAnimationFrame(() => {
			const target = node.querySelector<HTMLElement>('.cp-opt.selected');
			if (!target) return;
			const desiredTop = target.offsetTop - node.clientHeight / 2 + target.offsetHeight / 2;
			const maxScroll = Math.max(0, node.scrollHeight - node.clientHeight);
			node.scrollTop = Math.max(0, Math.min(maxScroll, desiredTop));
		});
	}

	let baseCommit = $derived(commits.find((c) => c.sha === fromSha) ?? null);
	let headCommit = $derived(commits.find((c) => c.sha === toSha) ?? null);

	function toggleAll() {
		const next = !allCollapsed;
		const map: Record<string, boolean> = { ...collapsed };
		for (const f of filteredFiles) map[f.path] = next;
		collapsed = map;
	}

	const EXT_TO_LANG: Record<string, string> = {
		ts: 'typescript',
		mts: 'typescript',
		cts: 'typescript',
		tsx: 'tsx',
		js: 'javascript',
		mjs: 'javascript',
		cjs: 'javascript',
		jsx: 'jsx',
		svelte: 'svelte',
		py: 'python',
		rs: 'rust',
		go: 'go',
		sql: 'sql',
		sh: 'bash',
		bash: 'bash',
		zsh: 'bash',
		html: 'html',
		htm: 'html',
		css: 'css',
		scss: 'scss',
		sass: 'sass',
		less: 'less',
		json: 'json',
		jsonc: 'jsonc',
		yml: 'yaml',
		yaml: 'yaml',
		md: 'markdown',
		mdx: 'mdx',
		toml: 'toml',
		ini: 'ini',
		env: 'dotenv',
		csv: 'csv',
		tsv: 'tsv',
		c: 'c',
		h: 'c',
		cpp: 'cpp',
		hpp: 'cpp',
		cs: 'csharp',
		java: 'java',
		rb: 'ruby',
		php: 'php',
		swift: 'swift',
		kt: 'kotlin',
		lua: 'lua',
		xml: 'xml',
		dockerfile: 'dockerfile'
	};

	const IMG_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'avif', 'svg']);

	function fileExt(path: string): string {
		const base = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
		if (base === 'dockerfile') return 'dockerfile';
		const dot = base.lastIndexOf('.');
		return dot >= 0 ? base.slice(dot + 1) : '';
	}

	function vscodeLogoFor(path: string): string | null {
		const ext = fileExt(path);
		if (IMG_EXTS.has(ext)) return null;
		const lang = EXT_TO_LANG[ext];
		if (lang && CODE_LANG_LOGOS[lang]) return CODE_LANG_LOGOS[lang];
		return FALLBACK_CODE_LOGO;
	}

	function isImageFile(path: string): boolean {
		return IMG_EXTS.has(fileExt(path));
	}

	function fileUrl(path: string): string | null {
		if (!repoUrl || !toSha || !/^[a-fA-F0-9]{7,40}$/.test(toSha)) return null;
		const m = repoUrl.match(/github\.com\/([^/]+)\/([^/]+?)(?:\.git|\/|$)/i);
		if (!m) return null;
		const owner = m[1];
		const repo = m[2];
		const segOk = (s: string) => s && s !== '.' && s !== '..' && /^[A-Za-z0-9._-]+$/.test(s);
		if (!segOk(owner) || !segOk(repo)) return null;
		const encodedPath = path
			.split('/')
			.map((seg) => encodeURIComponent(seg))
			.join('/');
		return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${toSha}/${encodedPath}`;
	}

	function formatDate(iso?: string): string {
		if (!iso) return '';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return '';
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	}

	function fileElementId(path: string): string {
		return `diff-file-${encodeURIComponent(path).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
	}

	function jumpToFile(path: string) {
		activePath = path;
		if (collapsed[path]) {
			collapsed = { ...collapsed, [path]: false };
		}
		requestAnimationFrame(() => {
			document.getElementById(fileElementId(path))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		});
	}

	function selectCommit(side: 'base' | 'head', sha: string) {
		openMenu = null;
		commitQuery = '';
		if (!onCompareChange) return;
		if (side === 'base' && toSha) onCompareChange(sha, toSha);
		else if (side === 'head' && fromSha) onCompareChange(fromSha, sha);
	}

	function handleWindowClick() {
		if (openMenu) {
			openMenu = null;
			commitQuery = '';
		}
	}

	function handleWindowKey(e: KeyboardEvent) {
		if (e.key === 'Escape' && openMenu) {
			openMenu = null;
			commitQuery = '';
		}
	}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKey} />

<div class="diff-shell">
	<!-- Clean unified top bar -->
	<header class="diff-topbar">
		<div class="tb-left">
			<span class="range-icon" aria-hidden="true">
				<GitDiff size={15} weight="duotone" />
			</span>

			{#if commits.length >= 2 && onCompareChange}
				<div class="commit-pickers">
					<!-- Base commit custom dropdown -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div class="cp-anchor" onclick={(e) => e.stopPropagation()}>
						<button
							type="button"
							class="cp-trigger"
							class:open={openMenu === 'base'}
							onclick={() => {
								openMenu = openMenu === 'base' ? null : 'base';
								commitQuery = '';
							}}
						>
							<GitCommit size={12} weight="bold" />
							<code class="cp-sha">{(baseCommit?.sha ?? fromSha ?? '').slice(0, 7) || 'base'}</code>
							<span class="cp-msg">{baseCommit?.message ?? 'Select base'}</span>
							<CaretDown size={11} weight="bold" />
						</button>
						{#if openMenu === 'base'}
							<div class="cp-menu" role="listbox" aria-label="Base commit">
								<div class="cp-search">
									<MagnifyingGlass size={12} weight="bold" />
									<input type="text" placeholder="Filter commits…" bind:value={commitQuery} />
								</div>
								<div class="cp-list" use:scrollSelectedIntoCenter>
									{#each groupedCommits as g, gi (g.key)}
										<div class="cp-group-head">
											<span class="cp-rail" aria-hidden="true">
												<span class="cp-line top" class:hidden={gi === 0}></span>
												<span class="cp-node"><GitCommit size={10} weight="bold" /></span>
												<span class="cp-line bot"></span>
											</span>
											<span class="cp-date-lbl">{g.label}</span>
										</div>
										{#each g.commits as c (c.sha)}
											<div class="cp-group-row">
												<span class="cp-rail" aria-hidden="true">
													<span class="cp-line fill"></span>
												</span>
												<button
													type="button"
													class="cp-opt"
													class:selected={c.sha === fromSha}
													onclick={() => selectCommit('base', c.sha)}
												>
													<span class="cp-opt-top">
														<code class="cp-opt-sha">{c.sha.slice(0, 7)}</code>
														{#if c.sha === fromSha}
															<Check size={12} weight="bold" class="cp-check" />
														{/if}
													</span>
													<span class="cp-opt-msg">{c.message}</span>
												</button>
											</div>
										{/each}
									{/each}
								</div>
							</div>
						{/if}
					</div>

					<ArrowRight size={12} weight="bold" />

					<!-- Head commit custom dropdown -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div class="cp-anchor" onclick={(e) => e.stopPropagation()}>
						<button
							type="button"
							class="cp-trigger"
							class:open={openMenu === 'head'}
							onclick={() => {
								openMenu = openMenu === 'head' ? null : 'head';
								commitQuery = '';
							}}
						>
							<GitCommit size={12} weight="bold" />
							<code class="cp-sha">{(headCommit?.sha ?? toSha ?? '').slice(0, 7) || 'HEAD'}</code>
							<span class="cp-msg">{headCommit?.message ?? 'Select head'}</span>
							<CaretDown size={11} weight="bold" />
						</button>
						{#if openMenu === 'head'}
							<div class="cp-menu" role="listbox" aria-label="Head commit">
								<div class="cp-search">
									<MagnifyingGlass size={12} weight="bold" />
									<input type="text" placeholder="Filter commits…" bind:value={commitQuery} />
								</div>
								<div class="cp-list" use:scrollSelectedIntoCenter>
									{#each groupedCommits as g, gi (g.key)}
										<div class="cp-group-head">
											<span class="cp-rail" aria-hidden="true">
												<span class="cp-line top" class:hidden={gi === 0}></span>
												<span class="cp-node"><GitCommit size={10} weight="bold" /></span>
												<span class="cp-line bot"></span>
											</span>
											<span class="cp-date-lbl">{g.label}</span>
										</div>
										{#each g.commits as c (c.sha)}
											<div class="cp-group-row">
												<span class="cp-rail" aria-hidden="true">
													<span class="cp-line fill"></span>
												</span>
												<button
													type="button"
													class="cp-opt"
													class:selected={c.sha === toSha}
													onclick={() => selectCommit('head', c.sha)}
												>
													<span class="cp-opt-top">
														<code class="cp-opt-sha">{c.sha.slice(0, 7)}</code>
														{#if c.sha === toSha}
															<Check size={12} weight="bold" class="cp-check" />
														{/if}
													</span>
													<span class="cp-opt-msg">{c.message}</span>
												</button>
											</div>
										{/each}
									{/each}
								</div>
							</div>
						{/if}
					</div>
				</div>
			{:else}
				<span class="mono-label">Compare</span>
				<code>{fromSha?.slice(0, 7) ?? 'initial'}</code>
				<ArrowRight size={12} weight="bold" />
				<code>{toSha?.slice(0, 7) ?? 'HEAD'}</code>
			{/if}
		</div>

		<div class="tb-right num">
			<span class="sum-chip">{files.length} file{files.length === 1 ? '' : 's'}</span>
			{#if totalIns > 0 || totalDel > 0}
				<span class="stat-ins">+{totalIns}</span>
				<span class="stat-del">-{totalDel}</span>
			{/if}
			{#if filteredFiles.length > 0}
				<button type="button" class="collapse-all-btn" onclick={toggleAll}>
					{allCollapsed ? 'Expand all' : 'Collapse all'}
				</button>
			{/if}
		</div>
	</header>

	<!-- Always-open left sidebar + rounded content well -->
	<div class="diff-body">
		<aside class="diff-side" aria-label="Changed files">
			<div class="side-inner">
				<div class="side-search">
					<MagnifyingGlass size={12} weight="bold" />
					<input type="text" placeholder="Search {files.length} files" bind:value={fileQuery} />
				</div>
				{#if files.length > 0}
					<div class="side-filters">
						<button type="button" class="sf-pill" class:active={statusFilter === 'all'} onclick={() => (statusFilter = 'all')}>
							All {counts.all}
						</button>
						{#if counts.added > 0}
							<button type="button" class="sf-pill" class:active={statusFilter === 'added'} onclick={() => (statusFilter = 'added')}>
								+{counts.added}
							</button>
						{/if}
						{#if counts.modified > 0}
							<button type="button" class="sf-pill" class:active={statusFilter === 'modified'} onclick={() => (statusFilter = 'modified')}>
								~{counts.modified}
							</button>
						{/if}
						{#if counts.deleted > 0}
							<button type="button" class="sf-pill" class:active={statusFilter === 'deleted'} onclick={() => (statusFilter = 'deleted')}>
								-{counts.deleted}
							</button>
						{/if}
					</div>
				{/if}
				<div class="side-list">
					{#if filteredFiles.length === 0}
						<div class="side-empty">No matching files</div>
					{:else}
						{#each treeEntries as entry (entry.key)}
							{#if entry.kind === 'folder'}
								{@const isClosed = Boolean(closedFolders[entry.key]) && !fileQuery.trim()}
								<button
									type="button"
									class="side-folder"
									style="padding-left: {8 + entry.depth * 14}px"
									onclick={() => toggleFolder(entry.key)}
									aria-expanded={!isClosed}
								>
									<svg class="tree-ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
										{#if isClosed}
											<path d="M2.25 12.75V12A2.25 2.25 0 0 1 4.5 9.75h15A2.25 2.25 0 0 1 21.75 12v.75m-8.69-6.44-2.12-2.12a1.5 1.5 0 0 0-1.061-.44H4.5A2.25 2.25 0 0 0 2.25 6v12a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9a2.25 2.25 0 0 0-2.25-2.25h-5.379a1.5 1.5 0 0 1-1.06-.44Z" />
										{:else}
											<path d="M3.75 9.776c.112-.017.227-.026.344-.026h15.812c.117 0 .232.009.344.026m-16.5 0a2.25 2.25 0 0 0-1.883 2.542l.857 6a2.25 2.25 0 0 0 2.227 1.932H19.05a2.25 2.25 0 0 0 2.227-1.932l.857-6a2.25 2.25 0 0 0-1.883-2.542m-16.5 0V6A2.25 2.25 0 0 1 6 3.75h3.879a1.5 1.5 0 0 1 1.06.44l2.122 2.12a1.5 1.5 0 0 0 1.06.44H18A2.25 2.25 0 0 1 20.25 9v.776" />
										{/if}
									</svg>
									<span class="folder-name">{entry.name}</span>
									<span class="folder-cnt num">{entry.count}</span>
								</button>
							{:else}
								{@const f = entry.file}
								{@const logo = vscodeLogoFor(f.path)}
								<button
									type="button"
									class="side-row"
									class:active={activePath === f.path}
									style="padding-left: {8 + entry.depth * 14}px"
									onclick={() => jumpToFile(f.path)}
									title={f.path}
								>
									<span class="file-ic" aria-hidden="true">
										{#if isImageFile(f.path)}
											<ImageSquare size={14} weight="regular" class="img-ic" />
										{:else if logo}
											<span class="vsc-ic">{@html logo}</span>
										{/if}
									</span>
									<span class="side-name">{entry.name}</span>
									{#if f.insertions > 0 || f.deletions > 0}
										<span class="side-stats num">
											{#if f.insertions > 0}<span class="ins">+{f.insertions}</span>{/if}
											{#if f.deletions > 0}<span class="del">-{f.deletions}</span>{/if}
										</span>
									{/if}
								</button>
							{/if}
						{/each}
					{/if}
				</div>
			</div>
		</aside>

		<main class="diff-main">
			{#if loading}
				<div class="empty">Loading live diff from GitHub…</div>
			{:else if error}
				<div class="empty is-error">{error}</div>
			{:else if files.length === 0}
				<div class="empty">No changes between the selected commits.</div>
			{:else if filteredFiles.length === 0}
				<div class="empty">No files match this filter.</div>
			{:else}
				<div class="diff-cards">
					{#each filteredFiles as file (file.path)}
						{@const isCollapsed = Boolean(collapsed[file.path])}
						{@const ghUrl = fileUrl(file.path)}
						<section class="tray" id={fileElementId(file.path)}>
							<header class="tray-head">
								<button
									type="button"
									class="head-toggle"
									onclick={() => {
										activePath = file.path;
										collapsed = { ...collapsed, [file.path]: !isCollapsed };
									}}
									aria-expanded={!isCollapsed}
								>
									{#if isCollapsed}
										<CaretRight size={13} weight="bold" />
									{:else}
										<CaretDown size={13} weight="bold" />
									{/if}
									<span class="file-ic {file.status}" aria-hidden="true">
										{#if file.status === 'added'}
											<FilePlus size={14} weight="regular" />
										{:else if file.status === 'deleted'}
											<FileMinus size={14} weight="regular" />
										{:else}
											<FileCode size={14} weight="regular" />
										{/if}
									</span>
									<code class="path">{file.path}</code>
								</button>

								<div class="head-right">
									<span class="badge {file.status}">{file.status}</span>
									{#if file.insertions > 0 || file.deletions > 0}
										<span class="stats num">
											<span class="ins">+{file.insertions}</span>
											<span class="del">-{file.deletions}</span>
										</span>
									{/if}
									{#if ghUrl}
										<a class="gh-link" href={ghUrl} target="_blank" rel="noreferrer noopener" title="View file on GitHub">
											<ArrowSquareOut size={13} weight="regular" />
										</a>
									{/if}
								</div>
							</header>

							{#if !isCollapsed}
								<div class="inner">
									{#if file.hunks.length === 0}
										<div class="binary-note">Binary or large file changed — open on GitHub to inspect.</div>
									{:else}
										<div class="hunks">
											<div class="hunks-inner">
												{#each file.hunks as line, idx (idx)}
													<div class="line {line.kind}">
														<span class="gutter num">{line.oldLine ?? ''}</span>
														<span class="gutter num">{line.newLine ?? ''}</span>
														<span class="sig">{line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}</span>
														<span class="text">{line.content}</span>
													</div>
												{/each}
											</div>
										</div>
									{/if}
								</div>
							{/if}
						</section>
					{/each}
				</div>
			{/if}
		</main>
	</div>
</div>

<style>
	.diff-shell {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		background: var(--color-surface);
		overflow: hidden;
		border-radius: 0 0 0 12px;
	}
	.diff-topbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 10px 44px 10px 14px;
		background: var(--color-surface);
		flex-shrink: 0;
	}
	.tb-left {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}
	.tb-right {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-left: auto;
		font-size: 11.5px;
	}
	.range-icon {
		display: grid;
		place-items: center;
		color: var(--color-fg-muted);
	}
	.commit-pickers {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.cp-anchor {
		position: relative;
	}
	.cp-trigger {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 9px;
		max-width: 280px;
		border-radius: 8px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-tray);
		color: var(--color-fg-2);
		font-size: 11.5px;
		cursor: pointer;
	}
	.cp-trigger:hover,
	.cp-trigger.open {
		border-color: var(--color-fg-muted);
		color: var(--color-fg);
	}
	.cp-sha {
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg);
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--color-surface);
		flex-shrink: 0;
	}
	.cp-msg {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--color-fg-muted);
	}
	.cp-menu {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		z-index: 60;
		width: 340px;
		max-width: calc(100vw - 32px);
		border-radius: 11px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		box-shadow: 0 18px 44px rgba(0, 0, 0, 0.28);
		overflow: hidden;
	}
	.cp-search,
	.side-search {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 8px 10px;
		border-bottom: 1px solid var(--color-border);
		color: var(--color-fg-muted);
	}
	.cp-search input,
	.side-search input {
		flex: 1;
		min-width: 0;
		border: none;
		background: transparent;
		color: var(--color-fg);
		font-size: 12px;
		outline: none;
	}
	.cp-list {
		position: relative;
		max-height: 300px;
		overflow-y: auto;
		padding: 4px 6px 8px;
		display: flex;
		flex-direction: column;
	}
	.cp-group-head {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr);
		gap: 6px;
		align-items: center;
	}
	.cp-group-row {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr);
		gap: 6px;
		align-items: stretch;
	}
	.cp-rail {
		display: flex;
		flex-direction: column;
		align-items: center;
		align-self: stretch;
	}
	.cp-line {
		width: 1.5px;
		background: var(--color-border-strong);
	}
	.cp-line.top {
		height: 10px;
	}
	.cp-line.top.hidden {
		visibility: hidden;
	}
	.cp-line.bot,
	.cp-line.fill {
		flex: 1;
		min-height: 4px;
	}
	.cp-node {
		width: 16px;
		height: 16px;
		border-radius: 50%;
		border: 1px solid var(--color-border-strong);
		background: var(--color-tray);
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.cp-date-lbl {
		font-size: 11px;
		font-weight: 700;
		color: var(--color-fg);
		padding: 8px 2px 4px;
	}
	.cp-opt {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 6px 8px;
		margin: 2px 0;
		border: none;
		border-radius: 7px;
		background: transparent;
		text-align: left;
		cursor: pointer;
	}
	.cp-opt:hover {
		background: var(--color-tray);
	}
	.cp-opt.selected {
		background: var(--color-surface-2);
	}
	.cp-opt-top {
		display: flex;
		align-items: center;
		gap: 7px;
		width: 100%;
	}
	.cp-opt-sha {
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 600;
		color: var(--color-fg);
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
	}
	.cp-opt-date {
		font-size: 11px;
		color: var(--color-fg-faint);
	}
	:global(.cp-check) {
		margin-left: auto;
		color: var(--color-ok);
	}
	.cp-opt-msg {
		font-size: 12px;
		color: var(--color-fg-2);
		line-height: 1.35;
	}
	.sum-chip {
		color: var(--color-fg-muted);
	}
	.stat-ins,
	.ins {
		color: var(--color-ok);
		font-family: var(--font-mono);
		font-weight: 600;
	}
	.stat-del,
	.del {
		color: var(--color-danger);
		font-family: var(--font-mono);
		font-weight: 600;
	}
	.collapse-all-btn {
		padding: 3px 9px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		color: var(--color-fg-muted);
		font-size: 11px;
		font-weight: 500;
		cursor: pointer;
	}
	.collapse-all-btn:hover {
		color: var(--color-fg);
		border-color: var(--color-border-strong);
	}
	.mono-label {
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.tb-left > code {
		padding: 2px 6px;
		border-radius: 5px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg);
		font-family: var(--font-mono);
		font-size: 11px;
	}

	/* Always-open clean sidebar + rounded diff well */
	.diff-body {
		flex: 1;
		min-height: 0;
		display: flex;
		position: relative;
		overflow: hidden;
		background: var(--color-surface);
	}
	.diff-side {
		width: 268px;
		min-width: 268px;
		overflow: hidden;
		background: var(--color-surface);
		flex-shrink: 0;
	}
	.side-inner {
		width: 268px;
		height: 100%;
		display: flex;
		flex-direction: column;
	}
	.side-filters {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		padding: 6px 8px;
		border-bottom: 1px solid var(--color-border);
	}
	.sf-pill {
		padding: 2px 7px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		color: var(--color-fg-muted);
		font-size: 10.5px;
		font-weight: 500;
		cursor: pointer;
	}
	.sf-pill.active {
		background: var(--color-fg);
		color: var(--color-bg);
		border-color: var(--color-fg);
	}
	.side-list {
		flex: 1;
		overflow-y: auto;
		padding: 6px 6px 5.25rem;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.side-empty {
		padding: 14px 10px;
		font-size: 11.5px;
		color: var(--color-fg-faint);
		text-align: center;
	}
	.vsc-ic {
		width: 15px;
		height: 15px;
		display: grid;
		place-items: center;
	}
	.vsc-ic :global(svg) {
		width: 15px;
		height: 15px;
		display: block;
	}
	:global(.img-ic) {
		color: #38bdf8;
	}
	.file-ic.added {
		color: var(--color-ok);
	}
	.file-ic.deleted {
		color: var(--color-danger);
	}
	.file-ic.modified {
		color: var(--color-warn-text);
	}
	.tree-ic {
		flex-shrink: 0;
		color: var(--color-fg-muted);
	}
	.side-folder {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 5px 8px;
		border: none;
		border-radius: 6px;
		background: transparent;
		color: var(--color-fg-muted);
		text-align: left;
		cursor: pointer;
		min-width: 0;
	}
	.side-folder:hover {
		background: var(--color-tray);
		color: var(--color-fg);
	}
	.folder-name {
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-fg-2);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		flex: 1;
	}
	.folder-cnt {
		font-size: 10px;
		color: var(--color-fg-faint);
		flex-shrink: 0;
	}
	.side-row {
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 5px 8px;
		border: none;
		border-radius: 6px;
		background: transparent;
		text-align: left;
		cursor: pointer;
		min-width: 0;
	}
	.side-row:hover {
		background: var(--color-tray);
	}
	.side-row.active {
		background: var(--color-surface-2);
	}
	.side-name {
		font-family: var(--font-sans);
		font-size: 12.5px;
		font-weight: 450;
		color: var(--color-fg);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		flex: 1;
	}
	.side-stats {
		display: flex;
		gap: 4px;
		font-size: 10px;
		flex-shrink: 0;
	}

	.diff-main {
		flex: 1;
		min-width: 0;
		overflow-y: auto;
		padding: 14px 48px 5.25rem 16px;
		background: var(--color-tray);
		border-top: 1px solid var(--color-border);
		border-left: 1px solid var(--color-border);
		border-bottom: 1px solid var(--color-border);
		border-radius: 12px 0 0 12px;
	}
	.diff-cards {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.tray {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-tray);
		padding: 6px;
		scroll-margin-top: 12px;
	}
	.tray-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 6px 10px;
		border-radius: 9px;
		transition: background 120ms ease;
	}
	.tray-head:hover {
		background: var(--color-tray);
	}
	.head-toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		flex: 1;
		padding: 4px 0;
		border: none;
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
		text-align: left;
	}
	.head-toggle:hover {
		color: var(--color-fg);
	}
	.file-ic {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		color: var(--color-fg-muted);
	}
	.path {
		font-family: var(--font-mono);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.head-right {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-shrink: 0;
	}
	.stats {
		display: flex;
		gap: 6px;
		font-family: var(--font-mono);
		font-size: 11px;
	}
	.gh-link {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 6px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		color: var(--color-fg-muted);
	}
	.gh-link:hover {
		color: var(--color-fg);
		border-color: var(--color-border-strong);
	}
	.badge {
		padding: 2px 7px;
		border-radius: var(--r-badge);
		font-size: 10.5px;
		font-weight: 500;
		text-transform: capitalize;
		background: var(--color-tray);
		color: var(--color-fg-muted);
	}
	.badge.added {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.badge.deleted {
		background: var(--color-danger-soft);
		color: var(--color-danger-text);
	}
	.badge.modified {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.inner {
		background: var(--color-code-bg);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		overflow: hidden;
	}
	.binary-note {
		padding: 14px 16px;
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.hunks {
		overflow-x: auto;
		font-family: var(--font-mono);
		font-size: 12px;
		line-height: 1.6;
	}
	.hunks-inner {
		width: max-content;
		min-width: 100%;
	}
	.line {
		display: grid;
		grid-template-columns: 40px 40px 20px 1fr;
		white-space: pre;
		padding-right: 18px;
		min-width: 100%;
		box-sizing: border-box;
	}
	.line.add {
		background: var(--color-ok-soft);
	}
	.line.del {
		background: var(--color-danger-soft);
	}
	.line.hunk {
		background: var(--color-surface-2);
		color: var(--color-fg-faint);
		font-size: 11px;
		padding-top: 2px;
		padding-bottom: 2px;
	}
	.gutter {
		padding: 0 7px;
		text-align: right;
		color: var(--color-fg-faint);
		user-select: none;
	}
	.sig {
		text-align: center;
		color: var(--color-fg-muted);
		user-select: none;
	}
	.text {
		color: var(--color-fg);
	}
	.empty {
		padding: 24px 20px;
		color: var(--color-fg-muted);
		font-size: 12.5px;
		border: 1px dashed var(--color-border-strong);
		border-radius: var(--r-card);
		text-align: center;
	}
	.empty.is-error {
		color: var(--color-danger);
		border-color: color-mix(in srgb, var(--color-danger) 40%, transparent);
	}
</style>
