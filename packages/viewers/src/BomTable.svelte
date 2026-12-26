<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import type { BomItem } from '@urtk/types';
	import {
		ArrowSquareOut,
		Check,
		Code,
		Copy,
		Cpu,
		CurrencyDollar,
		Eye,
		Hash,
		MagnifyingGlass,
		Package,
		Receipt,
		SlidersHorizontal,
		Stack,
		Storefront,
		Warning,
		X
	} from 'phosphor-svelte';
	import { parseBomCsv, type BomColumnMap, type BomField, type ParsedBomItem } from './bom-parser';

	let {
		items,
		declaredTotal,
		rawCsv,
		sourceUrl
	}: {
		items: BomItem[];
		declaredTotal?: number;
		rawCsv?: string;
		sourceUrl?: string;
	} = $props();

	let manualOverrides = $state<BomColumnMap>({});
	let mapperOpen = $state(false);
	let showRaw = $state(false);

	let parsed = $derived(rawCsv !== undefined ? parseBomCsv(rawCsv, manualOverrides) : null);
	let displayItems = $derived<ParsedBomItem[]>(parsed ? parsed.items : items);

	function safeHttpUrl(raw?: string): string | null {
		if (!raw) return null;
		try {
			const u = new URL(raw.trim());
			return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
		} catch {
			return null;
		}
	}

	let lastAutoMappedCsv: string | undefined = undefined;
	$effect(() => {
		const currentCsv = rawCsv;
		if (currentCsv === lastAutoMappedCsv) return;
		lastAutoMappedCsv = currentCsv;
		if (currentCsv !== undefined) {
			const autoParsed = parseBomCsv(currentCsv);
			if (autoParsed.confidence === 'low' || autoParsed.broken) {
				mapperOpen = true;
			}
		}
	});

	let computedTotal = $derived(
		displayItems.reduce((sum, item) => sum + (item.unitPrice ?? 0) * item.quantity, 0)
	);
	let delta = $derived(declaredTotal !== undefined ? computedTotal - declaredTotal : 0);

	let copiedKey = $state<string | null>(null);
	let previewItem = $state<{ title: string; url: string; previewUrl: string } | null>(null);
	let previewLoaded = $state(false);
	let previewFailed = $state(false);
	let refreshTimer: ReturnType<typeof setTimeout> | null = null;
	let refreshedBlobUrl: string | null = null;
	let reachability = $state<Record<string, 'checking' | 'ok' | 'bad'>>({});

	const MAP_FIELDS: Array<{ field: BomField; label: string }> = [
		{ field: 'ref', label: 'LCSC / Ref' },
		{ field: 'mpn', label: 'MPN' },
		{ field: 'part', label: 'Part name' },
		{ field: 'description', label: 'Description' },
		{ field: 'quantity', label: 'Qty' },
		{ field: 'unitPrice', label: 'Unit price' },
		{ field: 'subtotal', label: 'Subtotal' },
		{ field: 'supplier', label: 'Supplier' },
		{ field: 'url', label: 'URL' }
	];

	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return {
			destroy() {
				node.remove();
			}
		};
	}

	function resolveLink(item: ParsedBomItem): { url: string; isSearch: boolean } | null {
		if (item.url && /^https?:\/\//i.test(item.url)) {
			return { url: item.url, isSearch: item.linkKind === 'search' };
		}
		const ref = item.ref?.trim();
		if (ref && /^C\d{4,}$/i.test(ref)) {
			return {
				url: `https://www.lcsc.com/product-detail/${encodeURIComponent(ref.toUpperCase())}.html`,
				isSearch: false
			};
		}
		if (ref && ref.length >= 3) {
			return {
				url: `https://www.lcsc.com/search?q=${encodeURIComponent(ref)}`,
				isSearch: true
			};
		}
		return null;
	}

	$effect(() => {
		const urls = [
			...new Set(
				displayItems
					.map((i) => resolveLink(i))
					.filter((l): l is { url: string; isSearch: boolean } => Boolean(l && !l.isSearch))
					.map((l) => l.url)
			)
		];
		const controller = new AbortController();
		const toFetch = untrack(() => urls.filter((u) => !reachability[u]));
		for (const u of toFetch) {
			reachability[u] = 'checking';
			fetch(`/api/bom-check?url=${encodeURIComponent(u)}`, { signal: controller.signal })
				.then((r) => (r.ok ? r.json() : { reachable: false }))
				.then((d: { reachable?: boolean }) => {
					if (!controller.signal.aborted) {
						reachability[u] = d.reachable ? 'ok' : 'bad';
					}
				})
				.catch(() => {
					if (!controller.signal.aborted) {
						reachability[u] = 'bad';
					}
				});
		}
		return () => controller.abort();
	});

	onDestroy(() => {
		clearRefreshState();
	});

	async function copyRef(key: string, text: string) {
		try {
			await navigator.clipboard.writeText(text);
			copiedKey = key;
			setTimeout(() => {
				if (copiedKey === key) copiedKey = null;
			}, 1200);
		} catch {}
	}

	function clearRefreshState() {
		if (refreshTimer) {
			clearTimeout(refreshTimer);
			refreshTimer = null;
		}
		if (refreshedBlobUrl) {
			URL.revokeObjectURL(refreshedBlobUrl);
			refreshedBlobUrl = null;
		}
	}

	function scheduleLiveRefresh(targetUrl: string, attempt = 0) {
		if (refreshTimer) clearTimeout(refreshTimer);
		const delay = attempt === 0 ? 1500 : 2500;
		refreshTimer = setTimeout(async () => {
			if (!previewItem || previewItem.url !== targetUrl) return;
			try {
				const res = await fetch(`/api/bom-preview?url=${encodeURIComponent(targetUrl)}&refresh=1&t=${Date.now()}`);
				if (!res.ok || res.status === 204) return;
				const blob = await res.blob();
				if (!previewItem || previewItem.url !== targetUrl || blob.size < 256) return;
				const nextUrl = URL.createObjectURL(blob);
				if (refreshedBlobUrl) URL.revokeObjectURL(refreshedBlobUrl);
				refreshedBlobUrl = nextUrl;
				previewItem = { ...previewItem, previewUrl: nextUrl };
				if (attempt === 0) scheduleLiveRefresh(targetUrl, 1);
			} catch {}
		}, delay);
	}

	function openPreview(item: ParsedBomItem, targetUrl: string) {
		clearRefreshState();
		previewLoaded = false;
		previewFailed = false;
		previewItem = {
			title: item.part,
			url: targetUrl,
			previewUrl: `/api/bom-preview?url=${encodeURIComponent(targetUrl)}`
		};
	}

	function closePreview() {
		clearRefreshState();
		previewItem = null;
	}

	function formatUnitPrice(price?: number): string {
		if (price === undefined) return '—';
		if (price > 0 && price < 0.01) {
			return `$${price.toFixed(4).replace(/0+$/, '')}`;
		}
		return `$${price.toFixed(2)}`;
	}

	function setFieldColumn(field: BomField, rawVal: string) {
		manualOverrides = {
			...manualOverrides,
			[field]: rawVal === '' ? null : Number.parseInt(rawVal, 10)
		};
	}

	let hasAnyLink = $derived(displayItems.some((i) => resolveLink(i) !== null));
	let hasManualOverrides = $derived(Object.keys(manualOverrides).length > 0);
	let safeSourceUrl = $derived(safeHttpUrl(sourceUrl));

	function handleWindowKey(e: KeyboardEvent) {
		if (e.key === 'Escape' && previewItem) {
			e.preventDefault();
			closePreview();
		}
	}
