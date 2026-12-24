import type { MakerQuery, PastProject, PastProjectsProvider } from '@urtk/types';

/**
 * TEMPLATE ONLY — Copy this file to `ships.local.ts` (gitignored) to plug in
 * `ships.hackclub.com` or any replacement unified ships endpoint.
 *
 * Set env vars in `.env`:
 *   PAST_PROJECTS_PROVIDER=ships
 *   SHIPS_API_BASE_URL=https://ships.hackclub.com
 *   SHIPS_API_TOKEN=your_token_here
 */
export function createShipsAdapter(config?: {
	baseUrl?: string;
	apiToken?: string;
}): PastProjectsProvider {
	const baseUrl = (config?.baseUrl ?? 'https://ships.hackclub.com').replace(/\/+$/, '');
	const token = config?.apiToken;

	return {
		id: 'ships',
		label: 'ships.hackclub.com',
		async search(maker: MakerQuery): Promise<PastProject[]> {
			const query = maker.slackId ?? maker.email ?? maker.githubUsername ?? maker.name;
			if (!query) return [];

			const headers: Record<string, string> = { Accept: 'application/json' };
			if (token) headers.Authorization = `Bearer ${token}`;

			const res = await fetch(
				`${baseUrl}/api/ships?q=${encodeURIComponent(query)}&limit=${maker.limit ?? 50}`,
				{ headers }
			);
			if (!res.ok) return [];
			const data = (await res.json()) as Array<Record<string, unknown>>;
			if (!Array.isArray(data)) return [];

			return data.map((row, idx) => ({
				id: String(row.id ?? `ship-${idx}`),
				name: String(row.title ?? row.name ?? 'Untitled ship'),
				kind: row.track === 'hardware' ? 'hardware' : 'software',
				shipCount: 1,
				lastStatus: row.status === 'approved' ? 'approved' : 'pending',
				totalHoursApproved: Number(row.hours ?? 0) || 0,
				repoUrl: typeof row.code_url === 'string' ? row.code_url : undefined,
				demoUrl: typeof row.demo_url === 'string' ? row.demo_url : undefined,
				program: typeof row.ysws === 'string' ? row.ysws : undefined,
				source: 'ships',
				lastReviewedAt: typeof row.approved_at === 'string' ? row.approved_at : undefined,
				reviewerNote: typeof row.description === 'string' ? row.description : undefined
			}));
		}
	};
}
