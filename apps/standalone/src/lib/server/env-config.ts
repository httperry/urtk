import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { getLoadedModuleEnvVars } from '$lib/server/modules';

export interface EnvVarDefinition {
	key: string;
	group: 'Database' | 'Auth & roles' | 'Time trackers' | 'Services & engine' | 'Security & audit' | 'Runtime';
	label: string;
	description: string;
	placeholder: string;
	secret: boolean;
	defaultValue?: string;
}

export interface EnvVarStatus extends EnvVarDefinition {
	isSet: boolean;
	value: string; // Empty string for secret values so plaintext never leaves server
	masked: string | null;
	source: 'env_file' | 'process' | 'unset';
}

export const ALLOWED_ENV_VARS: EnvVarDefinition[] = [
	{
		key: 'PAST_PROJECTS_PROVIDER',
		group: 'Services & engine',
		label: 'Past Projects Provider',
		description: 'Optional comma-separated module IDs for maker history lookups',
		placeholder: 'provider-id',
		secret: false
	},
	{
		key: 'URTK_ENGINE_URL',
		group: 'Services & engine',
		label: 'Rust Engine URL',
		description: 'Target base URL proxied by /api/engine/[...path]',
		placeholder: 'http://127.0.0.1:8787',
		secret: false,
		defaultValue: 'http://127.0.0.1:8787'
	},
	{
		key: 'FART_URL',
		group: 'Services & engine',
		label: 'External FART URL',
		description: 'Optional remote FART server URL (skips auto-spawning a local sidecar)',
		placeholder: 'https://hw-viewer.example.org',
		secret: false
	},
	{
		key: 'FART_SIDECAR_PORT',
		group: 'Services & engine',
		label: 'FART Sidecar Loopback Port',
		description: 'Internal 127.0.0.1 port used by the managed FART sidecar (proxied over URTK)',
		placeholder: '3176',
		secret: false,
		defaultValue: '3176'
	},
	{
		key: 'CACA_URL',
		group: 'Services & engine',
		label: 'CAD Viewer (caca) URL',
		description:
			'Optional URL of a caca instance (e.g. http://127.0.0.1:8080 or https://caca.example.org). Proxied at /caca/ to add the CAD (caca) tab inside the Hardware viewer.',
		placeholder: 'http://127.0.0.1:8080',
		secret: false
	},
	{
		key: 'URTK_AUDIT_API_KEY',
		group: 'Security & audit',
		label: 'Audit Endpoint Bearer Key',
		description:
			'Optional. Lets external tools (e.g. fraud-check bots or second-pass audit scripts) read a ship’s project, maker, and time-tracker JSON via GET /api/audit/projects/:shipId using Authorization: Bearer <key>. Min 24 chars; leave blank to keep it disabled (503).',
		placeholder: 'long-random-secret',
		secret: true
	},
	{
		key: 'WORKER_TOKEN',
		group: 'Security & audit',
		label: 'EDA Worker Token',
		description: 'Bearer token shared with stateless KiCad / EasyEDA DRC workers',
		placeholder: 'worker-secret-token',
		secret: true
	},
	{
		key: 'URTK_UPLOAD_API_URL',
		group: 'Services & engine',
		label: 'Host Image Upload URL',
		description: 'Optional host endpoint receiving multipart uploads (file, prefix) and returning { url }',
		placeholder: 'https://host.example.org/api/uploads/image',
		secret: false
	},
	{
		key: 'URTK_UPLOAD_API_TOKEN',
		group: 'Services & engine',
		label: 'Host Image Upload Token',
		description: 'Optional Bearer token sent to URTK_UPLOAD_API_URL (server-side only)',
		placeholder: 'upload-bearer-token',
		secret: true
	},
	{
		key: 'URTK_EMOJIS_API_URL',
		group: 'Services & engine',
		label: 'Custom Emojis API URL',
		description: 'Optional JSON endpoint returning { shortcode: imageUrl } for custom emojis & : flyout',
		placeholder: 'https://example.org/api/emojis',
		secret: false
	},
	{
		key: 'GITHUB_APP_CLIENT_ID',
		group: 'Services & engine',
		label: 'GitHub App Client ID',
		description: 'Optional (recommended for Hardware Viewer). Read-only GitHub App Client ID for isolated 5,000 req/hr public repo reads.',
		placeholder: 'Iv23li…',
		secret: false
	},
	{
		key: 'GITHUB_APP_ID',
		group: 'Services & engine',
		label: 'GitHub App ID',
		description: 'Optional numeric GitHub App ID (fallback when Client ID is not set).',
		placeholder: '1234567',
		secret: false
	},
	{
		key: 'GITHUB_APP_INSTALLATION_ID',
		group: 'Services & engine',
		label: 'GitHub App Installation ID',
		description: 'Installation ID from github.com/settings/installations/<ID>.',
		placeholder: '987654321',
		secret: false
	},
	{
		key: 'GITHUB_APP_PRIVATE_KEY_PATH',
		group: 'Services & engine',
		label: 'GitHub App Private Key Path',
		description: 'Path on the server to your GitHub App .pem private key (outside the repo, chmod 600).',
		placeholder: '/path/to/app.private-key.pem',
		secret: false
	},
	{
		key: 'GITHUB_APP_PRIVATE_KEY',
		group: 'Services & engine',
		label: 'GitHub App Private Key (Inline / Base64)',
		description: 'Optional base64-encoded or single-line PEM alternative to GITHUB_APP_PRIVATE_KEY_PATH.',
		placeholder: 'base64-encoded PEM',
		secret: true
	},
	{
		key: 'GITHUB_TOKEN',
		group: 'Services & engine',
		label: 'GitHub Personal Access Token',
		description: 'Optional alternative to a GitHub App (used only when no GitHub App is configured). Leave blank for anonymous 60 req/hr.',
		placeholder: 'ghp_…',
		secret: true
	},
	{
		key: 'GITLAB_TOKEN',
		group: 'Services & engine',
		label: 'GitLab Access Token',
		description: 'Optional read_api token for higher GitLab.com API limits in the Hardware Viewer.',
		placeholder: 'glpat-…',
		secret: true
	},
	{
		key: 'CODEBERG_TOKEN',
		group: 'Services & engine',
		label: 'Codeberg Access Token',
		description: 'Optional read-only token for higher Codeberg API limits in the Hardware Viewer.',
		placeholder: 'token',
		secret: true
	}
];

