import type { MakerQuery, PastProject, PastProjectsProvider } from '@urtk/types';
import { getExternalPastProjectsProviders } from '$lib/server/modules';
import { getResolvedYswsConfig } from '$lib/server/ysws-config-store';

function env(name: string): string | undefined {
	return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[
		name
	];
}

async function getProviders(): Promise<PastProjectsProvider[]> {
	const cfg = getResolvedYswsConfig();
	const disabled = new Set(cfg.disabledModules ?? []);
	const loaded = await getExternalPastProjectsProviders();
	const rawFilter = (env('PAST_PROJECTS_PROVIDER') || '').trim().toLowerCase();
	const allowed = rawFilter
		? new Set(rawFilter.split(',').map((s) => s.trim()).filter(Boolean))
		: null;

	return loaded.filter((provider) => {
		const id = provider.id.toLowerCase();
		if (disabled.has(id)) return false;
		if (allowed && !allowed.has(id)) return false;
		return true;
	});
}

export async function searchPastProjects(maker: MakerQuery): Promise<PastProject[]> {
	const providers = await getProviders();
	if (providers.length === 0) return [];

	const results = await Promise.all(providers.map((p) => p.search(maker).catch(() => [])));
	const seen = new Set<string>();
	const merged: PastProject[] = [];
	for (const list of results) {
		for (const item of list) {
			const key = (item.repoUrl ?? item.id).toLowerCase().replace(/\/+$/, '');
			if (seen.has(key)) continue;
			seen.add(key);
			merged.push(item);
		}
	}
	return merged;
}
