import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MAX_FILE_BYTES = 512 * 1024; // 512 KB text read cap
const MAX_TREE_FILES = 5000;
const MAX_SEARCH_MATCHES = 120;
const CLONE_TIMEOUT_MS = 45_000;
const CMD_TIMEOUT_MS = 10_000;
const REFRESH_TTL_MS = 10 * 60 * 1000; // 10 min before re-fetching HEAD

const ALLOWED_GIT_HOSTS = new Set(['github.com', 'gitlab.com', 'codeberg.org']);
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;
const SAFE_SHA = /^[a-fA-F0-9]{7,40}$/;

const GIT_SAFE_ARGS = [
	'-c',
	'core.hooksPath=/dev/null',
	'-c',
	'core.fsmonitor=false',
	'-c',
	'core.autocrlf=false',
	'-c',
	'core.symlinks=false',
	'-c',
	'protocol.file.allow=never',
	'-c',
	'credential.helper='
];

const GIT_ENV: NodeJS.ProcessEnv = {
	PATH: process.env.PATH || '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin',
	HOME: process.env.HOME || tmpdir(),
	GIT_TERMINAL_PROMPT: '0',
	GIT_ASKPASS: 'echo',
	LC_ALL: 'C.UTF-8'
};

interface CacheEntry {
	dir: string;
	cloneUrl: string;
	label: string;
	lastAccess: number;
	lastFetch: number;
	headSha: string;
	branch: string;
}

export interface RepoTreeFile {
	path: string;
	size: number;
}

export interface RepoTreeResult {
	repoUrl: string;
	cloneUrl: string;
	label: string;
	headSha: string;
	branch: string;
	fileCount: number;
	truncated: boolean;
	files: RepoTreeFile[];
}

export interface RepoFileResult {
	path: string;
	size: number;
	lines: number;
	language: string;
	binary: boolean;
	truncated: boolean;
	content: string;
}

export interface RepoSearchMatch {
	path: string;
	line: number;
	text: string;
}

export interface RepoCommitSummary {
	sha: string;
	shortSha: string;
	author: string;
	date: string;
	message: string;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<CacheEntry>>();

function getCacheRoot(): string {
	const custom = (process.env.URTK_GIT_CACHE_DIR || '').trim();
	return custom ? resolve(custom) : join(tmpdir(), 'urtk-git-cache');
}

function getMaxCachedRepos(): number {
	const n = Number(process.env.URTK_GIT_CACHE_MAX_REPOS ?? 24);
	return Number.isInteger(n) && n >= 2 && n <= 200 ? n : 24;
}

export function normalizeGitRepoUrl(raw: string): {
	repoUrl: string;
	cloneUrl: string;
	label: string;
	host: string;
} | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return null;
	}
	if (parsed.protocol !== 'https:') return null;
	const host = parsed.hostname.toLowerCase();
	if (!ALLOWED_GIT_HOSTS.has(host)) return null;

	const rawParts = parsed.pathname
		.replace(/\/+$/, '')
		.replace(/\.git$/i, '')
		.split('/')
		.filter(Boolean);
	if (rawParts.length < 2) return null;
	// GitHub/Codeberg are owner/repo; GitLab can have nested groups.
	const parts = host === 'gitlab.com' ? rawParts : rawParts.slice(0, 2);
	for (const seg of parts) {
		if (!SAFE_SEGMENT.test(seg) || seg === '.' || seg === '..') return null;
	}

	const slug = parts.join('/');
	return {
		repoUrl: `https://${host}/${slug}`,
		cloneUrl: `https://${host}/${slug}.git`,
		label: slug,
		host
	};
}

export function validateRepoPath(raw: string): string | null {
	const p = raw.replace(/\\/g, '/').replace(/^\/+/, '');
	if (!p || p.length > 512) return null;
	if (p.includes('\0') || p.startsWith('-')) return null;
	const segs = p.split('/');
	for (const s of segs) {
		if (!s || s === '.' || s === '..') return null;
	}
	return segs.join('/');
}

function validateRef(raw?: string): string {
	const t = (raw || '').trim();
	if (!t || t.toUpperCase() === 'HEAD') return 'HEAD';
	if (SAFE_SHA.test(t)) return t.toLowerCase();
	return 'HEAD';
}

