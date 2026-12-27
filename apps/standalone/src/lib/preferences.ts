export type ThemePreference = 'light' | 'dark' | 'auto';
export type RowDensity = 'comfortable' | 'compact';
export type DonutStylePref = 'Flat' | '3D';
export type PinEnterBehavior = 'save' | 'newline';
export type QueueDefaultSort = 'smart' | 'oldest' | 'returns' | 'newest';
export type CompletedDayOrder = 'newest' | 'oldest';
export type OverviewRangePref = '7' | '14' | '30';

export interface ShortcutBinding {
	id: string;
	group: 'Global' | 'Navigation' | 'Review Tabs' | 'Sidebar Tabs' | 'Decisions';
	label: string;
	description?: string;
	keys: string;
	elevatedOnly?: boolean;
}

export interface UserPreferences {
	theme: ThemePreference;
	reducedMotion: boolean;
	density: RowDensity;
	defaultDonutStyle: DonutStylePref;
	defaultReviewTab: string;
	defaultSidebarTab: string;
	pinboardEnter: PinEnterBehavior;
	compactTimeBar: boolean;
	/** Second pass / POC / Organizer only: bypass 2nd-pass queue when completing a 1st-pass review. */
	skipSecondPassQueue: boolean;
	/** Second pass / POC / Organizer only: show elevated queue controls by default. */
	showElevatedQueueBadges: boolean;
	queuePageSize: 15 | 25 | 50;
	queueDefaultSort: QueueDefaultSort;
	completedDayOrder: CompletedDayOrder;
	overviewDefaultRange: OverviewRangePref;
	/** In-page reviewer spotlight tours dismissed or completed on this device. */
	completedTours: string[];
	shortcuts: Record<string, string>;
}

export const DEFAULT_SHORTCUTS: ShortcutBinding[] = [
	{
		id: 'global_search',
		group: 'Global',
		label: 'Open global search',
		description: 'Open or focus the topbar search tray',
		keys: 'Mod+K'
	},
	{
		id: 'page_search',
		group: 'Global',
		label: 'Focus in-page search',
		description: 'Jump to the search box on Settings, Config, Docs, Queue, or Completed',
		keys: 'Mod+Shift+K'
	},
	{
		id: 'global_escape',
		group: 'Global',
		label: 'Close modal / search / drawer',
		description: 'Dismiss active overlays cleanly',
		keys: 'Escape'
	},
	{
		id: 'global_theme',
		group: 'Global',
		label: 'Cycle theme mode',
		description: 'Cycle through Light, Dark, and Auto theme modes',
		keys: 'Mod+Shift+L'
	},
	{
		id: 'nav_next_ship',
		group: 'Navigation',
		label: 'Next ship in queue',
		description: 'Advance to the next reviewable submission',
		keys: 'Alt+ArrowRight'
	},
	{
		id: 'nav_prev_ship',
		group: 'Navigation',
		label: 'Previous ship in queue',
		description: 'Return to the previous submission',
		keys: 'Alt+ArrowLeft'
	},
	{
		id: 'nav_queue',
		group: 'Navigation',
		label: 'Go to Review Queue',
		keys: 'G Q'
	},
	{
		id: 'nav_completed',
		group: 'Navigation',
		label: 'Go to Completed Reviews',
		keys: 'G C'
	},
	{
		id: 'tab_slot_1',
		group: 'Review Tabs',
		label: 'Bottom tab 1',
		description: 'Leftmost visible tab (matches visual order)',
		keys: '1'
	},
	{
		id: 'tab_slot_2',
		group: 'Review Tabs',
		label: 'Bottom tab 2',
		keys: '2'
	},
	{
		id: 'tab_slot_3',
		group: 'Review Tabs',
		label: 'Bottom tab 3',
		keys: '3'
	},
	{
		id: 'tab_slot_4',
		group: 'Review Tabs',
		label: 'Bottom tab 4',
		keys: '4'
	},
	{
		id: 'tab_slot_5',
		group: 'Review Tabs',
		label: 'Bottom tab 5',
		keys: '5'
	},
	{
		id: 'tab_slot_6',
		group: 'Review Tabs',
		label: 'Bottom tab 6',
		keys: '6'
	},
	{
		id: 'tab_slot_7',
		group: 'Review Tabs',
		label: 'Bottom tab 7',
		keys: '7'
	},
	{
		id: 'side_decision',
		group: 'Sidebar Tabs',
		label: 'Toggle Decision panel',
		keys: 'D'
	},
	{
		id: 'side_pinboard',
		group: 'Sidebar Tabs',
		label: 'Toggle Pinboard panel',
		keys: 'P'
	},
	{
		id: 'side_checks',
		group: 'Sidebar Tabs',
		label: 'Toggle Checks & Flags panel',
		keys: 'F'
	},
	{
		id: 'side_checklist',
		group: 'Sidebar Tabs',
		label: 'Toggle Checklist panel',
		keys: 'C'
	},
	{
		id: 'side_reviews',
		group: 'Sidebar Tabs',
		label: 'Toggle Past Reviews panel',
		keys: 'H'
	},
	{
		id: 'decision_approve',
		group: 'Decisions',
		label: 'Approve ship',
		description: 'Focus the Approve button in Decision sidebar',
		keys: 'Mod+Alt+Enter'
	},
	{
		id: 'decision_return',
		group: 'Decisions',
		label: 'Return for changes',
		description: 'Open Return for changes modal',
		keys: 'Mod+Alt+Backspace'
	},
	{
		id: 'decision_reject',
		group: 'Decisions',
		label: 'Reject ship',
		description: 'Open Reject confirmation modal',
		keys: 'Mod+Alt+R'
	},
	{
		id: 'decision_return_first_pass',
		group: 'Decisions',
		label: 'Return to 1st pass',
		description: 'Send a 2nd-pass ship back to the 1st-pass queue',
		keys: 'Mod+Alt+Shift+Backspace',
		elevatedOnly: true
	}
];

