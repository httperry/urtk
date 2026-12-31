import type {
	NewReviewFlag,
	PastProject,
	PreCheckResult,
	QueueItem,
	ReviewAdapter,
	ReviewDecision,
	ReviewFlag,
	RubricItem,
	ShipSnapshot,
	SlackEmojiMap,
	SlackEmojiSearchItem
} from '@urtk/types';
import { clearClientCache, readClientCache, writeClientCache } from './client-cache';

const MAX_SHIP_CACHE_ENTRIES = 25;

export interface ShipCachePayload {
	ship: ShipSnapshot;
	pastProjects?: PastProject[];
	rubric?: RubricItem[];
	preChecks?: PreCheckResult[];
	flags?: ReviewFlag[];
}

interface CachedShipEntry {
	ship: ShipSnapshot;
	pastProjects: PastProject[];
	rubric?: RubricItem[];
	preChecks: PreCheckResult[];
	flags: ReviewFlag[];
	freshFromSeed: boolean;
	freshFlags: boolean;
}

/**
 * Browser-side ReviewAdapter backed by @urtk/standalone's server API routes
 * (which delegate to the configured host connector via `URTK_CONNECTOR`).
 * Accepts an optional SSR-seeded `initialShipPayload` to eliminate the duplicate
 * first-load fetch and persists snapshots in the SWR client cache.
 */
