<script lang="ts">
	import { ReviewWorkspace } from '@urtk/workspace';
	import { createHttpAdapter } from '$lib/http-adapter';

	let { data } = $props();
	const adapter = createHttpAdapter();
</script>

<ReviewWorkspace
	{adapter}
	initialShipId={data.shipId}
	reviewerName={data.reviewerName}
	reviewerAvatarUrl={data.reviewerAvatarUrl}
/>