function getEffectiveAllowedEnvVars(): EnvVarDefinition[] {
	const seen = new Set(ALLOWED_ENV_VARS.map((d) => d.key));
	const out: EnvVarDefinition[] = [...ALLOWED_ENV_VARS];
	for (const modVar of getLoadedModuleEnvVars()) {
		if (seen.has(modVar.key)) continue;
		seen.add(modVar.key);
		out.push(modVar);
	}
	return out;
}

export function getEnvFilePath(): string {
	return resolve(process.cwd(), '.env');
}

function parseEnvFile(content: string): Map<string, string> {
	const map = new Map<string, string>();
	for (const rawLine of content.split(/\r?\n/)) {
		const trimmed = rawLine.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const eq = trimmed.indexOf('=');
		if (eq <= 0) continue;
		const key = trimmed.slice(0, eq).trim();
		let val = trimmed.slice(eq + 1).trim();
		if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
			val = val.slice(1, -1).replace(/\\([\\"])/g, '$1');
		} else if (val.length >= 2 && val.startsWith("'") && val.endsWith("'")) {
			val = val.slice(1, -1);
		}
		map.set(key, val);
	}
	return map;
}

function readEnvFileMap(): Map<string, string> {
	const path = getEnvFilePath();
	if (!existsSync(path)) return new Map();
	try {
		return parseEnvFile(readFileSync(path, 'utf8'));
	} catch {
		return new Map();
	}
}

function maskSecret(val: string): string {
	if (!val) return '';
	return '••••••••';
}

function formatEnvValue(val: string): string {
	if (/[\s#"']/.test(val)) {
		return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
	}
	return val;
}

export function listEnvStatuses(): EnvVarStatus[] {
	const fileMap = readEnvFileMap();
	return getEffectiveAllowedEnvVars().map((def) => {
		const fromFile = fileMap.get(def.key);
		const fromProc = process.env[def.key];
		const effective =
			fromFile !== undefined && fromFile !== ''
				? fromFile
				: fromProc !== undefined && fromProc !== ''
					? fromProc
					: '';
		const source: EnvVarStatus['source'] =
			fromFile !== undefined && fromFile !== ''
				? 'env_file'
				: fromProc !== undefined && fromProc !== ''
					? 'process'
					: 'unset';
		return {
			...def,
			isSet: effective.length > 0,
			value: def.secret ? '' : effective,
			masked: def.secret && effective.length > 0 ? maskSecret(effective) : null,
			source
		};
	});
}

export function applyEnvUpdates(
	updates: Record<string, string | null>
): { updatedKeys: string[]; clearedKeys: string[]; path: string } {
	const allowedKeySet = new Set(getEffectiveAllowedEnvVars().map((d) => d.key));
	const envPath = getEnvFilePath();
	const existing = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
	const lines = existing ? existing.split(/\r?\n/) : [];
	const updatedKeys: string[] = [];
	const clearedKeys: string[] = [];

	const sanitized = new Map<string, string | null>();
	for (const [k, v] of Object.entries(updates)) {
		if (!allowedKeySet.has(k)) continue;
		if (v === null) {
			sanitized.set(k, null);
		} else {
			// Strip newlines to prevent env file injection
			const clean = String(v).replace(/[\r\n]/g, '').trim();
			sanitized.set(k, clean);
		}
	}

	const handled = new Set<string>();
	const nextLines: string[] = [];

	for (const line of lines) {
		const trimmed = line.trim();
		const eq = trimmed.indexOf('=');
		if (!trimmed.startsWith('#') && eq > 0) {
			const key = trimmed.slice(0, eq).trim();
			if (sanitized.has(key)) {
				const nextVal = sanitized.get(key);
				handled.add(key);
				if (nextVal === undefined || nextVal === null || nextVal === '') {
					clearedKeys.push(key);
					delete process.env[key];
					continue;
				}
				nextLines.push(`${key}=${formatEnvValue(nextVal)}`);
				process.env[key] = nextVal;
				updatedKeys.push(key);
				continue;
			}
		}
		nextLines.push(line);
	}

	for (const [key, nextVal] of sanitized.entries()) {
		if (handled.has(key)) continue;
		if (nextVal === null || nextVal === '') {
			delete process.env[key];
			clearedKeys.push(key);
			continue;
		}
		if (nextLines.length > 0 && nextLines[nextLines.length - 1] !== '') {
			nextLines.push('');
		}
		nextLines.push(`${key}=${formatEnvValue(nextVal)}`);
		process.env[key] = nextVal;
		updatedKeys.push(key);
	}

	mkdirSync(dirname(envPath), { recursive: true });
	const tmpPath = `${envPath}.tmp-${process.pid}-${randomUUID()}`;
	const content = nextLines.join('\n').replace(/\n+$/, '\n');
	try {
		writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
		renameSync(tmpPath, envPath);
	} catch (err) {
		try {
			if (existsSync(tmpPath)) unlinkSync(tmpPath);
		} catch {
			// ignore cleanup errors
		}
		throw err;
	}

	return { updatedKeys, clearedKeys, path: envPath };
}
