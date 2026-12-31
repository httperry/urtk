/**
 * Converts internal URTK Markdown + custom emoji text into clean plain text
 * suitable for Airtable / Unified YSWS DB submissions:
 * - Strips custom `:shortcode:` emojis
 * - Extracts Markdown image URLs (`![alt](url)`) onto their own separate line
 * - Collapses extra horizontal whitespace and excessive blank lines
 */
export function formatTextForAirtable(input: string | null | undefined): string {
	if (!input || typeof input !== 'string') return '';

	let text = input.replace(/\r\n/g, '\n');

	// Extract Markdown images onto their own clean line containing only the URL
	text = text.replace(/!\[[^\]]*\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)/gi, (_match, url: string) => {
		return `\n${url.trim()}\n`;
	});

	// Strip custom Slack emoji shortcodes (avoid touching URLs like https:// or times like 12:30)
	text = text.replace(
		/(^|[\s([{"'>*\-_]):([a-zA-Z0-9_+-]{1,64}):(?=$|[\s.,!?;:)\]}"'<*_\-])/g,
		(_match, prefix: string) => prefix
	);

	// Tidy spacing per line while preserving line breaks and standalone image URL lines
	const cleanedLines = text.split('\n').map((line) => line.replace(/[ \t]{2,}/g, ' ').trim());

	return cleanedLines
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}
