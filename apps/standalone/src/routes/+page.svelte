<script lang="ts">
	import { ReviewWorkspace } from '@urtk/workspace';
	import { createMockAdapter } from '$lib/mock-adapter';

	const adapter = createMockAdapter();
</script>

<ReviewWorkspace {adapter} />
