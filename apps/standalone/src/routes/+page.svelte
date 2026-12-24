<script lang="ts">
	import { ReviewWorkspace } from '@urtk/workspace';
	import { createHttpAdapter } from '$lib/http-adapter';

	const adapter = createHttpAdapter();
</script>

<ReviewWorkspace {adapter} />
