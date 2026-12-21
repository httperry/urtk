<script lang="ts">
	let { data } = $props();
	let localOverride = $state<typeof data.items | null>(null);
	let items = $derived(localOverride ?? data.items);
	let key = $state('');
	let label = $state('');
	let kind = $state<'both' | 'software' | 'hardware'>('both');

	async function add(e: SubmitEvent) {
		e.preventDefault();
		const res = await fetch('/api/rubric', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ key, label, kind, required: true })
		});
		if (res.ok) {
			const created = (await res.json()) as { item: (typeof items)[number] };
			localOverride = [...items, created.item];
			key = '';
			label = '';
		}
	}

	async function remove(id: string) {
		const res = await fetch(`/api/rubric?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
		if (res.ok) localOverride = items.filter((i) => i.id !== id);
	}
</script>

<main style="padding: 24px; max-width: 960px; margin: 0 auto;">
	<h1>Rubric Config</h1>
	<p><a href="/queue">← Back to queue</a></p>
	<ul>
		{#each items as item (item.id)}
			<li style="margin: 6px 0;">
				<code>{item.key}</code> [{item.kind}] — {item.label}
				<button type="button" onclick={() => remove(item.id)}>Remove</button>
			</li>
		{/each}
	</ul>
	<form onsubmit={add} style="display: flex; gap: 8px; margin-top: 16px;">
		<input bind:value={key} placeholder="key" required />
		<input bind:value={label} placeholder="label" required />
		<select bind:value={kind}>
			<option value="both">both</option>
			<option value="software">software</option>
			<option value="hardware">hardware</option>
		</select>
		<button type="submit">Add</button>
	</form>
</main>
