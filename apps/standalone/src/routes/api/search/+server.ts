import type { ProjectKind, QueueItem } from '@urtk/types';
import { jsonWithEtag } from '$lib/server/http-cache';
import { store } from '$lib/server/store';
import { getHostConnector, isHostConnectorConfigured } from '$lib/server/connector';
import { getResolvedYswsConfig } from '$lib/server/ysws-config-store';
import { getOrderedSearchGroups, getVisibleSearchPages } from '$lib/ysws-config';
import type { RequestHandler } from './$types';

export interface SearchProjectResult {
	id: string;
	projectName: string;
	kind: ProjectKind;
	tier?: number;
	status: string;
	waitDays?: number;
	href: string;
}

export interface SearchMakerGroup {
	makerName: string;
	makerAvatarUrl?: string;
	projects: SearchProjectResult[];
}

export interface SearchShipResult {
	id: string;
	projectName: string;
	makerName: string;
	makerAvatarUrl?: string;
	kind: ProjectKind;
	tier?: number;
	status: string;
	stage: string;
	shipType: string;
	waitDays?: number;
	flagCount: number;
	highFlagCount: number;
	href: string;
}

export interface SearchPageResult {
	id: string;
	label: string;
	description: string;
	href: string;
}

interface SupplementalMockProject {
	makerName: string;
	makerAvatarUrl?: string;
	project: SearchProjectResult;
}

const MOCK_EXTRA_PROJECTS: SupplementalMockProject[] = [
	{
		makerName: 'Priyadarshan Mahankuda',
		project: {
			id: 'mock-proj-macro-pad',
			projectName: 'RotaryMacro v2',
			kind: 'hardware',
			tier: 2,
			status: 'approved',
			waitDays: 14,
			href: '/queue?q=RotaryMacro'
		}
	},
	{
		makerName: 'Arjun Patel',
		project: {
			id: 'mock-proj-tiny-grep',
			projectName: 'TinyGrep TUI',
			kind: 'software',
			tier: 1,
			status: 'approved',
			waitDays: 9,
			href: '/queue?q=TinyGrep'
		}
	},
	{
		makerName: 'Maya Lin',
		project: {
			id: 'mock-proj-eink-desk',
			projectName: 'E-Ink Desk Ticker',
			kind: 'hardware',
			tier: 3,
			status: 'in review',
			waitDays: 3.2,
			href: '/queue?q=E-Ink+Desk+Ticker'
		}
	},
	{
		makerName: 'Maya Lin',
		project: {
			id: 'mock-proj-kicad-lint',
			projectName: 'KiCad BOM Lint',
			kind: 'software',
			tier: 2,
			status: 'approved',
			waitDays: 18,
			href: '/queue?q=KiCad+BOM+Lint'
		}
	}
];

function computeWaitDays(iso: string | undefined): number | undefined {
	if (!iso) return undefined;
	const ms = Date.parse(iso);
	if (!Number.isFinite(ms)) return undefined;
	return Math.max(0, (Date.now() - ms) / 86_400_000);
}

function deriveStatus(item: QueueItem): string {
	if (item.stage === 'second_pass') return 'second pass';
	if (item.stage === 'decided') return 'decided';
	if (item.shipType === 'resubmission') return 'resubmission';
	if (item.shipType === 'update') return 'update';
	if (item.reviewStage === 'first_pass') return 'in review';
	return 'pending';
}

function matchScore(query: string, fields: (string | undefined)[]): number {
	if (!query) return 1;
	const q = query.toLowerCase();
	let best = 0;
	for (let i = 0; i < fields.length; i++) {
		const f = fields[i]?.toLowerCase();
		if (!f) continue;
		const weight = i === 0 ? 10 : i === 1 ? 6 : 3;
		if (f === q) best = Math.max(best, weight + 8);
		else if (f.startsWith(q)) best = Math.max(best, weight + 4);
		else if (f.includes(q)) best = Math.max(best, weight);
	}
	return best;
}

function matchesProject(query: string, makerName: string, p: SearchProjectResult): number {
	if (!query) return 1;
	const tierStr = p.tier ? `tier ${p.tier} t${p.tier}` : '';
	return matchScore(query, [p.projectName, makerName, p.kind, p.status, tierStr, p.id]);
}

function matchesShip(query: string, item: QueueItem): number {
	if (!query) return 1;
	const tierStr = item.tier ? `tier ${item.tier} t${item.tier}` : '';
	const status = deriveStatus(item);
	return matchScore(query, [
		item.projectName,
		item.makerName,
		item.kind,
		status,
		item.stage,
		item.shipType,
		tierStr,
		item.projectDescription,
		item.id
	]);
}