export const DEFAULT_SHORTCUT_MAP: Record<string, string> = Object.fromEntries(
	DEFAULT_SHORTCUTS.map((s) => [s.id, s.keys])
);

export const DEFAULT_PREFERENCES: UserPreferences = {
	theme: 'auto',
	reducedMotion: false,
	density: 'comfortable',
	defaultDonutStyle: 'Flat',
	defaultReviewTab: 'overview',
	defaultSidebarTab: 'decision',
	pinboardEnter: 'save',
	compactTimeBar: true,
	skipSecondPassQueue: false,
	showElevatedQueueBadges: true,
	queuePageSize: 25,
	queueDefaultSort: 'smart',
	completedDayOrder: 'newest',
	overviewDefaultRange: '30',
	completedTours: [],
	shortcuts: { ...DEFAULT_SHORTCUT_MAP }
};

export const PREFS_STORAGE_KEY = 'urtk-preferences';
export const THEME_STORAGE_KEY = 'urtk-theme';

export function resolveEffectiveTheme(pref: ThemePreference): 'light' | 'dark' {
	if (pref === 'light' || pref === 'dark') return pref;
	if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
		return 'dark';
	}
	return 'light';
}

export function applyThemePreference(pref: ThemePreference): 'light' | 'dark' {
	const resolved = resolveEffectiveTheme(pref);
	if (typeof document !== 'undefined') {
		document.documentElement.setAttribute('data-theme', resolved);
		document.documentElement.setAttribute('data-theme-pref', pref);
	}
	if (typeof localStorage !== 'undefined') {
		try {
			localStorage.setItem(THEME_STORAGE_KEY, pref);
		} catch {
			// ignore storage errors
		}
	}
	return resolved;
}

export function loadPreferences(): UserPreferences {
	if (typeof localStorage === 'undefined') {
		return { ...DEFAULT_PREFERENCES, shortcuts: { ...DEFAULT_SHORTCUT_MAP } };
	}
	let savedTheme: ThemePreference | null = null;
	try {
		const rawTheme = localStorage.getItem(THEME_STORAGE_KEY);
		if (rawTheme === 'light' || rawTheme === 'dark' || rawTheme === 'auto') {
			savedTheme = rawTheme;
		}
	} catch {
		// ignore
	}
	try {
		const raw = localStorage.getItem(PREFS_STORAGE_KEY);
		if (!raw) {
			return {
				...DEFAULT_PREFERENCES,
				theme: savedTheme ?? DEFAULT_PREFERENCES.theme,
				shortcuts: { ...DEFAULT_SHORTCUT_MAP }
			};
		}
		const parsed = JSON.parse(raw) as Partial<UserPreferences>;
		return {
			...DEFAULT_PREFERENCES,
			...parsed,
			theme:
				parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'auto'
					? parsed.theme
					: (savedTheme ?? DEFAULT_PREFERENCES.theme),
			completedTours: Array.isArray(parsed.completedTours)
				? parsed.completedTours.filter((t): t is string => typeof t === 'string')
				: [],
			shortcuts: {
				...DEFAULT_SHORTCUT_MAP,
				...(parsed.shortcuts ?? {})
			}
		};
	} catch {
		return {
			...DEFAULT_PREFERENCES,
			theme: savedTheme ?? DEFAULT_PREFERENCES.theme,
			shortcuts: { ...DEFAULT_SHORTCUT_MAP }
		};
	}
}

