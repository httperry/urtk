import { pathToFileURL } from 'node:url';
import { isAbsolute, resolve } from 'node:path';
import type {
	NewReviewFlag,
	PastProject,
	PreCheckResult,
	QueueItem,
	ReviewDecision,
	ReviewFlag,
	ShipSnapshot
} from '@urtk/types';
import type { CompletedReviewItem } from './completed';

export const REVIEW_LOCK_MINUTES = 5;

export class ShipAlreadyDecidedError extends Error {
	constructor(message = 'Ship has already been decided') {
		super(message);
		this.name = 'ShipAlreadyDecidedError';
	}
}

export interface HostSessionUser {
	userId: string;
	numericUserId: number;
	hcaUserId?: string;
	email?: string;
	slackId?: string;
	name: string;
	username?: string;
	avatarUrl?: string;
	roles: string[];
	source: 'session' | 'env';
}

export interface HostOwnerIdentity {
	userId: string;
	numericUserId: number;
	hcaUserId?: string;
	email?: string;
	slackId?: string;
}

export interface HostHealth {
	configured: boolean;
	connected: boolean;
	error?: string;
	stats?: {
		waiting: number;
		reviewed30d: number;
	};
}

export interface ActivityPoint {
	date: string;
	label: string;
	submissions: number;
	approvals: number;
	returns: number;
}

export interface HostShipPayload {
	ship: ShipSnapshot;
	pastProjects: PastProject[];
	preChecks: PreCheckResult[];
	flags: ReviewFlag[];
	decision: (ReviewDecision & { decidedAt: string }) | null;
}

/**
 * Generic host connector contract implemented by external YSWS connector packages
 * loaded at runtime via `URTK_CONNECTOR` (path or package name).
 *
 * URTK core intentionally contains no program-specific SQL or schema assumptions.
 */
export interface HostConnector {
	isConfigured(): boolean;
	healthCheck(): Promise<HostHealth>;
	resolveSessionUser(token: string): Promise<HostSessionUser | null>;
	getReviewerRoles(slackUserId?: string): Promise<string[]>;
	listQueue(stageFilter?: string): Promise<QueueItem[]>;
	getShip(id: string): Promise<HostShipPayload | null>;
	getShipOwnerIdentity(id: string): Promise<HostOwnerIdentity | null>;
	shipExists(id: string): Promise<boolean>;
	claimShip(
		shipId: string,
		numericUserId: number
	): Promise<{ mine: true; expiresAt: string } | { mine: false; holder: string }>;
	releaseClaim(shipId: string, numericUserId?: number): Promise<void>;
	addFlag(shipId: string, flag: NewReviewFlag): Promise<ReviewFlag | null>;
	resolveFlag(shipId: string, flagId: string): Promise<boolean>;
	submitDecision(
		shipId: string,
		decision: ReviewDecision,
		actor?: { userId?: number; slackId?: string },
		options?: { allowOverride?: boolean }
	): Promise<boolean>;
	reopenShip(
		shipId: string,
		target: 'first_pass' | 'second_pass',
		actor?: { userId?: number; slackId?: string }
	): Promise<'ok' | 'not_found' | 'unsupported'>;
	listCompletedReviews(): Promise<{ items: CompletedReviewItem[]; error?: string }>;
	getActivitySeries(days?: number): Promise<ActivityPoint[]>;
	/** Optional: forward a validated image upload to the host backend and return its public URL. */
	uploadImage?(
		bytes: Uint8Array,
		options: { contentType: string; ext: string; prefix: string; filename: string }
	): Promise<{ url: string; key?: string; contentType?: string; size?: number }>;
	/** Optional request hook for external auth routes (e.g. OAuth login/callback/logout). */
	handleRequest?(request: Request, url: URL): Promise<Response | null>;
	/** Optional per-request context wrapper (e.g. AsyncLocalStorage for per-user request isolation). */
	runWithRequestContext?<T>(userId: string, fn: () => Promise<T>): Promise<T>;
}

const NOOP_CONNECTOR: HostConnector = {
	isConfigured: () => false,
	healthCheck: async () => ({ configured: false, connected: false }),
	resolveSessionUser: async () => null,
	getReviewerRoles: async () => [],
	listQueue: async () => [],
	getShip: async () => null,
	getShipOwnerIdentity: async () => null,
	shipExists: async () => false,
	claimShip: async () => ({ mine: false, holder: 'unavailable' }),
	releaseClaim: async () => {},
	addFlag: async () => null,
	resolveFlag: async () => false,
	submitDecision: async () => false,
	reopenShip: async () => 'unsupported',
	listCompletedReviews: async () => ({ items: [] }),
	getActivitySeries: async () => []
};

let cachedSpec: string | null = null;
let cachedPromise: Promise<HostConnector> | null = null;

function getConnectorSpec(): string {
	return (process.env.URTK_CONNECTOR || '').trim();
}

export function isHostConnectorConfigured(): boolean {
	return Boolean(getConnectorSpec());
}

async function importExternalConnector(spec: string): Promise<HostConnector> {
	const target =
		spec.startsWith('file://') || !spec.startsWith('.') && !isAbsolute(spec)
			? spec
			: pathToFileURL(resolve(process.cwd(), spec)).href;
	const mod = (await import(/* @vite-ignore */ target)) as {
		default?: HostConnector | (() => HostConnector);
		createConnector?: () => HostConnector;
	};
	const candidate =
		typeof mod.createConnector === 'function'
			? mod.createConnector()
			: typeof mod.default === 'function'
				? mod.default()
				: mod.default;
	if (!candidate || typeof candidate.listQueue !== 'function') {
		throw new Error(`Invalid URTK_CONNECTOR module "${spec}": missing HostConnector export`);
	}
	return candidate;
}

export async function getHostConnector(): Promise<HostConnector> {
	const spec = getConnectorSpec();
	if (!spec) return NOOP_CONNECTOR;
	if (!cachedPromise || cachedSpec !== spec) {
		cachedSpec = spec;
		cachedPromise = importExternalConnector(spec).catch((err) => {
			console.error('[connector] failed to load URTK_CONNECTOR:', err);
			cachedPromise = null;
			return NOOP_CONNECTOR;
		});
	}
	return cachedPromise;
}

const HEALTH_TTL_MS = 20_000;
let cachedHealth: { at: number; value: HostHealth } | null = null;
let inflightHealth: Promise<HostHealth> | null = null;

export async function checkHostHealth(): Promise<HostHealth> {
	if (!isHostConnectorConfigured()) {
		return { configured: false, connected: false };
	}
	const now = Date.now();
	if (cachedHealth && now - cachedHealth.at < HEALTH_TTL_MS) {
		return cachedHealth.value;
	}
	if (inflightHealth) return inflightHealth;
	inflightHealth = getHostConnector()
		.then((connector) => connector.healthCheck())
		.then((value) => {
			cachedHealth = { at: Date.now(), value };
			inflightHealth = null;
			return value;
		})
		.catch((err) => {
			inflightHealth = null;
			const fallback: HostHealth = {
				configured: true,
				connected: false,
				error: err instanceof Error ? err.message : 'Health check failed'
			};
			cachedHealth = { at: Date.now(), value: fallback };
			return fallback;
		});
	return inflightHealth;
}