export const GET: RequestHandler = async ({ url, request }) => {
	const query = (url.searchParams.get('q') ?? '').trim();
	const qLower = query.toLowerCase();
	const yswsConfig = getResolvedYswsConfig();
	const visibleGroupIds = new Set(getOrderedSearchGroups(yswsConfig).map((g) => g.id));
	if (!yswsConfig.search.enabled) {
		return jsonWithEtag(request, { query, makers: [], ships: [], pages: [] });
	}
	const wantMakers = visibleGroupIds.has('makers');
	const wantShips = visibleGroupIds.has('ships');
	const wantPages = visibleGroupIds.has('pages');
	const configuredPages = getVisibleSearchPages(yswsConfig);

	const usingLiveDb = isHostConnectorConfigured();
	const usingMock =
		process.env.NODE_ENV !== 'production' && !usingLiveDb && process.env.URTK_USE_MOCK === '1';

	let queueItems: QueueItem[] = [];
	if (wantMakers || wantShips) {
		try {
			queueItems = usingLiveDb
				? await (await getHostConnector()).listQueue()
				: await store.listQueue();
		} catch {
			queueItems = [];
		}
	}

	// Build ships list
	const scoredShips = wantShips
		? queueItems
				.map((item) => ({ item, score: matchesShip(qLower, item) }))
				.filter((entry) => entry.score > 0)
				.sort((a, b) => {
					if (b.score !== a.score) return b.score - a.score;
					return (Date.parse(a.item.createdAt) || 0) - (Date.parse(b.item.createdAt) || 0);
				})
		: [];

	const ships: SearchShipResult[] = scoredShips.slice(0, query ? 8 : 5).map(({ item }) => ({
		id: item.id,
		projectName: item.projectName,
		makerName: item.makerName,
		makerAvatarUrl: item.makerAvatarUrl,
		kind: item.kind,
		tier: item.tier,
		status: deriveStatus(item),
		stage: item.stage,
		shipType: item.shipType,
		waitDays: computeWaitDays(item.createdAt),
		flagCount: item.flagCount,
		highFlagCount: item.highFlagCount,
		href: `/review/${encodeURIComponent(item.id)}`
	}));

	// Build makers -> projects groupings
	const makerMap = new Map<string, { group: SearchMakerGroup; bestScore: number }>();

	const addProjectToMaker = (
		makerName: string,
		makerAvatarUrl: string | undefined,
		project: SearchProjectResult,
		score: number
	) => {
		const key = makerName.toLowerCase();
		let entry = makerMap.get(key);
		if (!entry) {
			entry = {
				group: {
					makerName,
					makerAvatarUrl,
					projects: []
				},
				bestScore: score
			};
			makerMap.set(key, entry);
		} else {
			if (!entry.group.makerAvatarUrl && makerAvatarUrl) {
				entry.group.makerAvatarUrl = makerAvatarUrl;
			}
			entry.bestScore = Math.max(entry.bestScore, score);
		}
		if (!entry.group.projects.some((p) => p.id === project.id)) {
			entry.group.projects.push(project);
		}
	};

	if (wantMakers) {
		for (const item of queueItems) {
			const proj: SearchProjectResult = {
				id: item.id,
				projectName: item.projectName,
				kind: item.kind,
				tier: item.tier,
				status: deriveStatus(item),
				waitDays: computeWaitDays(item.createdAt),
				href: `/review/${encodeURIComponent(item.id)}`
			};
			const score = matchesProject(qLower, item.makerName, proj);
			if (score > 0) {
				addProjectToMaker(item.makerName, item.makerAvatarUrl, proj, score);
			}
		}

		if (usingMock) {
			for (const extra of MOCK_EXTRA_PROJECTS) {
				const score = matchesProject(qLower, extra.makerName, extra.project);
				if (score > 0) {
					addProjectToMaker(extra.makerName, extra.makerAvatarUrl, extra.project, score);
				}
			}
		}
	}

	const makers: SearchMakerGroup[] = Array.from(makerMap.values())
		.sort((a, b) => {
			if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
			return b.group.projects.length - a.group.projects.length;
		})
		.slice(0, query ? 6 : 4)
		.map(({ group }) => ({
			...group,
			projects: group.projects.slice(0, 5)
		}));

	// Build matching pages from modular YSWS config
	const pages: SearchPageResult[] = wantPages
		? configuredPages
				.map((p) => ({
					page: p,
					score: query
						? matchScore(qLower, [p.label, p.description, (p.keywords ?? []).join(' '), p.href])
						: 1
				}))
				.filter((entry) => entry.score > 0)
				.sort((a, b) => b.score - a.score)
				.map(({ page }) => ({
					id: page.id,
					label: page.label,
					description: page.description,
					href: page.href
				}))
		: [];

	return jsonWithEtag(request, {
		query,
		makers,
		ships,
		pages
	});
};