export function createHttpAdapter(
	options: { emojisEndpoint?: string; initialShipPayload?: ShipCachePayload | null } = {}
): ReviewAdapter & { seedShip: (payload: ShipCachePayload) => void } {
	const shipCache = new Map<string, CachedShipEntry>();
	const rubricCache = new Map<string, RubricItem[]>();
	const emojisEndpoint = options.emojisEndpoint?.trim() || '';

	function setCachedShip(shipId: string, entry: CachedShipEntry) {
		if (shipCache.has(shipId)) {
			shipCache.delete(shipId);
		} else if (shipCache.size >= MAX_SHIP_CACHE_ENTRIES) {
			const oldestKey = shipCache.keys().next().value;
			if (oldestKey !== undefined) shipCache.delete(oldestKey);
		}
		shipCache.set(shipId, entry);
	}

	function seedShip(payload: ShipCachePayload) {
		const shipId = payload.ship.id;
		setCachedShip(shipId, {
			ship: payload.ship,
			pastProjects: payload.pastProjects ?? [],
			rubric: payload.rubric,
			preChecks: payload.preChecks ?? [],
			flags: payload.flags ?? [],
			freshFromSeed: true,
			freshFlags: true
		});
		if (Array.isArray(payload.rubric) && payload.rubric.length > 0) {
			rubricCache.set(payload.ship.kind, payload.rubric);
		}
		writeClientCache(`ship:${shipId}`, payload);
	}

	if (options.initialShipPayload) {
		seedShip(options.initialShipPayload);
	}

	return {
		seedShip,
		async listQueue(): Promise<QueueItem[]> {
			const res = await fetch('/api/ships');
			if (!res.ok) return [];
			const data = (await res.json()) as { items?: QueueItem[] };
			return data.items ?? [];
		},
		async loadShip(shipId: string): Promise<ShipSnapshot> {
			const existing = shipCache.get(shipId);
			if (existing?.freshFromSeed) {
				existing.freshFromSeed = false;
				return existing.ship;
			}
			const swr = readClientCache<ShipCachePayload>(`ship:${shipId}`, 2 * 60_000);
			if (swr?.data?.ship && !existing) {
				setCachedShip(shipId, {
					ship: swr.data.ship,
					pastProjects: swr.data.pastProjects ?? [],
					rubric: swr.data.rubric,
					preChecks: swr.data.preChecks ?? [],
					flags: swr.data.flags ?? [],
					freshFromSeed: false,
					freshFlags: false
				});
				if (Array.isArray(swr.data.rubric) && swr.data.rubric.length > 0) {
					rubricCache.set(swr.data.ship.kind, swr.data.rubric);
				}
				// Revalidate in the background so future opens & metadata stay fresh.
				fetch(`/api/ships/${encodeURIComponent(shipId)}`)
					.then((r) => (r.ok ? (r.json() as Promise<ShipCachePayload>) : null))
					.then((fresh) => {
						if (!fresh?.ship) return;
						setCachedShip(shipId, {
							ship: fresh.ship,
							pastProjects: fresh.pastProjects ?? [],
							rubric: fresh.rubric,
							preChecks: fresh.preChecks ?? [],
							flags: fresh.flags ?? [],
							freshFromSeed: false,
							freshFlags: true
						});
						writeClientCache(`ship:${shipId}`, fresh);
					})
					.catch(() => {});
				return swr.data.ship;
			}
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}`);
			if (!res.ok) throw new Error(`Failed to load ship ${shipId}`);
			const data = (await res.json()) as ShipCachePayload;
			setCachedShip(shipId, {
				ship: data.ship,
				pastProjects: data.pastProjects ?? [],
				rubric: data.rubric,
				preChecks: data.preChecks ?? [],
				flags: data.flags ?? [],
				freshFromSeed: false,
				freshFlags: true
			});
			if (Array.isArray(data.rubric) && data.rubric.length > 0) {
				rubricCache.set(data.ship.kind, data.rubric);
			}
			writeClientCache(`ship:${shipId}`, data);
			return data.ship;
		},
		async loadPastProjects(makerId: string): Promise<PastProject[]> {
			let found: ShipSnapshot | null = null;
			for (const cached of shipCache.values()) {
				if (cached.ship.makerId === makerId) {
					if (cached.pastProjects.length > 0) return cached.pastProjects;
					found = cached.ship;
					break;
				}
			}
			const params = new URLSearchParams();
			if (found) {
				if (found.maker?.githubUsername) params.set('github', found.maker.githubUsername);
				if (found.maker?.slackId) params.set('slackId', found.maker.slackId);
				if (found.makerName) params.set('name', found.makerName);
				if (found.repoUrl) params.set('excludeRepo', found.repoUrl);
			} else if (makerId) {
				params.set('name', makerId);
			}
			if ([...params.keys()].length === 0) return [];
			const res = await fetch(`/api/past-projects?${params.toString()}`);
			if (!res.ok) return [];
			return (await res.json()) as PastProject[];
		},
		async loadRubric(ctx): Promise<RubricItem[]> {
			const cached = rubricCache.get(ctx.kind);
			if (cached) return cached;
			const res = await fetch(`/api/checklist?kind=${encodeURIComponent(ctx.kind)}`);
			if (!res.ok) return [];
			const data = (await res.json()) as { items?: RubricItem[] };
			const items = data.items ?? [];
			if (items.length > 0) rubricCache.set(ctx.kind, items);
			return items;
		},
		async loadPreChecks(shipId: string): Promise<PreCheckResult[]> {
			const cached = shipCache.get(shipId);
			if (cached) return cached.preChecks;
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}`);
			if (!res.ok) return [];
			const data = (await res.json()) as { preChecks?: PreCheckResult[] };
			return data.preChecks ?? [];
		},
		async loadFlags(shipId: string): Promise<ReviewFlag[]> {
			const cached = shipCache.get(shipId);
			if (cached?.freshFlags) {
				cached.freshFlags = false;
				return cached.flags;
			}
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}/flags`);
			if (!res.ok) return [];
			const data = (await res.json()) as { flags?: ReviewFlag[] };
			return data.flags ?? [];
		},
		async saveCheck(shipId: string, rubricId: string, passed: boolean, note?: string): Promise<void> {
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}/checks`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ rubricId, passed, note })
			});
			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { error?: string };
				throw new Error(err.error ?? `Failed to save checklist item (${res.status})`);
			}
		},
		async addFlag(shipId: string, flag: NewReviewFlag): Promise<ReviewFlag> {
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}/flags`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(flag)
			});
			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { error?: string };
				throw new Error(err.error ?? `Failed to add flag (${res.status})`);
			}
			const data = (await res.json()) as { flag: ReviewFlag };
			shipCache.delete(shipId);
			clearClientCache(`ship:${shipId}`);
			return data.flag;
		},
		async submitDecision(shipId: string, decision: ReviewDecision): Promise<void> {
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}/decision`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(decision)
			});
			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { error?: string };
				throw new Error(err.error ?? `Failed to submit decision (${res.status})`);
			}
			shipCache.delete(shipId);
			clearClientCache(`ship:${shipId}`);
			clearClientCache('queue');
			clearClientCache('completed');
			clearClientCache('overview');
		},
		async claimShip(
			shipId: string
		): Promise<{ mine: true; expiresAt?: string } | { mine: false; holder: string }> {
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}/claim`, {
				method: 'POST'
			});
			if (res.status === 409) {
				const data = (await res.json().catch(() => ({}))) as { holder?: string };
				return { mine: false, holder: data.holder || 'another reviewer' };
			}
			if (!res.ok) {
				return {
					mine: false,
					holder: res.status === 401 ? 'Sign in required' : 'Lock unavailable'
				};
			}
			const data = (await res.json().catch(() => ({}))) as { mine?: boolean; expiresAt?: string };
			return { mine: true, expiresAt: data.expiresAt };
		},
		async releaseClaim(shipId: string): Promise<void> {
			try {
				const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}/claim`, {
					method: 'DELETE',
					keepalive: true
				});
				if (!res.ok && res.status !== 404) {
					console.warn(`[urtk] releaseClaim failed (${res.status}) for ${shipId}`);
				}
			} catch {
				// Ignore expected network abort during keepalive page unload
			}
		},
		async loadSlackEmojis(names: string[]): Promise<SlackEmojiMap> {
			if (!emojisEndpoint || names.length === 0) return {};
			try {
				const sep = emojisEndpoint.includes('?') ? '&' : '?';
				const res = await fetch(`${emojisEndpoint}${sep}names=${encodeURIComponent(names.slice(0, 100).join(','))}`);
				if (!res.ok) return {};
				const data = (await res.json()) as SlackEmojiMap | { emojis?: SlackEmojiMap };
				if (data && typeof data === 'object' && 'emojis' in data && data.emojis && typeof data.emojis === 'object') {
					return data.emojis;
				}
				return (data as SlackEmojiMap) ?? {};
			} catch {
				return {};
			}
		},
		...(emojisEndpoint
			? {
					async searchSlackEmojis(query: string, limit = 24): Promise<SlackEmojiSearchItem[]> {
						const q = query.trim().toLowerCase();
						if (!q) return [];
						try {
							const sep = emojisEndpoint.includes('?') ? '&' : '?';
							const res = await fetch(
								`${emojisEndpoint}${sep}q=${encodeURIComponent(q)}&limit=${Math.max(1, Math.min(50, limit))}`
							);
							if (!res.ok) return [];
							const data = (await res.json()) as {
								items?: SlackEmojiSearchItem[];
								emojis?: SlackEmojiMap;
							};
							if (Array.isArray(data.items)) return data.items;
							return Object.entries(data.emojis ?? {}).map(([name, imageUrl]) => ({
								name,
								imageUrl,
								aliasOf: null
							}));
						} catch {
							return [];
						}
					}
				}
			: {}),
		async uploadImage(file: File, prefix = 'reviews'): Promise<string> {
			const form = new FormData();
			form.append('file', file);
			form.append('prefix', prefix);
			const res = await fetch('/api/uploads/image', {
				method: 'POST',
				body: form
			});
			const payload = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
			if (!res.ok) {
				throw new Error(
					payload.error ||
						(res.status === 503
							? 'Image uploads are not configured. Set R2 credentials in Program Config → Environment.'
							: 'Image upload failed.')
				);
			}
			if (!payload.url || typeof payload.url !== 'string') {
				throw new Error('Server did not return an image URL.');
			}
			return payload.url;
		}
	};
}
