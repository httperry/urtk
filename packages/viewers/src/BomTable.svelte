<script lang="ts">
	import type { BomItem } from '@urtk/types';

	let {
		items,
		declaredTotal
	}: {
		items: BomItem[];
		declaredTotal?: number;
	} = $props();

	let computedTotal = $derived(
		items.reduce((sum, item) => sum + (item.unitPrice ?? 0) * item.quantity, 0)
	);
	let delta = $derived(declaredTotal !== undefined ? computedTotal - declaredTotal : 0);
</script>

<div class="tray">
	<header class="tray-head">
		<span class="mono-label">Bill of Materials · {items.length} items</span>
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

	<div class="inner">
		{#if items.length === 0}
			<div class="empty">No BOM items parsed for this ship.</div>
		{:else}
			<div class="table-scroll">
				<table>
					<thead>
						<tr>
							<th>Ref</th>
							<th>Part</th>
							<th class="r">Qty</th>
							<th class="r">Unit</th>
							<th class="r">Subtotal</th>
							<th>Supplier</th>
							<th>Status</th>
						</tr>
					</thead>
					<tbody>
						{#each items as item, idx (idx)}
							<tr>
								<td class="mono muted">{item.ref ?? '—'}</td>
								<td>
									<div class="part">{item.part}</div>
									{#if item.description}<div class="desc">{item.description}</div>{/if}
								</td>
								<td class="r num muted">{item.quantity}</td>
								<td class="r num muted">{item.unitPrice !== undefined ? `$${item.unitPrice.toFixed(2)}` : '—'}</td>
								<td class="r num strong">
									{item.unitPrice !== undefined ? `$${(item.unitPrice * item.quantity).toFixed(2)}` : '—'}
								</td>
								<td class="muted">
									{#if item.url}
										<a href={item.url} target="_blank" rel="noreferrer">{item.supplier ?? 'Link'} ↗</a>
									{:else}
										{item.supplier ?? '—'}
									{/if}
								</td>
								<td>
									<span class="status-btn">
										<span class="dot" class:ok={item.verified} class:warn={!item.verified}></span>
										{item.verified ? 'Verified' : 'Check'}
									</span>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</div>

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
	.mono-label {
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 500;
		color: var(--color-fg-muted);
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
		font-weight: 500;
		color: var(--color-fg);
	}
	.part {
		font-weight: 500;
		color: var(--color-fg);
	}
	.desc {
		color: var(--color-fg-faint);
		font-size: 11px;
	}
	a {
		color: var(--color-fg);
		text-decoration: underline;
		text-decoration-color: var(--color-border-strong);
		text-underline-offset: 2px;
	}
	/* BoardUI micro-dot status pill */
	.status-btn {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		padding: 3px 9px;
		border-radius: var(--r-pill);
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface);
		box-shadow: var(--shadow-xs);
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-fg-2);
	}
	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
	}
	.dot.ok {
		background: var(--color-ok-dot);
		box-shadow: 0 0 0 3px var(--color-ok-halo);
	}
	.dot.warn {
		background: var(--color-warn-dot);
		box-shadow: 0 0 0 3px var(--color-warn-halo);
	}
	.empty {
		padding: 18px 14px;
		font-size: 12.5px;
		color: var(--color-fg-muted);
	}
</style>
