/** Format fractional hours into human-readable hours and minutes (e.g. `15h 30m`, `23h`, `45m`). */
export function formatHours(hours: number): string {
	const totalMinutes = Math.max(0, Math.round(hours * 60));
	const h = Math.floor(totalMinutes / 60);
	const m = totalMinutes % 60;
	if (h === 0) return `${m}m`;
	if (m === 0) return `${h}h`;
	return `${h}h ${m}m`;
}
