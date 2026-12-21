import type {
	NewReviewFlag,
	PastProject,
	PreCheckResult,
	QueueItem,
	ReviewAdapter,
	ReviewDecision,
	ReviewFlag,
	RubricItem,
	ShipSnapshot
} from '@urtk/types';

/**
 * Browser-side ReviewAdapter backed by @urtk/standalone's server API routes.
 */
export function createHttpAdapter(): ReviewAdapter {
	return {
		async listQueue(): Promise<QueueItem[]> {
			const res = await fetch('/api/ships');
			const data = (await res.json()) as { items: QueueItem[] };
			return data.items;
		},
		async loadShip(shipId: string): Promise<ShipSnapshot> {
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}`);
			if (!res.ok) throw new Error(`Failed to load ship ${shipId}`);
			const data = (await res.json()) as { ship: ShipSnapshot };
			return data.ship;
		},
		async loadPastProjects(makerId: string): Promise<PastProject[]> {
			const res = await fetch(`/api/ships?stage=`);
			if (!res.ok) return [];
			void makerId;
			return [];
		},
		async loadRubric(ctx): Promise<RubricItem[]> {
			const res = await fetch(`/api/rubric?kind=${encodeURIComponent(ctx.kind)}`);
			const data = (await res.json()) as { items: RubricItem[] };
			return data.items;
		},
		async loadPreChecks(shipId: string): Promise<PreCheckResult[]> {
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}`);
			if (!res.ok) return [];
			const data = (await res.json()) as { preChecks: PreCheckResult[] };
			return data.preChecks;
		},
		async loadFlags(shipId: string): Promise<ReviewFlag[]> {
			const res = await fetch(`/api/ships/${encodeURIComponent(shipId)}/flags`);
			if (!res.ok) return [];
			const data = (await res.json()) as { flags: ReviewFlag[] };
			return data.flags;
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
		}
	};
}
