<script lang="ts">
	let { data } = $props();
</script>

<main style="padding: 24px; max-width: 960px; margin: 0 auto;">
	<h1>Second-Pass Queue</h1>
	<p><a href="/queue">← Back to queue</a></p>
	{#if data.items.length === 0}
		<p>No ships currently held for second-pass review.</p>
	{:else}
		<ul>
			{#each data.items as item (item.id)}
				<li>
					<a href="/review/{item.id}">{item.projectName}</a> — {item.makerName} ({item.flagCount} flag(s))
				</li>
			{/each}
		</ul>
	{/if}
</main>
