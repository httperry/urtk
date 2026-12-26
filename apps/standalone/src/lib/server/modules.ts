import { pathToFileURL } from 'node:url';
import { isAbsolute, resolve } from 'node:path';
import type { PastProjectsProvider } from '@urtk/types';
import type { TimeTrackerAdapter } from '$lib/trackers/types';

export type ModuleEnvGroup =
	| 'Database'
	| 'Auth & roles'
	| 'Time trackers'
	| 'Services & engine'
	| 'Security & audit'
	| 'Runtime';

export interface ExternalModuleEnvVar {
	key: string;
	group: ModuleEnvGroup;
	label: string;
	description: string;
	placeholder: string;
	secret: boolean;
	defaultValue?: string;
}

export interface ExternalModuleMetadata {
	id: string;
	kind: 'tracker' | 'past_projects';
	name: string;
	category: string;
	description: string;
	requiredEnv: string[];
	trackerId?: string;
	color?: string;
	capabilities?: string[];
	source: string;
}

export interface LoadedExternalModule {
	meta: ExternalModuleMetadata;
	envVars: ExternalModuleEnvVar[];
	adapter?: TimeTrackerAdapter;
	provider?: PastProjectsProvider;
}

interface RawModuleExport {
	kind?: 'tracker' | 'past_projects';
	id?: string;
	name?: string;
	label?: string;
	category?: string;
	description?: string;
	requiredEnv?: string[];
	envVars?: ExternalModuleEnvVar[];
	adapter?: TimeTrackerAdapter;
	provider?: PastProjectsProvider;
	fetchReport?: TimeTrackerAdapter['fetchReport'];
	search?: PastProjectsProvider['search'];
}

const VALID_GROUPS = new Set<ModuleEnvGroup>([
	'Database',
	'Auth & roles',
	'Time trackers',
	'Services & engine',
	'Security & audit',
	'Runtime'
]);

const FORBIDDEN_ENV_KEYS = new Set([
	'PATH',
	'HOME',
	'SHELL',
	'USER',
	'LOGNAME',
	'PWD',
	'HOST',
	'PORT',
	'NODE_ENV',
	'NODE_OPTIONS',
	'NODE_PATH',
	'LD_PRELOAD',
	'LD_LIBRARY_PATH',
	'DYLD_INSERT_LIBRARIES',
	'DYLD_LIBRARY_PATH',
	'DATABASE_URL',
	'SESSION_SECRET',
	'URTK_CONNECTOR',
	'URTK_MODULES',
	'URTK_USE_MOCK',
	'URTK_REVIEWER_USER_ID',
	'URTK_REVIEWER_SLACK_ID'
]);

function isSafeModuleEnvKey(key: string): boolean {
	return /^[A-Z][A-Z0-9_]{2,63}$/.test(key) && !FORBIDDEN_ENV_KEYS.has(key);
}

function getModuleSpecs(): string[] {
	const raw = (process.env.URTK_MODULES || '').trim();
	if (!raw) return [];
	return raw
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
}

function resolveImportTarget(spec: string): string {
	if (spec.startsWith('file://') || (!spec.startsWith('.') && !isAbsolute(spec))) {
		return spec;
	}
	return pathToFileURL(resolve(process.cwd(), spec)).href;
}

function sanitizeEnvVars(raw?: ExternalModuleEnvVar[]): ExternalModuleEnvVar[] {
	if (!Array.isArray(raw)) return [];
	const out: ExternalModuleEnvVar[] = [];
	for (const item of raw) {
		if (!item || typeof item.key !== 'string' || !isSafeModuleEnvKey(item.key)) continue;
		out.push({
			key: item.key,
			group: VALID_GROUPS.has(item.group) ? item.group : 'Services & engine',
			label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : item.key,
			description: typeof item.description === 'string' ? item.description.trim() : '',
			placeholder: typeof item.placeholder === 'string' ? item.placeholder : '',
			secret: Boolean(item.secret),
			...(typeof item.defaultValue === 'string' ? { defaultValue: item.defaultValue } : {})
		});
	}
	return out;
}