function guessLanguage(path: string): string {
	const lower = path.toLowerCase();
	const base = lower.split('/').pop() || lower;
	if (base === 'dockerfile') return 'dockerfile';
	if (base === 'makefile') return 'makefile';
	if (base.endsWith('.d.ts')) return 'typescript';
	const dot = base.lastIndexOf('.');
	const ext = dot >= 0 ? base.slice(dot + 1) : '';
	const map: Record<string, string> = {
		ts: 'typescript',
		mts: 'typescript',
		cts: 'typescript',
		tsx: 'tsx',
		js: 'javascript',
		mjs: 'javascript',
		cjs: 'javascript',
		jsx: 'jsx',
		svelte: 'svelte',
		vue: 'vue',
		html: 'html',
		htm: 'html',
		css: 'css',
		scss: 'scss',
		sass: 'sass',
		less: 'less',
		json: 'json',
		jsonc: 'jsonc',
		yaml: 'yaml',
		yml: 'yaml',
		toml: 'toml',
		ini: 'ini',
		cfg: 'ini',
		conf: 'ini',
		env: 'dotenv',
		md: 'markdown',
		mdx: 'markdown',
		markdown: 'markdown',
		py: 'python',
		pyi: 'python',
		rs: 'rust',
		go: 'go',
		c: 'c',
		h: 'c',
		cc: 'cpp',
		cpp: 'cpp',
		cxx: 'cpp',
		hpp: 'cpp',
		ino: 'cpp',
		cs: 'csharp',
		java: 'java',
		kt: 'kotlin',
		kts: 'kotlin',
		swift: 'swift',
		rb: 'ruby',
		php: 'php',
		sh: 'bash',
		bash: 'bash',
		zsh: 'bash',
		fish: 'bash',
		ps1: 'powershell',
		sql: 'sql',
		graphql: 'graphql',
		gql: 'graphql',
		xml: 'xml',
		svg: 'xml',
		diff: 'diff',
		patch: 'diff',
		proto: 'proto',
		nix: 'nix',
		lua: 'lua',
		zig: 'zig',
		ex: 'elixir',
		exs: 'elixir',
		hs: 'haskell',
		jl: 'julia',
		r: 'r',
		tf: 'terraform',
		kicad_sch: 'lisp',
		kicad_pcb: 'lisp',
		kicad_pro: 'json',
		kicad_mod: 'lisp',
		kicad_sym: 'lisp',
		csv: 'csv',
		txt: 'text'
	};
	return map[ext] || 'text';
}

async function runGit(
	args: string[],
	opts: { cwd?: string; timeout?: number; maxBuffer?: number } = {}
): Promise<{ stdout: Buffer; stderr: string }> {
	const result = await execFileAsync('git', [...GIT_SAFE_ARGS, ...args], {
		cwd: opts.cwd,
		env: GIT_ENV,
		timeout: opts.timeout ?? CMD_TIMEOUT_MS,
		maxBuffer: opts.maxBuffer ?? 16 * 1024 * 1024,
		encoding: 'buffer'
	});
	return {
		stdout: result.stdout as unknown as Buffer,
		stderr: (result.stderr as unknown as Buffer)?.toString('utf8') ?? ''
	};
}

function evictOldRepos() {
	const max = getMaxCachedRepos();
	if (cache.size <= max) return;
	const sorted = [...cache.entries()].sort((a, b) => a[1].lastAccess - b[1].lastAccess);
	while (cache.size > max && sorted.length > 0) {
		const [key, entry] = sorted.shift()!;
		cache.delete(key);
		try {
			rmSync(entry.dir, { recursive: true, force: true });
		} catch {
			// ignore cleanup failures
		}
	}
}

async function readHeadInfo(dir: string): Promise<{ headSha: string; branch: string }> {
	const [shaRes, branchRes] = await Promise.all([
		runGit(['rev-parse', 'HEAD'], { cwd: dir }),
		runGit(['symbolic-ref', '--short', 'HEAD'], { cwd: dir }).catch(() => ({
			stdout: Buffer.from('main'),
			stderr: ''
		}))
	]);
	return {
		headSha: shaRes.stdout.toString('utf8').trim(),
		branch: branchRes.stdout.toString('utf8').trim() || 'HEAD'
	};
}

