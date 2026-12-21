<script lang="ts">
	let { data } = $props();
</script>

<main style="padding: 24px; max-width: 960px; margin: 0 auto;">
	<h1>Review Queue</h1>
	<p><a href="/ingest">+ Ingest repo</a> · <a href="/second-pass">Second pass</a> · <a href="/rubric">Rubric</a></p>
	<ul>
		{#each data.items as item (item.id)}
			<li style="margin: 8px 0;">
				<a href="/review/{item.id}">{item.projectName}</a>
				— {item.makerName} ({item.kind}, {item.shipType}, stage: {item.stage})
				{#if item.priorityForYou}<strong>[priority]</strong>{/if}
				{#if item.flagCount > 0}<span>[{item.flagCount} flag(s)]</span>{/if}
			</li>
		{/each}
	</ul>
</main>