function normalizeLoadedModule(raw: RawModuleExport, source: string): LoadedExternalModule | null {
	const envVars = sanitizeEnvVars(raw.envVars);
	const requiredEnv = Array.isArray(raw.requiredEnv)
		? raw.requiredEnv.filter((k): k is string => typeof k === 'string' && isSafeModuleEnvKey(k))
		: [];

	if (raw.kind === 'tracker' || raw.adapter || typeof raw.fetchReport === 'function') {
		const adapter = (raw.adapter ?? raw) as TimeTrackerAdapter;
		if (!adapter || typeof adapter.id !== 'string' || typeof adapter.fetchReport !== 'function') {
			return null;
		}
		const id = (raw.id || adapter.id).trim();
		const name = (raw.name || adapter.label || id).trim();
		return {
			meta: {
				id,
				kind: 'tracker',
				name,
				category: raw.category?.trim() || 'Time tracker',
				description: raw.description?.trim() || 'External time-tracker module loaded at startup',
				requiredEnv,
				trackerId: adapter.id,
				color: typeof adapter.color === 'string' ? adapter.color : '#3b82f6',
				capabilities: Array.isArray(adapter.capabilities) ? adapter.capabilities : [],
				source
			},
			envVars,
			adapter
		};
	}

	if (raw.kind === 'past_projects' || raw.provider || typeof raw.search === 'function') {
		const provider = (raw.provider ?? raw) as PastProjectsProvider;
		if (!provider || typeof provider.id !== 'string' || typeof provider.search !== 'function') {
			return null;
		}
		const id = (raw.id || provider.id).trim();
		const name = (raw.name || provider.label || id).trim();
		return {
			meta: {
				id,
				kind: 'past_projects',
				name,
				category: raw.category?.trim() || 'Past projects',
				description: raw.description?.trim() || 'External past-projects module loaded at startup',
				requiredEnv,
				source
			},
			envVars,
			provider
		};
	}

	return null;
}

async function importExternalModule(spec: string): Promise<LoadedExternalModule | null> {
	const target = resolveImportTarget(spec);
	const mod = (await import(/* @vite-ignore */ target)) as {
		default?: RawModuleExport | (() => RawModuleExport | Promise<RawModuleExport>);
		createModule?: () => RawModuleExport | Promise<RawModuleExport>;
	};
	const candidate =
		typeof mod.createModule === 'function'
			? await mod.createModule()
			: typeof mod.default === 'function'
				? await mod.default()
				: mod.default;
	if (!candidate || typeof candidate !== 'object') {
		throw new Error(`Invalid URTK_MODULES entry "${spec}": missing module export`);
	}
	return normalizeLoadedModule(candidate, spec);
}

let cachedSpecKey = '';
let cachedPromise: Promise<LoadedExternalModule[]> | null = null;
let cachedResolved: LoadedExternalModule[] = [];

export async function loadExternalModules(): Promise<LoadedExternalModule[]> {
	const specs = getModuleSpecs();
	const key = specs.join('|');
	if (!specs.length) {
		cachedSpecKey = '';
		cachedResolved = [];
		cachedPromise = Promise.resolve([]);
		return [];
	}
	if (cachedPromise && cachedSpecKey === key) {
		return cachedPromise;
	}
	cachedSpecKey = key;
	cachedPromise = (async () => {
		const loaded: LoadedExternalModule[] = [];
		for (const spec of specs) {
			try {
				const mod = await importExternalModule(spec);
				if (!mod) {
					console.error(`[modules] skipped invalid module "${spec}"`);
					continue;
				}
				loaded.push(mod);
			} catch (err) {
				console.error(`[modules] failed to load "${spec}":`, err);
			}
		}
		cachedResolved = loaded;
		if (loaded.length > 0) {
			console.info(
				`[modules] loaded ${loaded.length} external module(s): ${loaded.map((m) => `${m.meta.id} (${m.meta.kind})`).join(', ')}`
			);
		}
		return loaded;
	})();
	return cachedPromise;
}

export async function getExternalTrackerAdapters(): Promise<Record<string, TimeTrackerAdapter>> {
	const mods = await loadExternalModules();
	const out: Record<string, TimeTrackerAdapter> = {};
	for (const mod of mods) {
		if (mod.adapter) out[mod.adapter.id] = mod.adapter;
	}
	return out;
}

export async function getExternalPastProjectsProviders(): Promise<PastProjectsProvider[]> {
	const mods = await loadExternalModules();
	const out: PastProjectsProvider[] = [];
	for (const mod of mods) {
		if (mod.provider) out.push(mod.provider);
	}
	return out;
}

export async function getExternalModuleMetadata(): Promise<ExternalModuleMetadata[]> {
	const mods = await loadExternalModules();
	return mods.map((m) => m.meta);
}

/** Return env var definitions contributed by already-loaded external startup modules. */
export function getLoadedModuleEnvVars(): ExternalModuleEnvVar[] {
	const seen = new Set<string>();
	const out: ExternalModuleEnvVar[] = [];
	for (const mod of cachedResolved) {
		for (const def of mod.envVars) {
			if (seen.has(def.key)) continue;
			seen.add(def.key);
			out.push(def);
		}
	}
	return out;
}
