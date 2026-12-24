import { searchPastProjects } from '$lib/server/past-projects';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const githubUsername = url.searchParams.get('github')?.trim() || undefined;
	const slackId = url.searchParams.get('slackId')?.trim() || undefined;
	const email = url.searchParams.get('email')?.trim() || undefined;
	const name = url.searchParams.get('name')?.trim() || undefined;
	const excludeRepoUrl = url.searchParams.get('excludeRepo')?.trim() || undefined;

	if (!githubUsername && !slackId && !email && !name) {
		return new Response(JSON.stringify([]), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		});
	}

	const projects = await searchPastProjects({
		githubUsername,
		slackId,
		email,
		name,
		excludeRepoUrl,
		limit: 50
	});

	return new Response(JSON.stringify(projects), {
		status: 200,
		headers: {
			'Content-Type': 'application/json',
			'Cache-Control': 'private, max-age=300'
		}
	});
};
