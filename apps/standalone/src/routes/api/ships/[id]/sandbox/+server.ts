import { json } from '@sveltejs/kit';
import {
	buildPassiveDownloadCommand,
	buildSandboxedScript,
	buildSpacesCommand,
	getSpacesInfo
} from '@urtk/sandbox';
import { store } from '$lib/server/store';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
	const data = await store.getShip(params.id);
	if (!data) return json({ error: 'Ship not found' }, { status: 404 });
	const { ship } = data;
	if (!ship.repoUrl) return json({ error: 'Ship has no repoUrl' }, { status: 400 });

	const allowNetwork = url.searchParams.get('allowNetwork') === 'true';
	const runtime = url.searchParams.get('runtime') === 'podman' ? 'podman' : 'docker';

	return json({
		spaces: {
			...getSpacesInfo(ship.kind),
			command: buildSpacesCommand(ship.repoUrl, ship.repoCommitSha)
		},
		sandboxScript: buildSandboxedScript({
			repoUrl: ship.repoUrl,
			commitSha: ship.repoCommitSha,
			kind: ship.kind,
			runtime,
			allowNetwork
		}),
		passiveDownloadCommand: buildPassiveDownloadCommand(ship.repoUrl, ship.repoCommitSha)
	});
};
