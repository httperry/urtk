import { json } from '@sveltejs/kit';
import {
	getRepoFile,
	getRepoImageBlob,
	getRepoTree,
	listRepoCommits,
	searchRepoText
} from '$lib/server/git-repo-cache';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.reviewer && !locals.isMockDev) {
		return json({ error: 'Authentication required' }, { status: 401 });
	}

	const repoUrl = url.searchParams.get('url') ?? '';
	const ref = url.searchParams.get('ref') ?? undefined;
	const action = url.searchParams.get('action') ?? 'tree';

	if (!repoUrl.trim()) {
		return json({ error: 'Missing repository URL' }, { status: 400 });
	}

	try {
		if (action === 'tree') {
			return json(await getRepoTree(repoUrl, ref));
		}
		if (action === 'file') {
			const filePath = url.searchParams.get('path') ?? '';
			return json(await getRepoFile(repoUrl, filePath, ref));
		}
		if (action === 'search') {
			const q = url.searchParams.get('q') ?? '';
			return json(await searchRepoText(repoUrl, q, ref));
		}
		if (action === 'raw') {
			const filePath = url.searchParams.get('path') ?? '';
			const blob = await getRepoImageBlob(repoUrl, filePath, ref);
			return new Response(new Uint8Array(blob.bytes), {
				status: 200,
				headers: {
					'content-type': blob.contentType,
					'cache-control': 'private, max-age=600',
					'x-content-type-options': 'nosniff'
				}
			});
		}
		if (action === 'commits') {
			return json(await listRepoCommits(repoUrl));
		}
		return json({ error: 'Unsupported action' }, { status: 400 });
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Failed to read repository';
		const status = /Only public HTTPS|Invalid file path/.test(message)
			? 400
			: /not found|private|missing/i.test(message)
				? 404
				: 502;
		return json({ error: message }, { status });
	}
};