async function ensureRepoCached(rawRepoUrl: string): Promise<CacheEntry> {
	const normalized = normalizeGitRepoUrl(rawRepoUrl);
	if (!normalized) {
		throw new Error('Only public HTTPS GitHub, GitLab, and Codeberg repository URLs are supported.');
	}

	const key = createHash('sha256').update(normalized.cloneUrl).digest('hex').slice(0, 24);
	const existing = cache.get(key);
	const now = Date.now();

	if (existing && existsSync(existing.dir)) {
		existing.lastAccess = now;
		if (now - existing.lastFetch < REFRESH_TTL_MS) {
			return existing;
		}
	}

	const running = inflight.get(key);
	if (running) return running;

	const job = (async (): Promise<CacheEntry> => {
		const root = getCacheRoot();
		mkdirSync(root, { recursive: true });
		const dir = join(root, `${key}.git`);

		try {
			if (existsSync(join(dir, 'HEAD'))) {
				// Refresh shallow bare HEAD safely (never touches a working tree).
				await runGit(['fetch', '--depth=1', '--no-tags', 'origin', 'HEAD'], {
					cwd: dir,
					timeout: CLONE_TIMEOUT_MS
				}).catch(() => null);
			} else {
				try {
					rmSync(dir, { recursive: true, force: true });
				} catch {
					// ignore
				}
				// Blobless bare shallow clone: instant tree listing (<1s even for huge CAD repos),
				// zero files checked out onto disk, zero hooks/scripts executed.
				await runGit(
					[
						'clone',
						'--bare',
						'--depth=1',
						'--single-branch',
						'--no-tags',
						'--filter=blob:none',
						normalized.cloneUrl,
						dir
					],
					{ timeout: CLONE_TIMEOUT_MS }
				).catch(async () => {
					try {
						rmSync(dir, { recursive: true, force: true });
					} catch {
						// ignore
					}
					await runGit(
						[
							'clone',
							'--bare',
							'--depth=1',
							'--single-branch',
							'--no-tags',
							normalized.cloneUrl,
							dir
						],
						{ timeout: CLONE_TIMEOUT_MS }
					);
				});
			}

			const { headSha, branch } = await readHeadInfo(dir);
			const entry: CacheEntry = {
				dir,
				cloneUrl: normalized.cloneUrl,
				label: normalized.label,
				lastAccess: Date.now(),
				lastFetch: Date.now(),
				headSha,
				branch
			};
			cache.set(key, entry);
			evictOldRepos();
			return entry;
		} catch (err) {
			try {
				if (!existsSync(join(dir, 'HEAD'))) {
					rmSync(dir, { recursive: true, force: true });
				}
			} catch {
				// ignore
			}
			const msg =
				err && typeof err === 'object' && 'stderr' in err
					? String((err as { stderr?: unknown }).stderr ?? '')
					: err instanceof Error
						? err.message
						: 'git clone failed';
			if (/Repository not found|Authentication failed|could not read Username/i.test(msg)) {
				throw new Error('Repository is private, missing, or unreachable.');
			}
			throw new Error('Could not clone repository for read-only browsing.');
		} finally {
			inflight.delete(key);
		}
	})();

	inflight.set(key, job);
	return job;
}