export function applyPreferencesToDocument(prefs: UserPreferences): 'light' | 'dark' {
	const resolved = applyThemePreference(prefs.theme);
	if (typeof document !== 'undefined') {
		document.documentElement.setAttribute(
			'data-reduced-motion',
			prefs.reducedMotion ? 'true' : 'false'
		);
		document.documentElement.setAttribute('data-density', prefs.density);
	}
	return resolved;
}

export function savePreferences(prefs: UserPreferences): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
		localStorage.setItem(THEME_STORAGE_KEY, prefs.theme);
	} catch {
		// ignore quota errors
	}
	applyPreferencesToDocument(prefs);
	if (typeof window !== 'undefined') {
		window.dispatchEvent(new CustomEvent('urtk-preferences-changed', { detail: prefs }));
	}
}

export function resetPreferences(): UserPreferences {
	const fresh: UserPreferences = {
		...DEFAULT_PREFERENCES,
		completedTours: [],
		shortcuts: { ...DEFAULT_SHORTCUT_MAP }
	};
	savePreferences(fresh);
	return fresh;
}

export function markTourCompleted(tourId: string): UserPreferences {
	const prefs = loadPreferences();
	const next: UserPreferences = prefs.completedTours.includes(tourId)
		? prefs
		: {
				...prefs,
				completedTours: [...prefs.completedTours, tourId]
			};
	if (next !== prefs) savePreferences(next);
	if (typeof fetch !== 'undefined') {
		void fetch('/api/onboarding', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ tourId })
		}).catch(() => {});
	}
	return next;
}

export function syncCompletedToursFromServer(serverIds: string[]): string[] {
	const prefs = loadPreferences();
	const localSet = new Set(prefs.completedTours);
	const serverSet = new Set(serverIds.filter((id) => typeof id === 'string' && id.length > 0));
	const union = [...new Set([...localSet, ...serverSet])];

	if (union.length > localSet.size) {
		savePreferences({ ...prefs, completedTours: union });
	}
	const missingOnServer = [...localSet].filter((id) => !serverSet.has(id));
	if (missingOnServer.length > 0 && typeof fetch !== 'undefined') {
		void fetch('/api/onboarding', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ completedTours: missingOnServer })
		}).catch(() => {});
	}
	return union;
}

export function resetAllTours(): UserPreferences {
	const prefs = loadPreferences();
	const next: UserPreferences = {
		...prefs,
		completedTours: []
	};
	savePreferences(next);
	if (typeof fetch !== 'undefined') {
		void fetch('/api/onboarding', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ action: 'reset' })
		}).catch(() => {});
	}
	if (typeof window !== 'undefined') {
		window.dispatchEvent(new CustomEvent('urtk-start-tour'));
	}
	return next;
}

export function formatShortcutDisplay(keys: string): string {
	const isMac =
		typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
	return keys
		.replace(/\bMod\+/g, isMac ? '⌘ ' : 'Ctrl+')
		.replace(/\bCtrl\+/g, 'Ctrl+')
		.replace(/\bShift\+/g, isMac ? '⇧ ' : 'Shift+')
		.replace(/\bAlt\+/g, isMac ? '⌥ ' : 'Alt+')
		.replace(/\bArrowRight\b/g, '→')
		.replace(/\bArrowLeft\b/g, '←')
		.replace(/\bArrowUp\b/g, '↑')
		.replace(/\bArrowDown\b/g, '↓');
}

export function normalizeKeyboardEvent(e: KeyboardEvent): string | null {
	const ignored = new Set(['Shift', 'Control', 'Meta', 'Alt', 'CapsLock', 'Tab']);
	if (ignored.has(e.key)) return null;
	const parts: string[] = [];
	if (e.metaKey || e.ctrlKey) parts.push('Mod');
	if (e.altKey) parts.push('Alt');
	if (e.shiftKey) parts.push('Shift');
	const key =
		e.key === ' '
			? 'Space'
			: e.key.length === 1
				? e.key.toUpperCase()
				: e.key;
	parts.push(key);
	return parts.join('+');
}

export function findShortcutConflicts(
	shortcuts: Record<string, string>
): Record<string, string[]> {
	const byKey = new Map<string, string[]>();
	for (const [id, keys] of Object.entries(shortcuts)) {
		const norm = keys.trim().toUpperCase();
		if (!norm) continue;
		const list = byKey.get(norm) ?? [];
		list.push(id);
		byKey.set(norm, list);
	}
	const conflicts: Record<string, string[]> = {};
	for (const [, ids] of byKey.entries()) {
		if (ids.length > 1) {
			for (const id of ids) {
				conflicts[id] = ids.filter((other) => other !== id);
			}
		}
	}
	return conflicts;
}
