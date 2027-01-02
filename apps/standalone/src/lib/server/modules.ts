import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PastProjectsProvider } from '@urtk/types';
import type { TimeTrackerAdapter } from '$lib/trackers/types';

export type ModuleEnvGroup =
	| 'Database'
	| 'Auth & roles'
	| 'Time trackers'
	| 'Services & engine'
	| 'Security & audit'
	| 'Runtime';

export type ExternalModuleKind =
	| 'tracker'
	| 'past_projects'
	| 'connector'
	| 'upload'
	| 'sidecar';

export type ModuleSetupFieldType =
	| 'text'
	| 'url'
	| 'secret'
	| 'toggle'
	| 'segment'
	| 'file';

export interface ModuleSetupSegmentOption {
	id: string;
	label: string;
	clears?: string[];
}

export interface ModuleSetupFieldWhen {
	field: string;
	equals: string;
}

export interface ModuleSetupField {
	key: string;
	type: ModuleSetupFieldType;
	label: string;
	description?: string;
	placeholder?: string;
	required?: boolean;
	defaultValue?: string;
	secret?: boolean;
	options?: ModuleSetupSegmentOption[];
	when?: ModuleSetupFieldWhen;
	accept?: string;
	maxBytes?: number;
	storageName?: string;
}

export interface ModuleSetupSchema {
	title: string;
	description?: string;
	fields: ModuleSetupField[];
}

export interface ModuleSidecarSpec {
	proxyPrefix?: string;
	healthPath?: string;
	defaultPort?: number;
	image?: string;
}

export interface ModuleTestResult {
	ok: boolean;
	message?: string;
}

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
	kind: ExternalModuleKind;
	name: string;
	category: string;
	description: string;
	requiredEnv: string[];
	trackerId?: string;
	color?: string;
	capabilities?: string[];
	sidecar?: ModuleSidecarSpec;
	hasSetup: boolean;
	hasTest: boolean;
	source: string;
}

export interface ModuleFieldStatus {
	key: string;
	type: ModuleSetupFieldType;
	isSet: boolean;
	value: string; // Empty string for secret/file fields so plaintext & raw paths never leave the server
	masked: string | null;
	source: 'env_file' | 'process' | 'unset';
}

export interface ExternalModuleSummary {
	id: string;
	kind: ExternalModuleKind;
	name: string;
	category: string;
	description: string;
	requiredEnv: string[];
	missingEnv: string[];
	configured: boolean;
	trackerId?: string;
	color?: string;
	capabilities?: string[];
	sidecar?: ModuleSidecarSpec;
	hasSetup: boolean;
	hasTest: boolean;
	setup?: ModuleSetupSchema;
	fieldStatuses: Record<string, ModuleFieldStatus>;
}

export interface ModuleSetupSchemaEntry {
	moduleId: string;
	moduleName: string;
	kind: ExternalModuleKind;
	category: string;
	hasTest: boolean;
	setup: ModuleSetupSchema;
	fieldStatuses: Record<string, ModuleFieldStatus>;
}

export interface LoadedExternalModule {
	meta: ExternalModuleMetadata;
	envVars: ExternalModuleEnvVar[];
	setup?: ModuleSetupSchema;
	sidecar?: ModuleSidecarSpec;
	test?: () => Promise<ModuleTestResult>;
	adapter?: TimeTrackerAdapter;
	provider?: PastProjectsProvider;
}

export interface RawModuleExport {
	kind?: ExternalModuleKind;
	id?: string;
	name?: string;
	label?: string;
	category?: string;
	description?: string;
	requiredEnv?: string[];
	envVars?: ExternalModuleEnvVar[];
	setup?: ModuleSetupSchema;
	sidecar?: ModuleSidecarSpec;
	test?: () => Promise<ModuleTestResult>;
	adapter?: TimeTrackerAdapter;
	provider?: PastProjectsProvider;
	fetchReport?: TimeTrackerAdapter['fetchReport'];
	search?: PastProjectsProvider['search'];
}

export type EnvStatusLookup = Map<
	string,
	{ isSet: boolean; value: string; masked: string | null; source: 'env_file' | 'process' | 'unset' }
>;

