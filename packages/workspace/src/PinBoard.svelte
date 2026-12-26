<script lang="ts">
	import ArrowUpRight from 'phosphor-svelte/lib/ArrowUpRight';
	import ClockCounterClockwise from 'phosphor-svelte/lib/ClockCounterClockwise';
	import Code from 'phosphor-svelte/lib/Code';
	import Cpu from 'phosphor-svelte/lib/Cpu';
	import FileText from 'phosphor-svelte/lib/FileText';
	import GitDiff from 'phosphor-svelte/lib/GitDiff';
	import NotePencil from 'phosphor-svelte/lib/NotePencil';
	import Table from 'phosphor-svelte/lib/Table';
	import Trash from 'phosphor-svelte/lib/Trash';
	import HackClubIcon from './HackClubIcon.svelte';

	export type PinTag = 'must_fix' | 'question' | 'praise' | 'fraud_check';

	export interface ReviewPin {
		id: string;
		sourceTab: string;
		quote: string;
		note: string;
		tag: PinTag;
		createdAt: string;
	}

	let {
		pins,
		textureUrl = '',
		editingPinId = null,
		wide = false,
		enterBehavior = 'save',
		onRemove,
		onUpdateNote,
		onEndEdit,
		onJump
	}: {
		pins: ReviewPin[];
		textureUrl?: string;
		editingPinId?: string | null;
		wide?: boolean;
		enterBehavior?: 'save' | 'newline';
		onRemove: (id: string) => void;
		onUpdateNote: (id: string, note: string) => void;
		onEndEdit?: () => void;
		onJump: (sourceTab: string, quote: string) => void;
	} = $props();

	function safeTextureUrl(raw: string): string {
		const trimmed = (raw ?? '').trim();
		if (!trimmed) return '';
		if (/['"()\\;\s]/.test(trimmed)) return '';
		if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
			return trimmed;
		}
		try {
			const u = new URL(trimmed);
			if (u.protocol === 'http:' || u.protocol === 'https:') return trimmed;
		} catch {}
		return '';
	}

	let validTextureUrl = $derived(safeTextureUrl(textureUrl));
	let localEditId = $state<string | null>(null);
	let dismissedPropEditId = $state<string | null>(null);
	let activeEditId = $derived(
		localEditId ?? (editingPinId && editingPinId !== dismissedPropEditId ? editingPinId : null)
	);

	function autoFocus(node: HTMLTextAreaElement) {
		requestAnimationFrame(() => {
			node.focus();
			const end = node.value.length;
			node.setSelectionRange(end, end);
		});
	}

	function beginEdit(id: string) {
		window.getSelection()?.removeAllRanges();
		localEditId = id;
	}

	function finishEdit() {
		window.getSelection()?.removeAllRanges();
		if (editingPinId) dismissedPropEditId = editingPinId;
		localEditId = null;
		onEndEdit?.();
	}
</script>

<!-- Corkboard texture (swappable via textureUrl prop) with green felt fallback -->
<div
	class="felt-board"
	class:has-texture={Boolean(validTextureUrl)}
	class:is-wide={wide}
	style={validTextureUrl ? `--custom-felt: url('${validTextureUrl}')` : ''}
>
	{#if pins.length === 0}
		<div class="empty-note">
			<div class="pushpin neutral"></div>
			<div class="empty-icon">
				<HackClubIcon glyph="pin" size={16} />
			</div>
			<p class="empty-title">Pinboard is clear</p>
			<p class="empty-sub">Highlight any text on the left and click <strong>Pin</strong> to keep a note here.</p>
		</div>
	{:else}
		<div class="pin-stack">
			{#each pins as pin (pin.id)}
				<article class="pin-card t-pop">
					<div class="pushpin neutral" aria-hidden="true"></div>
					<header class="card-head">
						<span class="src-chip">
							{#if pin.sourceTab === 'hardware'}
								<Cpu size={12} weight="duotone" />
							{:else if pin.sourceTab === 'code'}
								<Code size={12} weight="duotone" />
							{:else if pin.sourceTab === 'diff'}
								<GitDiff size={12} weight="duotone" />
							{:else if pin.sourceTab === 'bom'}
								<Table size={12} weight="duotone" />
							{:else if pin.sourceTab === 'history'}
								<ClockCounterClockwise size={12} weight="duotone" />
							{:else}
								<FileText size={12} weight="duotone" />
							{/if}
							<span>{pin.sourceTab}</span>
						</span>
						<button
							type="button"
							class="del-btn t-press-icon"
							onclick={() => onRemove(pin.id)}
							aria-label="Remove pin"
							title="Remove pin"
						>
							<Trash size={13} weight="regular" />
						</button>
					</header>

					<button
						type="button"
						class="snippet-link t-press"
						onclick={() => onJump(pin.sourceTab, pin.quote)}
						title="Jump to highlighted text in {pin.sourceTab}"
					>
						<span class="snippet-text">{pin.quote}</span>
						<ArrowUpRight size={13} weight="bold" class="snippet-ico" />
					</button>

					{#if activeEditId === pin.id}
						<textarea
							use:autoFocus
							rows="2"
							placeholder={enterBehavior === 'newline'
								? 'Add a note… (Enter for new line, Ctrl/Cmd+Enter to save)'
								: 'Add a note… (Enter to save, Shift+Enter for new line)'}
							value={pin.note}
							oninput={(e) => onUpdateNote(pin.id, (e.currentTarget as HTMLTextAreaElement).value)}
							onkeydown={(e) => {
								if (
									(enterBehavior === 'save' && e.key === 'Enter' && !e.shiftKey) ||
									(enterBehavior === 'newline' && e.key === 'Enter' && (e.metaKey || e.ctrlKey))
								) {
									e.preventDefault();
									finishEdit();
								} else if (e.key === 'Escape') {
									e.preventDefault();
									finishEdit();
								}
							}}
							onblur={finishEdit}
						></textarea>
					{:else if pin.note.trim()}
						<button
							type="button"
							class="note-display"
							onpointerdown={(e) => e.preventDefault()}
							onclick={() => beginEdit(pin.id)}
							title="Click to edit note"
						>
							<NotePencil size={13} weight="regular" class="note-ico" />
							<span class="note-body">{pin.note}</span>
						</button>
					{:else}
						<button
							type="button"
							class="note-empty"
							onpointerdown={(e) => e.preventDefault()}
							onclick={() => beginEdit(pin.id)}
						>
							<NotePencil size={13} weight="regular" class="note-ico" />
							<span>Add a note…</span>
						</button>
					{/if}
				</article>
			{/each}
		</div>
	{/if}
</div>

<style>
	/* Tactile crisp pressed-corkboard surface (multi-layer Retina-sharp procedural SVG, zero stretching) */
	.felt-board {
		position: relative;
		flex: 1;
		min-height: 0;
		height: 100%;
		overflow-y: auto;
		padding: 14px 12px 20px;
		border-radius: var(--r-card);
		display: flex;
		flex-direction: column;
		gap: 12px;
		background-color: #c89462;
		background-image:
			radial-gradient(ellipse at 35% 20%, rgba(255, 244, 226, 0.14), transparent 62%),
			radial-gradient(ellipse at 70% 85%, rgba(82, 44, 16, 0.22), transparent 68%),
			url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='c1'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.42' numOctaves='3' seed='4' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.56  0 0 0 0 0.34  0 0 0 0 0.16  0 0 0 0.42 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23c1)'/%3E%3C/svg%3E"),
			url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='c2'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.95' numOctaves='3' seed='11' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.96  0 0 0 0 0.84  0 0 0 0 0.68  0 0 0 0.34 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23c2)'/%3E%3C/svg%3E"),
			url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='c3'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.65' numOctaves='2' seed='23' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0 0 0 0 0.24  0 0 0 0 0.13  0 0 0 0 0.05  0 0 0 1.4 -0.78'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23c3)'/%3E%3C/svg%3E");
		background-size: 100% 100%, 100% 100%, 220px 220px, 160px 160px, 140px 140px;
		border: 1px solid rgba(110, 74, 42, 0.42);
		box-shadow:
			inset 0 2px 10px rgba(58, 34, 14, 0.24),
			inset 0 0 0 1px rgba(255, 245, 230, 0.18);
	}
	:global([data-theme='dark']) .felt-board {
		background-color: #4f3723;
		border-color: rgba(180, 130, 82, 0.26);
		box-shadow:
			inset 0 2px 12px rgba(0, 0, 0, 0.52),
			inset 0 0 0 1px rgba(255, 235, 210, 0.06);
	}
	.felt-board.has-texture {
		background-color: #df8f5a;
		background-image:
			radial-gradient(ellipse at 50% 40%, rgba(255, 244, 226, 0.08), rgba(92, 46, 16, 0.18) 100%),
			var(--custom-felt);
		background-size: 100% 100%, 300px 300px;
		background-repeat: no-repeat, repeat;
		background-position: center, top left;
		border: 1px solid rgba(130, 74, 34, 0.38);
		box-shadow:
			inset 0 2px 10px rgba(72, 36, 12, 0.22),
			inset 0 0 0 1px rgba(255, 242, 224, 0.18);
	}
	:global([data-theme='dark']) .felt-board.has-texture {
		background-image:
			linear-gradient(rgba(28, 17, 10, 0.44), rgba(28, 17, 10, 0.54)),
			var(--custom-felt);
		background-size: 100% 100%, 300px 300px;
		background-repeat: no-repeat, repeat;
		border-color: rgba(190, 126, 72, 0.28);
		box-shadow:
			inset 0 2px 12px rgba(0, 0, 0, 0.55),
			inset 0 0 0 1px rgba(255, 232, 206, 0.06);
	}

	.pin-stack {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding-top: 6px;
	}
	.felt-board.is-wide {
		padding: 20px;
		border-radius: 0;
		border: none;
	}
	.felt-board.is-wide .pin-stack {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		gap: 18px;
		align-items: start;
		max-width: 1120px;
		margin: 0 auto;
	}
	.felt-board.is-wide .empty-note {
		max-width: 340px;
		margin: 56px auto 0;
	}

	/* Clean rounded card matching URTK's design system while sitting on the green felt */
	.pin-card {
		position: relative;
		background: var(--color-surface);
		color: var(--color-fg);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--r-card);
		padding: 13px 11px 10px;
		display: flex;
		flex-direction: column;
		gap: 8px;
		box-shadow:
			0 6px 14px rgba(7, 18, 12, 0.32),
			0 1px 2px rgba(7, 18, 12, 0.22);
	}

	/* Tactile 3D pushpin */
	.pushpin {
		position: absolute;
		top: -6px;
		left: 50%;
		transform: translateX(-50%);
		width: 12px;
		height: 12px;
		border-radius: 50%;
		background: radial-gradient(circle at 35% 30%, #f5f5f5, #9ca3af 65%, #4b5563);
		box-shadow:
			0 2px 3px rgba(0, 0, 0, 0.45),
			inset 0 1px 1px rgba(255, 255, 255, 0.7);
	}

	.card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
	}
	.src-chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-family: var(--font-display);
		font-size: 11px;
		font-weight: 700;
		text-transform: capitalize;
		padding: 2px 8px;
		border-radius: var(--r-pill);
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg-2);
	}
	.src-chip :global(svg) {
		color: var(--color-fg-muted);
		flex-shrink: 0;
	}
	.del-btn {
		border: 0;
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
		width: 24px;
		height: 24px;
		border-radius: 6px;
		display: grid;
		place-items: center;
		transition:
			color 140ms var(--ease-smooth),
			background-color 140ms var(--ease-smooth);
	}
	.del-btn:hover {
		color: var(--color-danger);
		background: var(--color-danger-soft);
	}

	/* Compact clickable snippet preview */
	.snippet-link {
		width: 100%;
		display: flex;
		align-items: flex-start;
		gap: 7px;
		padding: 7px 9px;
		border: 1px solid var(--color-border);
		border-radius: var(--r-control);
		background: var(--color-tray);
		color: var(--color-fg-2);
		text-align: left;
		cursor: pointer;
		transition:
			background-color 140ms var(--ease-smooth),
			border-color 140ms var(--ease-smooth);
	}
	.snippet-link:hover {
		background: var(--color-surface-hover);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}
	.snippet-text {
		flex: 1;
		min-width: 0;
		font-family: var(--font-sans);
		font-size: 12px;
		line-height: 1.4;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		word-break: break-word;
	}
	.snippet-link :global(.snippet-ico) {
		flex-shrink: 0;
		margin-top: 2px;
		color: var(--color-fg-muted);
	}

	.note-display,
	.note-empty {
		width: 100%;
		border: 0;
		background: transparent;
		display: flex;
		align-items: flex-start;
		gap: 6px;
		text-align: left;
		padding: 4px 5px;
		border-radius: 6px;
		font-family: var(--font-sans);
		font-size: 12.5px;
		line-height: 1.42;
		cursor: text;
		user-select: none;
		transition: background-color 140ms var(--ease-smooth);
	}
	.note-display :global(.note-ico),
	.note-empty :global(.note-ico) {
		flex-shrink: 0;
		margin-top: 2px;
		color: var(--color-fg-muted);
	}
	.note-display {
		color: var(--color-fg);
	}
	.note-body {
		flex: 1;
		min-width: 0;
		white-space: pre-wrap;
		word-break: break-word;
	}
	.note-display:hover,
	.note-empty:hover {
		background: var(--color-tray);
	}
	.note-empty {
		color: var(--color-fg-faint);
		font-style: italic;
	}
	.note-empty:hover {
		color: var(--color-fg-muted);
	}

	textarea {
		width: 100%;
		border: 1px solid var(--color-fg);
		border-radius: var(--r-control);
		padding: 7px 9px;
		background: var(--color-bg);
		color: var(--color-fg);
		font-family: var(--font-sans);
		font-size: 12.5px;
		line-height: 1.4;
		resize: vertical;
		outline: none;
	}
	textarea::placeholder {
		color: var(--color-fg-faint);
	}

	.empty-note {
		position: relative;
		margin-top: 6px;
		background: var(--color-surface);
		color: var(--color-fg);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--r-card);
		padding: 22px 14px 18px;
		text-align: center;
		box-shadow: 0 6px 16px rgba(7, 18, 12, 0.3);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
	}
	.empty-icon {
		width: 34px;
		height: 34px;
		border-radius: 10px;
		background: var(--color-tray);
		border: 1px solid var(--color-border);
		color: var(--color-fg-muted);
		display: grid;
		place-items: center;
		margin-bottom: 2px;
	}
	.empty-title {
		margin: 0;
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 700;
	}
	.empty-sub {
		margin: 0;
		font-size: 12px;
		line-height: 1.45;
		color: var(--color-fg-muted);
	}
	.empty-sub strong {
		color: var(--color-fg);
		font-weight: 600;
	}
</style>
