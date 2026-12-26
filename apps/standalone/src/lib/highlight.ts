export interface HighlightPart {
	text: string;
	hit: boolean;
}

export function highlightParts(text: string, rawQuery: string): HighlightPart[] {
	const q = rawQuery.trim();
	if (!q || !text) return [{ text, hit: false }];
	const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const re = new RegExp(`(${escaped})`, 'gi');
	const qLower = q.toLowerCase();
	return text
		.split(re)
		.filter((part) => part.length > 0)
		.map((part) => ({ text: part, hit: part.toLowerCase() === qLower }));
}