const VALID_GROUPS = new Set<ModuleEnvGroup>([
	'Database',
	'Auth & roles',
	'Time trackers',
	'Services & engine',
	'Security & audit',
	'Runtime'
]);

const VALID_FIELD_TYPES = new Set<ModuleSetupFieldType>([
	'text',
	'url',
	'secret',
	'toggle',
	'segment',
	'file'
]);

const DEFAULT_MAX_FILE_BYTES = 64 * 1024;
const HARD_MAX_FILE_BYTES = 64 * 1024;
const TEST_TIMEOUT_MS = 10_000;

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
	'URTK_SECRETS_DIR',
	'URTK_REVIEWER_USER_ID',
	'URTK_REVIEWER_SLACK_ID'
]);

const DEFAULT_CATEGORY_BY_KIND: Record<ExternalModuleKind, string> = {
	tracker: 'Time tracker',
	past_projects: 'Past projects',
	connector: 'Connector',
	upload: 'Uploads',
	sidecar: 'Sidecar'
};

function isSafeModuleEnvKey(key: string): boolean {
	return /^[A-Z][A-Z0-9_]{2,63}$/.test(key) && !FORBIDDEN_ENV_KEYS.has(key);
}

function isSafeModuleId(id: string): boolean {
	return /^[a-z0-9][a-z0-9_-]{1,63}$/i.test(id);
}

function isSafeStorageName(name: string): boolean {
	return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name) && !name.includes('..');
}

function sanitizeDisplayFilename(raw?: string): string {
	const base = basename(String(raw || 'secret.bin')).replace(/[^A-Za-z0-9._-]/g, '_');
	return base.slice(0, 64) || 'secret.bin';
}

function getSecretsDir(): string {
	return resolve(process.env.URTK_SECRETS_DIR || join(homedir(), '.config', 'urtk', 'secrets'));
}

