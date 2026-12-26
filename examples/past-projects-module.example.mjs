/**
 * Example external past-projects lookup module for URTK (`URTK_MODULES`).
 *
 * Copy this file outside the URTK repo, implement `search(maker)`,
 * and load it at server startup:
 *
 *   URTK_MODULES=/path/to/my-past-projects/index.mjs
 */

const PROVIDER_ID = 'example-past-projects';
const PROVIDER_LABEL = 'Example Prior Ships';

export function createProvider() {
	return {
		id: PROVIDER_ID,
		label: PROVIDER_LABEL,

		/**
		 * Look up prior projects for a maker (`MakerQuery` from `@urtk/types`).
		 * Return `PastProject[]`.
		 */
		async search(maker) {
			const baseUrl = (process.env.EXAMPLE_SHIPS_URL || '').trim().replace(/\/+$/, '');
			if (!baseUrl) return [];

			const query = maker.githubUsername || maker.slackId || maker.name;
			if (!query) return [];

			// TODO: call your API and map each row into `PastProject`.
			return [];
			/*
			return [
				{
					id: 'ship-1',
					name: 'Example Project',
					kind: 'software', // 'hardware' | 'software'
					shipCount: 1,
					lastStatus: 'approved', // 'approved' | 'returned' | 'rejected' | 'pending'
					totalHoursApproved: 12,
					repoUrl: 'https://github.com/example/project',
					demoUrl: 'https://example.com',
					source: PROVIDER_ID,
					lastReviewedAt: '2026-01-15T12:00:00Z'
				}
			];
			*/
		}
	};
}

export function createModule() {
	return {
		kind: 'past_projects',
		id: PROVIDER_ID,
		name: PROVIDER_LABEL,
		category: 'Past projects',
		description: 'Example external past-projects provider loaded via URTK_MODULES',
		requiredEnv: ['EXAMPLE_SHIPS_URL'],
		envVars: [
			{
				key: 'EXAMPLE_SHIPS_URL',
				group: 'Services & engine',
				label: 'Example Prior Ships URL',
				description: 'Base URL for looking up a maker prior ships',
				placeholder: 'https://ships.example.com',
				secret: false
			}
		],
		provider: createProvider()
	};
}

export default createModule;
