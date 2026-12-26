<script lang="ts">
	import { onDestroy } from 'svelte';
	import { createElement, type ComponentType } from 'react';
	import { createRoot, type Root } from 'react-dom/client';

	let {
		component,
		props = {}
	}: {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		component: ComponentType<any>;
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		props?: Record<string, any>;
	} = $props();

	let hostEl = $state<HTMLDivElement | null>(null);
	let root: Root | null = null;

	$effect(() => {
		if (!hostEl) return;
		if (!root) {
			root = createRoot(hostEl);
		}
		root.render(createElement(component, props));
	});

	onDestroy(() => {
		root?.unmount();
		root = null;
	});
</script>

<div bind:this={hostEl} class="react-mount"></div>

<style>
	.react-mount {
		width: 100%;
		display: flex;
		justify-content: center;
	}
</style>