function getManagedSecretPath(moduleId: string, field: ModuleSetupField): string {
	const secretsDir = getSecretsDir();
	const rawName =
		field.storageName && isSafeStorageName(field.storageName)
			? field.storageName
			: `${field.key.toLowerCase()}.secret`;
	const safeModule = moduleId.replace(/[^a-z0-9_-]/gi, '_');
	const fileName = `${safeModule}-${rawName}`;
	const dest = resolve(secretsDir, fileName);
	if (!dest.startsWith(secretsDir + sep)) {
		throw new Error('Invalid module secret file path');
	}
	return dest;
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

function defaultGroupForKind(kind: ExternalModuleKind): ModuleEnvGroup {
	if (kind === 'tracker') return 'Time trackers';
	if (kind === 'connector') return 'Database';
	return 'Services & engine';
}

function sanitizeSidecar(raw?: ModuleSidecarSpec): ModuleSidecarSpec | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const out: ModuleSidecarSpec = {};
	if (typeof raw.proxyPrefix === 'string') {
		const p = raw.proxyPrefix.trim();
		if (p.startsWith('/') && !p.includes('..') && !p.includes('://')) {
			out.proxyPrefix = p;
		}
	}
	if (typeof raw.healthPath === 'string') {
		const h = raw.healthPath.trim();
		if (h.startsWith('/') && !h.includes('..') && !h.includes('://')) {
			out.healthPath = h;
		}
	}
	if (typeof raw.defaultPort === 'number' && Number.isInteger(raw.defaultPort)) {
		if (raw.defaultPort >= 1 && raw.defaultPort <= 65535) {
			out.defaultPort = raw.defaultPort;
		}
	}
	if (typeof raw.image === 'string' && raw.image.trim()) {
		out.image = raw.image.trim().slice(0, 180);
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeSetupSchema(raw?: ModuleSetupSchema): ModuleSetupSchema | undefined {
	if (!raw || typeof raw !== 'object' || !Array.isArray(raw.fields)) return undefined;
	const fields: ModuleSetupField[] = [];
	const seenKeys = new Set<string>();

	for (const item of raw.fields) {
		if (!item || typeof item !== 'object') continue;
		if (typeof item.key !== 'string' || !isSafeModuleEnvKey(item.key)) continue;
		if (seenKeys.has(item.key)) continue;
		if (typeof item.type !== 'string' || !VALID_FIELD_TYPES.has(item.type as ModuleSetupFieldType)) {
			continue;
		}
		const type = item.type as ModuleSetupFieldType;
		const field: ModuleSetupField = {
			key: item.key,
			type,
			label:
				typeof item.label === 'string' && item.label.trim()
					? item.label.trim().slice(0, 120)
					: item.key,
			...(typeof item.description === 'string' && item.description.trim()
				? { description: item.description.trim().slice(0, 500) }
				: {}),
			...(typeof item.placeholder === 'string'
				? { placeholder: item.placeholder.slice(0, 200) }
				: {}),
			...(item.required ? { required: true } : {}),
			...(typeof item.defaultValue === 'string' && type !== 'secret' && type !== 'file'
				? { defaultValue: item.defaultValue.slice(0, 200) }
				: {}),
			...(type === 'secret' || type === 'file' || item.secret ? { secret: true } : {})
		};

		if (item.when && typeof item.when === 'object') {
			if (
				typeof item.when.field === 'string' &&
				isSafeModuleEnvKey(item.when.field) &&
				typeof item.when.equals === 'string'
			) {
				field.when = {
					field: item.when.field,
					equals: item.when.equals.slice(0, 80)
				};
			}
		}

		if (type === 'segment') {
			if (!Array.isArray(item.options) || item.options.length === 0) continue;
			const options: ModuleSetupSegmentOption[] = [];
			for (const opt of item.options) {
				if (!opt || typeof opt !== 'object') continue;
				if (typeof opt.id !== 'string' || !opt.id.trim()) continue;
				const label =
					typeof opt.label === 'string' && opt.label.trim()
						? opt.label.trim().slice(0, 60)
						: opt.id.trim().slice(0, 60);
				const clears = Array.isArray(opt.clears)
					? opt.clears.filter((k): k is string => typeof k === 'string' && isSafeModuleEnvKey(k))
					: undefined;
				options.push({
					id: opt.id.trim().slice(0, 60),
					label,
					...(clears && clears.length > 0 ? { clears } : {})
				});
			}
			if (options.length === 0) continue;
			field.options = options;
		}

		if (type === 'file') {
			if (typeof item.accept === 'string' && item.accept.trim()) {
				field.accept = item.accept.trim().slice(0, 120);
			}
			const requestedMax =
				typeof item.maxBytes === 'number' && Number.isFinite(item.maxBytes)
					? Math.floor(item.maxBytes)
					: DEFAULT_MAX_FILE_BYTES;
			field.maxBytes = Math.max(1, Math.min(HARD_MAX_FILE_BYTES, requestedMax));
			if (typeof item.storageName === 'string' && isSafeStorageName(item.storageName.trim())) {
				field.storageName = item.storageName.trim();
			}
		}

		seenKeys.add(field.key);
		fields.push(field);
	}

	if (fields.length === 0) return undefined;
	return {
		title:
			typeof raw.title === 'string' && raw.title.trim()
				? raw.title.trim().slice(0, 120)
				: 'Module setup',
		...(typeof raw.description === 'string' && raw.description.trim()
			? { description: raw.description.trim().slice(0, 500) }
			: {}),
		fields
	};
}

function sanitizeEnvVars(
	raw: ExternalModuleEnvVar[] | undefined,
	setup: ModuleSetupSchema | undefined,
	kind: ExternalModuleKind
): ExternalModuleEnvVar[] {
	const forcedSecretKeys = new Set<string>();
	if (setup) {
		for (const f of setup.fields) {
			if (f.type === 'secret' || f.type === 'file' || f.secret) {
				forcedSecretKeys.add(f.key);
			}
		}
	}

	const out: ExternalModuleEnvVar[] = [];
	const seen = new Set<string>();

	if (Array.isArray(raw)) {
		for (const item of raw) {
			if (!item || typeof item.key !== 'string' || !isSafeModuleEnvKey(item.key)) continue;
			if (seen.has(item.key)) continue;
			seen.add(item.key);
			const isSecret = Boolean(item.secret) || forcedSecretKeys.has(item.key);
			out.push({
				key: item.key,
				group: VALID_GROUPS.has(item.group) ? item.group : defaultGroupForKind(kind),
				label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : item.key,
				description: typeof item.description === 'string' ? item.description.trim() : '',
				placeholder: typeof item.placeholder === 'string' ? item.placeholder : '',
				secret: isSecret,
				...(!isSecret && typeof item.defaultValue === 'string'
					? { defaultValue: item.defaultValue }
					: {})
			});
		}
	}

	// Ensure every declarative setup field key is registered for safe /api/config/env writes.
	if (setup) {
		for (const f of setup.fields) {
			if (seen.has(f.key)) continue;
			seen.add(f.key);
			const isSecret = f.type === 'secret' || f.type === 'file' || Boolean(f.secret);
			out.push({
				key: f.key,
				group: defaultGroupForKind(kind),
				label: f.label,
				description: f.description ?? '',
				placeholder: f.placeholder ?? '',
				secret: isSecret,
				...(!isSecret && typeof f.defaultValue === 'string'
					? { defaultValue: f.defaultValue }
					: {})
			});
		}
	}

	return out;
}

function normalizeLoadedModule(raw: RawModuleExport, source: string): LoadedExternalModule | null {
	const setup = sanitizeSetupSchema(raw.setup);
	const sidecar = sanitizeSidecar(raw.sidecar);
	const testFn = typeof raw.test === 'function' ? raw.test : undefined;
	const requiredEnv = Array.isArray(raw.requiredEnv)
		? raw.requiredEnv.filter((k): k is string => typeof k === 'string' && isSafeModuleEnvKey(k))
		: [];

	if (raw.kind === 'tracker' || raw.adapter || typeof raw.fetchReport === 'function') {
		const adapter = (raw.adapter ?? raw) as TimeTrackerAdapter;
		if (!adapter || typeof adapter.id !== 'string' || typeof adapter.fetchReport !== 'function') {
			return null;
		}
		const id = (raw.id || adapter.id).trim();
		if (!isSafeModuleId(id)) return null;
		const name = (raw.name || adapter.label || id).trim();
		const envVars = sanitizeEnvVars(raw.envVars, setup, 'tracker');
		return {
			meta: {
				id,
				kind: 'tracker',
				name,
				category: raw.category?.trim() || DEFAULT_CATEGORY_BY_KIND.tracker,
				description: raw.description?.trim() || 'External time-tracker module loaded at startup',
				requiredEnv,
				trackerId: adapter.id,
				color: typeof adapter.color === 'string' ? adapter.color : '#3b82f6',
				capabilities: Array.isArray(adapter.capabilities) ? adapter.capabilities : [],
				...(sidecar ? { sidecar } : {}),
				hasSetup: Boolean(setup),
				hasTest: Boolean(testFn),
				source
			},
			envVars,
			setup,
			sidecar,
			test: testFn,
			adapter
		};
	}

	if (raw.kind === 'past_projects' || raw.provider || typeof raw.search === 'function') {
		const provider = (raw.provider ?? raw) as PastProjectsProvider;
		if (!provider || typeof provider.id !== 'string' || typeof provider.search !== 'function') {
			return null;
		}
		const id = (raw.id || provider.id).trim();
		if (!isSafeModuleId(id)) return null;
		const name = (raw.name || provider.label || id).trim();
		const envVars = sanitizeEnvVars(raw.envVars, setup, 'past_projects');
		return {
			meta: {
				id,
				kind: 'past_projects',
				name,
				category: raw.category?.trim() || DEFAULT_CATEGORY_BY_KIND.past_projects,
				description: raw.description?.trim() || 'External past-projects module loaded at startup',
				requiredEnv,
				...(sidecar ? { sidecar } : {}),
				hasSetup: Boolean(setup),
				hasTest: Boolean(testFn),
				source
			},
			envVars,
			setup,
			sidecar,
			test: testFn,
			provider
		};
	}

	if (raw.kind === 'connector' || raw.kind === 'upload' || raw.kind === 'sidecar') {
		const id = typeof raw.id === 'string' ? raw.id.trim() : '';
		if (!isSafeModuleId(id)) return null;
		const kind = raw.kind;
		const name = (raw.name || raw.label || id).trim();
		const envVars = sanitizeEnvVars(raw.envVars, setup, kind);
		return {
			meta: {
				id,
				kind,
				name,
				category: raw.category?.trim() || DEFAULT_CATEGORY_BY_KIND[kind],
				description:
					raw.description?.trim() || `External ${kind} module loaded at startup`,
				requiredEnv,
				...(sidecar ? { sidecar } : {}),
				hasSetup: Boolean(setup),
				hasTest: Boolean(testFn),
				source
			},
			envVars,
			setup,
			sidecar,
			test: testFn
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

function buildFieldStatuses(
	mod: LoadedExternalModule,
	envLookup?: EnvStatusLookup
): Record<string, ModuleFieldStatus> {
	const out: Record<string, ModuleFieldStatus> = {};
	const fields = mod.setup?.fields ?? [];
	for (const f of fields) {
		const isRedacted = f.type === 'secret' || f.type === 'file' || Boolean(f.secret);
		const looked = envLookup?.get(f.key);
		if (looked) {
			out[f.key] = {
				key: f.key,
				type: f.type,
				isSet: looked.isSet,
				value: isRedacted ? '' : looked.value,
				masked: isRedacted && looked.isSet ? looked.masked || '••••••••' : null,
				source: looked.source
			};
		} else {
			const raw = (process.env[f.key] || '').trim();
			const isSet = raw.length > 0;
			out[f.key] = {
				key: f.key,
				type: f.type,
				isSet,
				value: isRedacted ? '' : raw,
				masked: isRedacted && isSet ? '••••••••' : null,
				source: isSet ? 'process' : 'unset'
			};
		}
	}
	return out;
}

export async function listModuleSummaries(
	envLookup?: EnvStatusLookup
): Promise<ExternalModuleSummary[]> {
	const mods = await loadExternalModules();
	return mods.map((mod) => {
		const missingEnv = mod.meta.requiredEnv.filter((key) => {
			if (envLookup) return !envLookup.get(key)?.isSet;
			return !(process.env[key] || '').trim();
		});
		const fieldStatuses = buildFieldStatuses(mod, envLookup);
		return {
			id: mod.meta.id,
			kind: mod.meta.kind,
			name: mod.meta.name,
			category: mod.meta.category,
			description: mod.meta.description,
			requiredEnv: mod.meta.requiredEnv,
			missingEnv,
			configured: missingEnv.length === 0,
			...(mod.meta.trackerId ? { trackerId: mod.meta.trackerId } : {}),
			...(mod.meta.color ? { color: mod.meta.color } : {}),
			...(mod.meta.capabilities ? { capabilities: mod.meta.capabilities } : {}),
			...(mod.sidecar ? { sidecar: mod.sidecar } : {}),
			hasSetup: Boolean(mod.setup),
			hasTest: Boolean(mod.test),
			...(mod.setup ? { setup: mod.setup } : {}),
			fieldStatuses
		};
	});
}

export async function getModuleSetupSchemas(
	envLookup?: EnvStatusLookup
): Promise<ModuleSetupSchemaEntry[]> {
	const mods = await loadExternalModules();
	const out: ModuleSetupSchemaEntry[] = [];
	for (const mod of mods) {
		if (!mod.setup) continue;
		out.push({
			moduleId: mod.meta.id,
			moduleName: mod.meta.name,
			kind: mod.meta.kind,
			category: mod.meta.category,
			hasTest: Boolean(mod.test),
			setup: mod.setup,
			fieldStatuses: buildFieldStatuses(mod, envLookup)
		});
	}
	return out;
}

function findModuleFileField(
	mods: LoadedExternalModule[],
	moduleId: string,
	fieldKey: string
): { mod: LoadedExternalModule; field: ModuleSetupField } | null {
	const mod = mods.find((m) => m.meta.id === moduleId);
	if (!mod?.setup) return null;
	const field = mod.setup.fields.find((f) => f.key === fieldKey && f.type === 'file');
	if (!field) return null;
	return { mod, field };
}

export async function saveModuleFileSecret(
	moduleId: string,
	fieldKey: string,
	data: Buffer | Uint8Array | string,
	originalFilename?: string
): Promise<
	| { ok: true; key: string; path: string; size: number; displayName: string }
	| { ok: false; status: number; error: string }
> {
	if (!isSafeModuleId(moduleId) || !isSafeModuleEnvKey(fieldKey)) {
		return { ok: false, status: 400, error: 'Invalid module or field identifier' };
	}
	const mods = await loadExternalModules();
	const found = findModuleFileField(mods, moduleId, fieldKey);
	if (!found) {
		return { ok: false, status: 404, error: 'Module file field not found' };
	}

	const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
	const maxBytes = Math.min(
		HARD_MAX_FILE_BYTES,
		found.field.maxBytes ?? DEFAULT_MAX_FILE_BYTES
	);
	if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
		return {
			ok: false,
			status: 400,
			error: `File must be between 1 byte and ${Math.round(maxBytes / 1024)} KB`
		};
	}

	const secretsDir = getSecretsDir();
	mkdirSync(secretsDir, { recursive: true, mode: 0o700 });
	try {
		chmodSync(secretsDir, 0o700);
	} catch {
		// ignore on filesystems without POSIX chmod
	}

	const dest = getManagedSecretPath(found.mod.meta.id, found.field);
	const tmp = join(secretsDir, `.${basename(dest)}.${randomUUID()}.tmp`);
	try {
		writeFileSync(tmp, buf, { mode: 0o600 });
		renameSync(tmp, dest);
		try {
			chmodSync(dest, 0o600);
		} catch {
			// ignore
		}
	} catch (err) {
		try {
			if (existsSync(tmp)) unlinkSync(tmp);
		} catch {
			// ignore
		}
		throw err;
	}

	return {
		ok: true,
		key: found.field.key,
		path: dest,
		size: buf.byteLength,
		displayName: sanitizeDisplayFilename(originalFilename || found.field.storageName)
	};
}

export async function deleteModuleFileSecret(
	moduleId: string,
	fieldKey: string
): Promise<
	| { ok: true; key: string; removed: boolean }
	| { ok: false; status: number; error: string }
> {
	if (!isSafeModuleId(moduleId) || !isSafeModuleEnvKey(fieldKey)) {
		return { ok: false, status: 400, error: 'Invalid module or field identifier' };
	}
	const mods = await loadExternalModules();
	const found = findModuleFileField(mods, moduleId, fieldKey);
	if (!found) {
		return { ok: false, status: 404, error: 'Module file field not found' };
	}

	const dest = getManagedSecretPath(found.mod.meta.id, found.field);
	let removed = false;
	if (existsSync(dest)) {
		try {
			unlinkSync(dest);
			removed = true;
		} catch {
			// ignore
		}
	}
	return { ok: true, key: found.field.key, removed };
}

export async function testLoadedModule(
	id: string
): Promise<{ found: boolean; hasTest: boolean; ok: boolean; message?: string }> {
	if (!isSafeModuleId(id)) {
		return { found: false, hasTest: false, ok: false, message: 'Invalid module identifier' };
	}
	const mods = await loadExternalModules();
	const mod = mods.find((m) => m.meta.id === id);
	if (!mod) {
		return { found: false, hasTest: false, ok: false, message: 'Module not found' };
	}
	if (typeof mod.test !== 'function') {
		return {
			found: true,
			hasTest: false,
			ok: false,
			message: 'This module does not expose a connection test'
		};
	}

	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const res = await Promise.race([
			mod.test(),
			new Promise<ModuleTestResult>((_, reject) => {
				timer = setTimeout(() => reject(new Error('Connection test timed out')), TEST_TIMEOUT_MS);
			})
		]);
		const ok = Boolean(res?.ok);
		const message =
			typeof res?.message === 'string' && res.message.trim()
				? res.message.replace(/[\r\n]+/g, ' ').trim().slice(0, 240)
				: ok
					? 'Connection succeeded'
					: 'Connection test failed';
		return { found: true, hasTest: true, ok, message };
	} catch (err) {
		const raw = err instanceof Error ? err.message : 'Connection test failed';
		return {
			found: true,
			hasTest: true,
			ok: false,
			message: raw.replace(/[\r\n]+/g, ' ').trim().slice(0, 240)
		};
	} finally {
		if (timer) clearTimeout(timer);
	}
}
