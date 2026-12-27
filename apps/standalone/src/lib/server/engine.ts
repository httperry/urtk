import { env } from '$env/dynamic/private';
import type { DiffFile, PreCheckResult, RepoNode } from './engine-types';

function getEngineUrl(): string {
	return (process.env.URTK_ENGINE_URL || env.URTK_ENGINE_URL || 'http://127.0.0.1:8787').replace(
		/\/+$/,
		''
	);
}

export interface EngineInspectResult {
	repoUrl: string;
	commitSha: string;
	treeHash: string;
	files: RepoNode[];
	commits: Array<{
		sha: string;
		shortSha: string;
		message: string;
		author: string;
		timestamp: string;
		filesChanged: number;
		insertions: number;
		deletions: number;
	}>;
	readmeMarkdown?: string;
	cadFiles: string[];
	pcbFiles: string[];
	bomFiles: string[];
}

async function postJson<T>(path: string, body: unknown, timeoutMs = 45_000): Promise<T> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const res = await fetch(`${getEngineUrl()}${path}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
			signal: controller.signal
		});
		const data = (await res.json()) as T & { error?: string };
		if (!res.ok) {
			throw new Error(data.error ?? `Engine error ${res.status}`);
		}
		return data;
	} finally {
		clearTimeout(timer);
	}
}

const ENGINE_HEALTH_TTL_MS = 20_000;
let cachedEngineHealth: { at: number; value: { ok: boolean; service?: string; version?: string } } | null = null;
let inflightEngineHealth: Promise<{ ok: boolean; service?: string; version?: string }> | null = null;

export async function engineHealth(): Promise<{ ok: boolean; service?: string; version?: string }> {
	const now = Date.now();
	if (cachedEngineHealth && now - cachedEngineHealth.at < ENGINE_HEALTH_TTL_MS) {
		return cachedEngineHealth.value;
	}
	if (inflightEngineHealth) return inflightEngineHealth;
	inflightEngineHealth = fetch(`${getEngineUrl()}/health`, { signal: AbortSignal.timeout(1_200) })
		.then(async (res) => {
			const value = res.ok
				? ((await res.json()) as { ok: boolean; service?: string; version?: string })
				: { ok: false };
			cachedEngineHealth = { at: Date.now(), value };
			inflightEngineHealth = null;
			return value;
		})
		.catch(() => {
			const value = { ok: false };
			cachedEngineHealth = { at: Date.now(), value };
			inflightEngineHealth = null;
			return value;
		});
	return inflightEngineHealth;
}

export function engineInspect(repoUrl: string, commitSha?: string): Promise<EngineInspectResult> {
	return postJson<EngineInspectResult>('/repos/inspect', { repoUrl, commitSha });
}

export function engineBlob(
	repoUrl: string,
	path: string,
	commitSha?: string
): Promise<{ path: string; commitSha: string; language?: string; size: number; content: string }> {
	return postJson('/repos/blob', { repoUrl, path, commitSha });
}

export function engineDiff(
	repoUrl: string,
	fromSha: string,
	toSha: string
): Promise<{ files: DiffFile[] }> {
	return postJson('/repos/diff', { repoUrl, fromSha, toSha });
}

export function enginePrechecks(input: {
	repoUrl: string;
	commitSha?: string;
	previousSha?: string;
	kind?: 'software' | 'hardware';
	bomTotalDeclared?: number;
}): Promise<{ commitSha: string; treeHash: string; checks: PreCheckResult[] }> {
	return postJson('/repos/prechecks', input);
}

export function engineProxy(path: string, body: unknown): Promise<Response> {
	return fetch(`${getEngineUrl()}/${path.replace(/^\/+/, '')}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(45_000)
	});
}
