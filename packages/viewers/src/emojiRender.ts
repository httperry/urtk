export function escapeHtml(raw: string): string {
	return raw
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

const NAMED_URL_ENTITIES: Record<string, string> = {
	colon: ':',
	tab: '\t',
	newline: '\n',
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' '
};

function decodeHtmlEntities(raw: string): string {
	let current = raw;
	for (let pass = 0; pass < 2; pass++) {
		const next = current
			.replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => {
				const cp = Number.parseInt(hex, 16);
				return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
			})
			.replace(/&#([0-9]+);?/g, (_m, dec: string) => {
				const cp = Number.parseInt(dec, 10);
				return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
			})
			.replace(/&([a-z]+);?/gi, (m, name: string) => {
				const key = name.toLowerCase();
				return Object.hasOwn(NAMED_URL_ENTITIES, key) ? NAMED_URL_ENTITIES[key] : m;
			});
		if (next === current) break;
		current = next;
	}
	return current;
}

export function isSafeUrl(href: string | null | undefined): boolean {
	if (!href || typeof href !== 'string') return false;
	const decoded = decodeHtmlEntities(href)
		// eslint-disable-next-line no-control-regex
		.replace(/[\u0000-\u0020\u007f]+/g, '')
		.trim();
	if (!decoded) return false;
	if (decoded.startsWith('#')) return true;
	if (decoded.startsWith('/') && !decoded.startsWith('//') && !decoded.startsWith('/\\')) {
		return true;
	}
	const colon = decoded.indexOf(':');
	if (colon === -1) return true;
	const proto = decoded.slice(0, colon + 1).toLowerCase();
	return proto === 'http:' || proto === 'https:' || proto === 'mailto:';
}

export function isBoundaryWordOrSlash(ch: string | undefined): boolean {
	if (!ch) return false;
	const code = ch.charCodeAt(0);
	return (
		(code >= 48 && code <= 57) ||
		(code >= 65 && code <= 90) ||
		(code >= 97 && code <= 122) ||
		code === 47
	);
}

export function isEmojiNameChar(code: number): boolean {
	return (
		(code >= 48 && code <= 57) ||
		(code >= 65 && code <= 90) ||
		(code >= 97 && code <= 122) ||
		code === 95 ||
		code === 45 ||
		code === 43
	);
}

export function injectSlackEmojis(
	escapedText: string,
	emojis: Readonly<Record<string, string>>
): string {
	let firstColon = escapedText.indexOf(':');
	if (firstColon === -1) return escapedText;

	let out = '';
	let cursor = 0;
	const len = escapedText.length;

	while (firstColon !== -1 && firstColon < len - 2) {
		const prevCh = firstColon > 0 ? escapedText[firstColon - 1] : undefined;
		if (isBoundaryWordOrSlash(prevCh)) {
			firstColon = escapedText.indexOf(':', firstColon + 1);
			continue;
		}

		let end = firstColon + 1;
		while (
			end < len &&
			end - firstColon - 1 <= 64 &&
			isEmojiNameChar(escapedText.charCodeAt(end))
		) {
			end++;
		}

		const nameLen = end - firstColon - 1;
		if (
			nameLen > 0 &&
			end < len &&
			escapedText[end] === ':' &&
			!isBoundaryWordOrSlash(escapedText[end + 1])
		) {
			const rawName = escapedText.slice(firstColon + 1, end);
			const key = rawName.toLowerCase();
			const url = Object.hasOwn(emojis, key) ? emojis[key] : undefined;
			if (typeof url === 'string' && isSafeUrl(url)) {
				const safeUrl = escapeHtml(url);
				const safeName = escapeHtml(rawName);
				out +=
					escapedText.slice(cursor, firstColon) +
					`<img class="md-emoji" src="${safeUrl}" alt=":${safeName}:" title=":${safeName}:" width="18" height="18" loading="eager" decoding="async" />`;
				cursor = end + 1;
				firstColon = escapedText.indexOf(':', cursor);
				continue;
			}
		}

		firstColon = escapedText.indexOf(':', firstColon + 1);
	}

	if (cursor === 0) return escapedText;
	return out + escapedText.slice(cursor);
}

export function renderInlineEmojis(
	text: string,
	emojis: Readonly<Record<string, string>> = {}
): string {
	const escaped = escapeHtml(text);
	if (!text.includes(':')) return escaped;
	return injectSlackEmojis(escaped, emojis);
}