export async function getRepoTree(rawRepoUrl: string, rawRef?: string): Promise<RepoTreeResult> {
	const normalized = normalizeGitRepoUrl(rawRepoUrl);
	if (!normalized) {
		throw new Error('Only public HTTPS GitHub, GitLab, and Codeberg repository URLs are supported.');
	}
	const entry = await ensureRepoCached(rawRepoUrl);
	const ref = validateRef(rawRef);

	// Use HEAD if a pinned commit isn't present in the shallow clone.
	let activeRef = ref;
	if (ref !== 'HEAD') {
		const check = await runGit(['cat-file', '-e', `${ref}^{commit}`], { cwd: entry.dir }).catch(
			() => null
		);
		if (!check) activeRef = 'HEAD';
	}

	// Omit `-l` so blobless partial clones return the full file tree immediately
	// without eagerly downloading every large binary blob.
	const { stdout } = await runGit(['ls-tree', '-r', '-z', activeRef], {
		cwd: entry.dir,
		maxBuffer: 24 * 1024 * 1024
	});

	const records = stdout.toString('utf8').split('\0');
	const files: RepoTreeFile[] = [];
	let truncated = false;

	for (const rec of records) {
		if (!rec) continue;
		const tab = rec.indexOf('\t');
		if (tab < 0) continue;
		const meta = rec.slice(0, tab).trim().split(/\s+/);
		const type = meta[1];
		if (type !== 'blob') continue;
		const path = rec.slice(tab + 1);
		if (!path || path.includes('\0')) continue;
		files.push({ path, size: 0 });
		if (files.length >= MAX_TREE_FILES) {
			truncated = true;
			break;
		}
	}

	files.sort((a, b) => a.path.localeCompare(b.path));

	return {
		repoUrl: normalized.repoUrl,
		cloneUrl: entry.cloneUrl,
		label: entry.label,
		headSha: entry.headSha,
		branch: entry.branch,
		fileCount: files.length,
		truncated,
		files
	};
}

export async function getRepoFile(
	rawRepoUrl: string,
	rawPath: string,
	rawRef?: string
): Promise<RepoFileResult> {
	const cleanPath = validateRepoPath(rawPath);
	if (!cleanPath) {
		throw new Error('Invalid file path.');
	}
	const entry = await ensureRepoCached(rawRepoUrl);
	const ref = validateRef(rawRef);

	let activeRef = ref;
	if (ref !== 'HEAD') {
		const check = await runGit(['cat-file', '-e', `${ref}^{commit}`], { cwd: entry.dir }).catch(
			() => null
		);
		if (!check) activeRef = 'HEAD';
	}

	const sizeRes = await runGit(['cat-file', '-s', `${activeRef}:${cleanPath}`], {
		cwd: entry.dir
	});
	const size = Number(sizeRes.stdout.toString('utf8').trim());
	if (!Number.isFinite(size) || size < 0) {
		throw new Error('File not found.');
	}

	const language = guessLanguage(cleanPath);
	if (size === 0) {
		return {
			path: cleanPath,
			size: 0,
			lines: 1,
			language,
			binary: false,
			truncated: false,
			content: ''
		};
	}

	// Read up to MAX_FILE_BYTES + 1 to detect truncation cleanly without huge buffers.
	const { stdout } = await runGit(['show', `${activeRef}:${cleanPath}`], {
		cwd: entry.dir,
		maxBuffer: Math.min(Math.max(size + 1024, 64 * 1024), 4 * 1024 * 1024)
	}).catch(() => {
		throw new Error('File is too large to preview inline. Open in Spaces to inspect it.');
	});

	const sample = stdout.subarray(0, Math.min(stdout.length, 8192));
	const isBinary = sample.includes(0);
	if (isBinary) {
		return {
			path: cleanPath,
			size,
			lines: 0,
			language: 'binary',
			binary: true,
			truncated: false,
			content: ''
		};
	}

	const truncated = stdout.length > MAX_FILE_BYTES;
	const text = stdout.subarray(0, MAX_FILE_BYTES).toString('utf8');
	const lines = text.split('\n').length;

	return {
		path: cleanPath,
		size,
		lines,
		language,
		binary: false,
		truncated,
		content: text
	};
}