</script>

<svelte:window onkeydown={handleWindowKey} />

<div class="tray">
	<header class="tray-head">
		<div class="head-left">
			<span class="head-icon" aria-hidden="true">
				<Package size={14} weight="duotone" />
			</span>
			<span class="head-title">Bill of Materials</span>
			<span class="head-count num">{displayItems.length}</span>
			{#if parsed && parsed.headers.length > 0}
				<button
					type="button"
					class="head-btn"
					class:active={mapperOpen}
					onclick={() => (mapperOpen = !mapperOpen)}
					title="Manually map CSV columns"
				>
					<SlidersHorizontal size={12} weight="bold" />
					<span>Map columns</span>
				</button>
			{/if}
			{#if rawCsv !== undefined}
				<button
					type="button"
					class="head-btn"
					class:active={showRaw}
					onclick={() => (showRaw = !showRaw)}
					title="Toggle raw CSV view"
				>
					<Code size={12} weight="bold" />
					<span>Raw CSV</span>
				</button>
			{/if}
		</div>
		<div class="totals num">
			<span>Computed <strong>${computedTotal.toFixed(2)}</strong></span>
			{#if declaredTotal !== undefined}
				<span class="sep">·</span>
				<span>Declared <strong>${declaredTotal.toFixed(2)}</strong></span>
				<span class="badge" class:ok={Math.abs(delta) <= 1} class:warn={Math.abs(delta) > 1}>
					{delta >= 0 ? '+' : ''}${delta.toFixed(2)}
				</span>
			{/if}
		</div>
	</header>

	{#if parsed && (parsed.broken || parsed.warnings.length > 0)}
		<div class="bom-notice" class:is-broken={parsed.broken}>
			<Warning size={13} weight="fill" />
			<div class="bom-notice-text">
				{#if parsed.broken}
					<strong>BOM.csv looks malformed.</strong>
				{/if}
				<span>{parsed.warnings.join(' · ')}</span>
				{#if safeSourceUrl}
					<a href={safeSourceUrl} target="_blank" rel="noreferrer noopener">Open source ↗</a>
				{/if}
			</div>
		</div>
	{/if}

	{#if parsed && mapperOpen && parsed.headers.length > 0}
		<div class="bom-mapper">
			<div class="bom-mapper-head">
				<span>Manually match each BOM field to a column in your CSV</span>
				{#if hasManualOverrides}
					<button type="button" class="reset-btn" onclick={() => (manualOverrides = {})}>
						Reset auto-detect
					</button>
				{/if}
			</div>
			<div class="bom-mapper-grid">
				{#each MAP_FIELDS as { field, label } (field)}
					{@const val = parsed.mapping[field]}
					<label class="map-item">
						<span>{label}</span>
						<select
							value={val === null ? '' : String(val)}
							onchange={(e) => setFieldColumn(field, (e.currentTarget as HTMLSelectElement).value)}
						>
							<option value="">None</option>
							{#each parsed.headers as h, hi (hi)}
								<option value={String(hi)}>{h}</option>
							{/each}
						</select>
					</label>
				{/each}
			</div>
		</div>
	{/if}

	<div class="inner">
		{#if showRaw && rawCsv !== undefined}
			<pre class="raw-csv">{rawCsv || '(empty file)'}</pre>
		{:else if displayItems.length === 0}
			<div class="empty">
				{parsed?.broken ? 'No valid rows could be parsed. Toggle Raw CSV above to inspect the file.' : 'No BOM items parsed for this ship.'}
			</div>
		{:else}
			<div class="table-scroll">
				<table>
					<thead>
						<tr>
							<th><span class="th-in"><Hash size={12} weight="bold" />Ref</span></th>
							<th><span class="th-in"><Cpu size={12} weight="regular" />Part</span></th>
							<th class="r"><span class="th-in r"><Stack size={12} weight="regular" />Qty</span></th>
							<th class="r"><span class="th-in r"><CurrencyDollar size={12} weight="regular" />Unit</span></th>
							<th class="r"><span class="th-in r"><Receipt size={12} weight="regular" />Subtotal</span></th>
							<th><span class="th-in"><Storefront size={12} weight="regular" />Supplier</span></th>
							{#if hasAnyLink}
								<th class="r"><span class="th-in r"><Eye size={12} weight="regular" />Preview</span></th>
							{/if}
						</tr>
					</thead>
					<tbody>
						{#each displayItems as item, idx (idx)}
							{@const linkInfo = resolveLink(item)}
							{@const refText = item.ref ?? ''}
							{@const key = `${idx}:${refText}`}
							<tr>
								<td>
									{#if refText}
										<button
											type="button"
											class="ref-pill mono"
											class:copied={copiedKey === key}
											onclick={() => copyRef(key, refText)}
											title="Copy reference code"
										>
											<span>{copiedKey === key ? 'Copied' : refText}</span>
											{#if copiedKey === key}
												<Check size={11} weight="bold" />
											{:else}
												<Copy size={11} weight="regular" />
											{/if}
										</button>
									{:else}
										<span class="muted">—</span>
									{/if}
								</td>
								<td>
									<div class="part">{item.part}</div>
									{#if item.description}<div class="desc">{item.description}</div>{/if}
								</td>
								<td class="r num muted">{item.quantity}</td>
								<td class="r num muted">{formatUnitPrice(item.unitPrice)}</td>
								<td class="r num strong">
									{item.unitPrice !== undefined ? `$${(item.unitPrice * item.quantity).toFixed(2)}` : '—'}
								</td>
								<td>
									{#if linkInfo}
										{@const reach = linkInfo.isSearch ? undefined : reachability[linkInfo.url]}
										<a
											class="supplier-link"
											href={linkInfo.url}
											target="_blank"
											rel="noreferrer noopener"
											title={linkInfo.isSearch
												? 'Search by MPN on LCSC'
												: reach === 'ok'
													? 'Link reachable'
													: reach === 'bad'
														? 'Link unreachable'
														: 'Checking link…'}
										>
											{#if linkInfo.isSearch}
												<MagnifyingGlass size={11} weight="bold" />
											{:else}
												<span
													class="reach-dot"
													class:ok={reach === 'ok'}
													class:bad={reach === 'bad'}
													aria-hidden="true"
												></span>
											{/if}
											<span>{linkInfo.isSearch ? 'Search' : (item.supplier ?? 'Link')}</span>
											<ArrowSquareOut size={12} weight="regular" />
										</a>
									{:else}
										<span class="muted">{item.supplier ?? '—'}</span>
									{/if}
								</td>
								{#if hasAnyLink}
									<td class="r">
										{#if linkInfo}
											<button
												type="button"
												class="preview-btn"
												onclick={() => openPreview(item, linkInfo.url)}
												title="Capture sandboxed page preview"
											>
												<Eye size={13} weight="regular" />
												<span>Preview</span>
											</button>
										{:else}
											<span class="muted">—</span>
										{/if}
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</div>

{#if previewItem}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="bom-modal-backdrop" use:portal onclick={closePreview}>
		<div class="bom-modal" onclick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Supplier page preview" tabindex="-1">
			<header class="bom-modal-head">
				<div class="bom-modal-title">
					<strong>{previewItem.title}</strong>
					<a class="bom-modal-url" href={previewItem.url} target="_blank" rel="noreferrer noopener">
						<span>{previewItem.url}</span>
						<ArrowSquareOut size={12} weight="regular" />
					</a>
				</div>
				<button type="button" class="bom-modal-close" onclick={closePreview} aria-label="Close preview">
					<X size={15} weight="bold" />
				</button>
			</header>
			<div class="bom-modal-body">
				{#if previewFailed}
					<div class="bom-modal-state">
						Couldn't capture a live preview for this link. You can still open it directly above.
					</div>
				{:else}
					{#if !previewLoaded}
						<div class="bom-modal-state">Capturing sandboxed screenshot…</div>
					{/if}
					<img
						class="bom-modal-img"
						class:is-ready={previewLoaded}
						src={previewItem.previewUrl}
						alt="Preview of {previewItem.title}"
						onload={() => {
							const firstLoad = !previewLoaded;
							previewLoaded = true;
							if (firstLoad && previewItem) scheduleLiveRefresh(previewItem.url);
						}}
						onerror={() => (previewFailed = true)}
					/>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.tray {
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		border-radius: var(--r-tray);
		padding: 6px;
	}
	.tray-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 6px 10px 8px;
	}
	.head-left {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 7px;
	}
	.head-icon {
		display: grid;
		place-items: center;
		color: var(--color-fg-muted);
	}
	.head-title {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-fg);
	}
	.head-count {
		font-size: 11px;
		font-weight: 500;
		color: var(--color-fg-muted);
		padding: 1px 6px;
		border-radius: var(--r-pill);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
	}
	.head-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 3px 8px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-fg-muted);
		font-size: 11px;
		font-weight: 500;
		cursor: pointer;
	}
	.head-btn:hover,
	.head-btn.active {
		color: var(--color-fg);
		border-color: var(--color-border-strong);
	}
	.bom-notice {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 2px 6px;
		padding: 7px 10px;
		border-radius: var(--r-control);
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
		font-size: 11.5px;
	}
	.bom-notice.is-broken {
		background: rgba(239, 68, 68, 0.12);
		color: #ef4444;
	}
	.bom-notice-text {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		align-items: center;
	}
	.bom-notice-text a {
		color: inherit;
		text-decoration: underline;
	}
	.bom-mapper {
		margin: 0 2px 6px;
		padding: 10px 12px;
		border-radius: var(--r-card);
		border: 1px solid var(--color-border);
		background: var(--color-surface);
	}
	.bom-mapper-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 8px;
		font-size: 11.5px;
		color: var(--color-fg-muted);
	}
	.reset-btn {
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		color: var(--color-fg-2);
		font-size: 11px;
		padding: 2px 8px;
		border-radius: 6px;
		cursor: pointer;
	}
	.bom-mapper-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
		gap: 8px;
	}
	.map-item {
		display: flex;
		flex-direction: column;
		gap: 3px;
		font-size: 11px;
		color: var(--color-fg-muted);
	}
	.map-item select {
		height: 28px;
		padding: 0 6px;
		border-radius: 6px;
		border: 1px solid var(--color-border-strong);
		background: var(--color-tray);
		color: var(--color-fg);
		font-size: 11.5px;
	}
	.raw-csv {
		margin: 0;
		padding: 12px 14px;
		font-family: var(--font-mono);
		font-size: 11.5px;
		line-height: 1.5;
		color: var(--color-fg-2);
		overflow-x: auto;
		max-height: 460px;
		white-space: pre;
	}
	.totals {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 12px;
		color: var(--color-fg-muted);
	}
	.totals strong {
		color: var(--color-fg);
		font-weight: 600;
	}
	.sep {
		opacity: 0.4;
	}
	.badge {
		padding: 2px 7px;
		border-radius: var(--r-badge);
		font-size: 11px;
		font-weight: 500;
	}
	.badge.ok {
		background: var(--color-ok-soft);
		color: var(--color-ok-text);
	}
	.badge.warn {
		background: var(--color-warn-soft);
		color: var(--color-warn-text);
	}
	.inner {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--r-card);
		overflow: hidden;
	}
	.table-scroll {
		overflow-x: auto;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 12.5px;
	}
	th,
	td {
		padding: 10px 12px;
		border-bottom: 1px solid var(--color-border);
		text-align: left;
		vertical-align: middle;
	}
	tbody tr:last-child td {
		border-bottom: 0;
	}
	tbody tr:hover {
		background: var(--color-surface-2);
	}
	th {
		font-size: 11px;
		font-weight: 500;
		color: var(--color-fg-muted);
		background: var(--color-surface);
	}
	.th-in {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.th-in.r {
		justify-content: flex-end;
	}
	.r {
		text-align: right;
	}
	.mono {
		font-family: var(--font-mono);
		font-size: 11.5px;
	}
	.muted {
		color: var(--color-fg-muted);
	}
	.strong {
		font-weight: 600;
		color: var(--color-fg);
	}
	.ref-pill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 7px;
		border-radius: 6px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		color: var(--color-fg-2);
		cursor: pointer;
		transition: border-color 120ms ease, color 120ms ease, background 120ms ease;
	}
	.ref-pill:hover {
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.ref-pill.copied {
		color: var(--color-ok-text);
		border-color: color-mix(in srgb, var(--color-ok-dot) 45%, transparent);
		background: var(--color-ok-soft);
	}
	.part {
		font-weight: 500;
		color: var(--color-fg);
	}
	.desc {
		color: var(--color-fg-faint);
		font-size: 11px;
	}
	.supplier-link {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--color-fg);
		text-decoration: none;
		padding: 3px 8px;
		border-radius: 6px;
		border: 1px solid var(--color-border);
		background: var(--color-surface);
		font-size: 12px;
		transition: background 120ms ease, border-color 120ms ease;
	}
	.supplier-link:hover {
		background: var(--color-tray);
		border-color: var(--color-border-strong);
	}
	.reach-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--color-border-strong);
		flex-shrink: 0;
	}
	.reach-dot.ok {
		background: var(--color-ok-dot);
	}
	.reach-dot.bad {
		background: var(--color-danger-dot, #ef4444);
	}
	.preview-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 9px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		color: var(--color-fg-2);
		font-size: 11.5px;
		font-weight: 500;
		cursor: pointer;
		transition: background 120ms ease, color 120ms ease;
	}
	.preview-btn:hover {
		background: var(--color-tray);
		color: var(--color-fg);
	}
	.empty {
		padding: 18px 14px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}

	.bom-modal-backdrop {
		position: fixed;
		inset: 0;
		z-index: 90;
		background: rgba(0, 0, 0, 0.72);
		backdrop-filter: blur(6px);
		display: grid;
		place-items: center;
		padding: 24px;
	}
	.bom-modal {
		width: min(980px, calc(100vw - 48px));
		max-height: calc(100dvh - 48px);
		background: var(--color-surface);
		border: 1px solid var(--color-border-strong);
		border-radius: 14px;
		overflow: hidden;
		display: flex;
		flex-direction: column;
		box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
	}
	.bom-modal-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px 14px;
		border-bottom: 1px solid var(--color-border);
	}
	.bom-modal-title {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.bom-modal-title strong {
		font-size: 13px;
		color: var(--color-fg);
	}
	.bom-modal-url {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 11px;
		color: var(--color-fg-muted);
		text-decoration: none;
		max-width: 680px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.bom-modal-url:hover {
		color: var(--color-fg);
	}
	.bom-modal-close {
		width: 28px;
		height: 28px;
		border-radius: 8px;
		border: 1px solid var(--color-border);
		background: var(--color-tray);
		color: var(--color-fg-2);
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.bom-modal-close:hover {
		color: var(--color-fg);
	}
	.bom-modal-body {
		position: relative;
		background: var(--color-tray);
		min-height: 260px;
		display: grid;
		place-items: center;
		overflow: auto;
	}
	.bom-modal-state {
		padding: 28px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
	.bom-modal-img {
		display: none;
		width: 100%;
		height: auto;
		max-height: calc(100dvh - 140px);
		object-fit: contain;
	}
	.bom-modal-img.is-ready {
		display: block;
	}
</style>
