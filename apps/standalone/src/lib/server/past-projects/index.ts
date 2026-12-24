import type { MakerQuery, PastProject, PastProjectsProvider } from '@urtk/types';
import { createpast-projectsProvider } from './past-projects';

function env(name: string): string | undefined {
	return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];
}

function getProviders(): PastProjectsProvider[] {
	const raw = (env('PAST_PROJECTS_PROVIDER') ?? 'past-projects').trim().toLowerCase();
	const names = raw.split(',').map((s) => s.trim()).filter(Boolean);
	const out: PastProjectsProvider[] = [];
	for (const name of names) {
		if (name === 'past-projects') {
			out.push(createpast-projectsProvider(env('PAST_PROJECTS_BASE_URL') || undefined));
		}
	}
	return out;
}

export async function searchPastProjects(maker: MakerQuery): Promise<PastProject[]> {
	const providers = getProviders();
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