export async function searchRepoText(
	rawRepoUrl: string,
	rawQuery: string,
	rawRef?: string
): Promise<{ query: string; truncated: boolean; matches: RepoSearchMatch[] }> {
	const query = rawQuery.trim().slice(0, 120);
	if (!query) return { query: '', truncated: false, matches: [] };
	const entry = await ensureRepoCached(rawRepoUrl);
	const ref = validateRef(rawRef);

	let activeRef = ref;
	if (ref !== 'HEAD') {
		const check = await runGit(['cat-file', '-e', `${ref}^{commit}`], { cwd: entry.dir }).catch(
			() => null
		);
		if (!check) activeRef = 'HEAD';
	}

	const grepRes = await runGit(
		['grep', '-n', '-I', '-F', '-i', '--max-count=10', '-e', query, activeRef],
		{ cwd: entry.dir, timeout: 25_000, maxBuffer: 4 * 1024 * 1024 }
	).catch(() => ({ stdout: Buffer.alloc(0), stderr: '' }));

	const rawLines = grepRes.stdout.toString('utf8').split(/\r?\n/).filter(Boolean);
	const matches: RepoSearchMatch[] = [];
	const prefix = `${activeRef}:`;
	let truncated = false;

	for (const row of rawLines) {
		const stripped = row.startsWith(prefix) ? row.slice(prefix.length) : row;
		const first = stripped.indexOf(':');
		if (first < 0) continue;
		const second = stripped.indexOf(':', first + 1);
		if (second < 0) continue;
		const path = stripped.slice(0, first);
		const line = Number(stripped.slice(first + 1, second));
		const text = stripped.slice(second + 1).slice(0, 220);
		if (!path || !Number.isFinite(line)) continue;
		matches.push({ path, line, text });
		if (matches.length >= MAX_SEARCH_MATCHES) {
			truncated = true;
			break;
		}
	}

	return { query, truncated, matches };
}

export async function listRepoCommits(rawRepoUrl: string): Promise<{ commits: RepoCommitSummary[] }> {
	const entry = await ensureRepoCached(rawRepoUrl);
	const { stdout } = await runGit(
		['log', '-n', '30', '--pretty=format:%H%x1f%h%x1f%an%x1f%aI%x1f%s'],
		{ cwd: entry.dir }
	);
	const lines = stdout.toString('utf8').split(/\r?\n/).filter(Boolean);
	const commits: RepoCommitSummary[] = lines.map((line) => {
		const [sha = '', shortSha = '', author = '', date = '', message = ''] = line.split('\x1f');
		return { sha, shortSha, author, date, message };
	});
	return { commits };
}

function detectSafeImageMime(bytes: Uint8Array): string | null {
	if (bytes.byteLength < 12) return null;
	if (
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return 'image/png';
	}
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
	if (
		bytes[0] === 0x47 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x38 &&
		(bytes[4] === 0x37 || bytes[4] === 0x39) &&
		bytes[5] === 0x61
	) {
		return 'image/gif';
	}
	if (
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return 'image/webp';
	}
	return null;
}

export async function getRepoImageBlob(
	rawRepoUrl: string,
	rawPath: string,
	rawRef?: string
): Promise<{ bytes: Buffer; contentType: string }> {
	const cleanPath = validateRepoPath(rawPath);
	if (!cleanPath) {
		throw new Error('Invalid file path.');
	}
	const entry = await ensureRepoCached(rawRepoUrl);
	const ref = validateRef(rawRef);

	let activeRef = ref;
	if (ref !== 'HEAD') {
		const check = await runGit(['cat-file', '-e', `${ref}^{commit}`], { cwd: entry.dir }).catch(
			() => null
		);
		if (!check) activeRef = 'HEAD';
	}

	const sizeRes = await runGit(['cat-file', '-s', `${activeRef}:${cleanPath}`], {
		cwd: entry.dir
	});
	const size = Number(sizeRes.stdout.toString('utf8').trim());
	if (!Number.isFinite(size) || size <= 0 || size > 16 * 1024 * 1024) {
		throw new Error('Image missing or exceeds 16 MB.');
	}

	const { stdout } = await runGit(['show', `${activeRef}:${cleanPath}`], {
		cwd: entry.dir,
		maxBuffer: 20 * 1024 * 1024
	});
	const mime = detectSafeImageMime(stdout);
	if (!mime) {
		throw new Error('Unsupported image format.');
	}
	return { bytes: stdout, contentType: mime };
}

export function getGitCacheStats(): { repos: number; root: string } {
	const root = getCacheRoot();
	let repos = cache.size;
	try {
		if (existsSync(root)) statSync(root);
	} catch {
		repos = 0;
	}
	return { repos, root };
}
