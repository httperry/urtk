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
	SlackEmojiMap
} from '@urtk/types';

const MAX_SHIP_CACHE_ENTRIES = 25;

/**
 * Browser-side ReviewAdapter backed by @urtk/standalone's server API routes
 * (which connect directly to the host PostgreSQL database when configured).
 */
export function createHttpAdapter(options: { emojisEndpoint?: string } = {}): ReviewAdapter {
	const shipCache = new Map<string, { ship: ShipSnapshot; pastProjects: PastProject[]; preChecks: PreCheckResult[]; flags: ReviewFlag[] }>();
	const emojisEndpoint = options.emojisEndpoint?.trim() || '';

	function setCachedShip(
		shipId: string,
		entry: { ship: ShipSnapshot; pastProjects: PastProject[]; preChecks: PreCheckResult[]; flags: ReviewFlag[] }
	) {
		if (shipCache.has(shipId)) {
			shipCache.delete(shipId);
		} else if (shipCache.size >= MAX_SHIP_CACHE_ENTRIES) {
			const oldestKey = shipCache.keys().next().value;
			if (oldestKey !== undefined) shipCache.delete(oldestKey);
		}
		shipCache.set(shipId, entry);
	}

	return {
		async listQueue(): Promise<QueueItem[]> {
			const res = await fetch('/api/ships');
			if (!res.ok) return [];
			const data = (await res.json()) as { items?: QueueItem[] };
			return data.items ?? [];
		},
		async loadShip(shipId: string): Promise<ShipSnapshot> {
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}`);
			if (!res.ok) throw new Error(`Failed to load ship ${shipId}`);
			const data = (await res.json()) as {
				ship: ShipSnapshot;
				pastProjects?: PastProject[];
				preChecks?: PreCheckResult[];
				flags?: ReviewFlag[];
			};
			setCachedShip(shipId, {
				ship: data.ship,
				pastProjects: data.pastProjects ?? [],
				preChecks: data.preChecks ?? [],
				flags: data.flags ?? []
			});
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
			const res = await fetch(`/api/checklist?kind=${encodeURIComponent(ctx.kind)}`);
			if (!res.ok) return [];
			const data = (await res.json()) as { items?: RubricItem[] };
			return data.items ?? [];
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
				const res = await fetch(`${emojisEndpoint}${sep}names=${encodeURIComponent(names.join(','))}`);
				if (!res.ok) return {};
				const data = (await res.json()) as SlackEmojiMap;
				return data ?? {};
			} catch {
				return {};
			}
		}
	};
}
