<script lang="ts">
	import { goto } from '$app/navigation';

	let projectName = $state('');
	let makerName = $state('');
	let kind = $state<'software' | 'hardware'>('software');
	let repoUrl = $state('');
	let commitSha = $state('');
	let previousShipCommitSha = $state('');
	let status = $state('');

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		status = 'Ingesting via @urtk/engine…';
		const res = await fetch('/api/ships', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				projectName,
				makerName,
				kind,
				repoUrl,
				commitSha: commitSha || undefined,
				previousShipCommitSha: previousShipCommitSha || undefined
			})
		});
		const data = (await res.json()) as { ship?: { id: string }; error?: string };
		if (!res.ok || !data.ship) {
			status = data.error ?? 'Failed to ingest ship';
			return;
		}
		await goto(`/review/${data.ship.id}`);
	}
</script>

<main style="padding: 24px; max-width: 720px; margin: 0 auto;">
	<h1>Ingest Ship (Backend Test)</h1>
	<p><a href="/queue">← Back to queue</a></p>
	<form onsubmit={submit} style="display: grid; gap: 10px;">
		<input bind:value={projectName} placeholder="Project name" required />
		<input bind:value={makerName} placeholder="Maker name" required />
		<select bind:value={kind}>
			<option value="software">software</option>
			<option value="hardware">hardware</option>
		</select>
		<input bind:value={repoUrl} placeholder="https://github.com/owner/repo" required />
		<input bind:value={commitSha} placeholder="Commit SHA (optional, defaults to HEAD)" />
		<input bind:value={previousShipCommitSha} placeholder="Previous ship commit SHA (optional for diff)" />
		<button type="submit">Ingest &amp; Run Pre-checks</button>
	</form>
	{#if status}<p>{status}</p>{/if}
</main>
