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

/**
 * Browser-side ReviewAdapter backed by @urtk/standalone's server API routes
 * (which connect directly to the host PostgreSQL database when configured).
 */
export function createHttpAdapter(): ReviewAdapter {
	const shipCache = new Map<string, { ship: ShipSnapshot; pastProjects: PastProject[]; preChecks: PreCheckResult[]; flags: ReviewFlag[] }>();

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
			shipCache.set(shipId, {
				ship: data.ship,
				pastProjects: data.pastProjects ?? [],
				preChecks: data.preChecks ?? [],
				flags: data.flags ?? []
			});
			return data.ship;
		},
		async loadPastProjects(makerId: string): Promise<PastProject[]> {
			for (const cached of shipCache.values()) {
				if (cached.ship.makerId === makerId) {
					if (cached.pastProjects.length > 0) return cached.pastProjects;
					const params = new URLSearchParams();
					if (cached.ship.maker?.githubUsername) params.set('github', cached.ship.maker.githubUsername);
					if (cached.ship.maker?.slackId) params.set('slackId', cached.ship.maker.slackId);
					if (cached.ship.makerName) params.set('name', cached.ship.makerName);
					if (cached.ship.repoUrl) params.set('excludeRepo', cached.ship.repoUrl);
					if ([...params.keys()].length === 0) return [];
					const res = await fetch(`/api/past-projects?${params.toString()}`);
					if (!res.ok) return [];
					return (await res.json()) as PastProject[];
				}
			}
			return [];
		},
		async loadRubric(ctx): Promise<RubricItem[]> {
			const res = await fetch(`/api/rubric?kind=${encodeURIComponent(ctx.kind)}`);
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
			await fetch(`/api/ships/${encodeURIComponent(shipId)}/checks`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ rubricId, passed, note })
			});
		},
		async addFlag(shipId: string, flag: NewReviewFlag): Promise<ReviewFlag> {
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}/flags`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(flag)
			});
			const data = (await res.json()) as { flag: ReviewFlag };
			return data.flag;
		},
		async submitDecision(shipId: string, decision: ReviewDecision): Promise<void> {
			await fetch(`/api/ships/${encodeURIComponent(shipId)}/decision`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(decision)
			});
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
			if (!res.ok) return { mine: true };
			const data = (await res.json().catch(() => ({}))) as { mine?: boolean; expiresAt?: string };
			return { mine: true, expiresAt: data.expiresAt };
		},
		async releaseClaim(shipId: string): Promise<void> {
			await fetch(`/api/ships/${encodeURIComponent(shipId)}/claim`, {
				method: 'DELETE',
				keepalive: true
			}).catch(() => {});
		},
		async loadSlackEmojis(names: string[]): Promise<SlackEmojiMap> {
			if (names.length === 0) return {};
			try {
				const res = await fetch(`/api/emojis?names=${encodeURIComponent(names.join(','))}`);
				if (!res.ok) return {};
				const data = (await res.json()) as SlackEmojiMap;
				return data ?? {};
			} catch {
				return {};
			}
		}
	};
}
