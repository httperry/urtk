<script lang="ts">
	import { onMount } from 'svelte';
	import { formatShortcutDisplay, loadPreferences } from '$lib/preferences';

	let label = $state('⌘⇧K');

	function syncLabel() {
		const raw = loadPreferences().shortcuts.page_search || 'Mod+Shift+K';
		label = formatShortcutDisplay(raw).replace(/\s+/g, '');
	}

	onMount(() => {
		syncLabel();
		window.addEventListener('urtk-preferences-changed', syncLabel);
		return () => window.removeEventListener('urtk-preferences-changed', syncLabel);
	});
</script>

<span class="psk-pill" aria-hidden="true">{label}</span>

<style>
	.psk-pill {
		font-family: var(--font-sans);
		font-size: 10px;
		font-weight: 600;
		color: var(--color-fg-faint);
		background: var(--color-surface-2);
		border: 1px solid var(--color-border);
		border-radius: 5px;
		padding: 1.5px 5px;
		line-height: 1.25;
		white-space: nowrap;
		flex-shrink: 0;
		pointer-events: none;
		user-select: none;
	}
</style>
