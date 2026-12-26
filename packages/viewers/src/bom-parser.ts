import type { BomItem } from '@urtk/types';

export type BomField =
	| 'ref'
	| 'mpn'
	| 'part'
	| 'description'
	| 'quantity'
	| 'unitPrice'
	| 'subtotal'
	| 'supplier'
	| 'url';

export type BomColumnMap = Partial<Record<BomField, number | null>>;

export interface ParsedBomItem extends BomItem {
	linkKind?: 'direct' | 'lcsc' | 'search';
}

export interface BomParseResult {
	delimiter: string;
	headers: string[];
	rows: string[][];
	mapping: Record<BomField, number | null>;
	items: ParsedBomItem[];
	confidence: 'high' | 'medium' | 'low';
	warnings: string[];
	broken: boolean;
}

const FIELD_ALIASES: Record<BomField, string[]> = {
	ref: ['lcscpart', 'lcscpartno', 'lcsc', 'supplierpart', 'supplierpartnumber', 'sku', 'partcode', 'ordercode'],
	mpn: ['mpn', 'manufacturerpart', 'mfrpart', 'manufacturerpartnumber', 'partnumber', 'mfgpart'],
	part: ['name', 'part', 'partname', 'comment', 'value', 'item', 'title', 'component', 'designator'],
	description: ['description', 'desc', 'spec', 'specification', 'notes', 'note', 'footprint', 'package'],
	quantity: ['qty', 'quantity', 'count', 'pcs', 'amount', 'num'],
	unitPrice: ['unitprice', 'price', 'cost', 'unitcost', 'each', 'usd', 'rate'],
	subtotal: ['subtotal', 'total', 'extended', 'extprice', 'totalprice', 'linecost', 'linetotal'],
	supplier: ['supplier', 'vendor', 'source', 'store', 'distributor', 'seller'],
	url: ['url', 'link', 'productlink', 'buylink', 'sourceurl', 'purchaseurl', 'href', 'datasheet']
};

const SUMMARY_RE = /^(total|grand\s*total|subtotal|shipping|freight|tax|vat|discount|handling)\b/i;
const LCSC_RE = /^C\d{4,}$/i;
const URL_RE = /^https?:\/\/\S+$/i;

function normHeader(h: string): string {
	return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function detectDelimiter(sample: string): string {
	const lines = sample.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 8);
	const candidates = [',', '\t', ';'];
	let best = ',';
	let bestScore = -1;
	for (const d of candidates) {
		const counts = lines.map((l) => {
			let c = 0;
			let inQ = false;
			for (let i = 0; i < l.length; i++) {
				const ch = l[i];
				if (ch === '"') inQ = !inQ;
				else if (ch === d && !inQ) c++;
			}
			return c;
		});
		const max = Math.max(0, ...counts);
		const consistent = counts.filter((c) => c === max && c > 0).length;
		const score = max * 2 + consistent * 3;
		if (score > bestScore) {
			bestScore = score;
			best = d;
		}
	}
	return best;
}

function parseDelimited(text: string, delimiter: string): { rows: string[][]; unclosedQuote: boolean } {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let inQuotes = false;

	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		const next = text[i + 1];
		if (inQuotes) {
			if (ch === '"' && next === '"') {
				field += '"';
				i++;
			} else if (ch === '"') {
				inQuotes = false;
			} else {
				field += ch;
			}
		} else {
			if (ch === '"' && field.length === 0) {
				inQuotes = true;
			} else if (ch === delimiter) {
				row.push(field.trim());
				field = '';
			} else if (ch === '\r' && next === '\n') {
				row.push(field.trim());
				rows.push(row);
				row = [];
				field = '';
				i++;
			} else if (ch === '\n' || ch === '\r') {
				row.push(field.trim());
				rows.push(row);
				row = [];
				field = '';
			} else {
				field += ch;
			}
		}
	}
	if (field.length > 0 || row.length > 0) {
		row.push(field.trim());
		rows.push(row);
	}
	return {
		rows: rows.filter((r) => r.some((cell) => cell.length > 0)),
		unclosedQuote: inQuotes
	};
}

function parseNumber(raw: string | undefined): number | undefined {
	if (!raw) return undefined;
	const cleaned = raw.replace(/[$€£¥,\s]/g, '').trim();
	if (!cleaned) return undefined;
	const n = Number.parseFloat(cleaned);
	return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function scoreHeaderRow(cells: string[]): number {
	let hits = 0;
	for (const cell of cells) {
		const n = normHeader(cell);
		if (!n) continue;
		for (const aliases of Object.values(FIELD_ALIASES)) {
			if (aliases.includes(n)) {
				hits++;
				break;
			}
		}
	}
	return hits;
}

function autoMapColumns(headers: string[], dataRows: string[][]): { mapping: Record<BomField, number | null>; headerMatches: number } {
	const mapping: Record<BomField, number | null> = {
		ref: null,
		mpn: null,
		part: null,
		description: null,
		quantity: null,
		unitPrice: null,
		subtotal: null,
		supplier: null,
		url: null
	};
	const used = new Set<number>();
	let headerMatches = 0;

	// Pass 1: exact normalized header alias matches
	const fields: BomField[] = ['ref', 'mpn', 'url', 'quantity', 'unitPrice', 'subtotal', 'supplier', 'part', 'description'];
	for (const field of fields) {
		const aliases = FIELD_ALIASES[field];
		const idx = headers.findIndex((h, i) => !used.has(i) && aliases.includes(normHeader(h)));
		if (idx >= 0) {
			mapping[field] = idx;
			used.add(idx);
			headerMatches++;
		}
	}

	// Pass 2: substring header matches for any still-unmapped fields
	for (const field of fields) {
		if (mapping[field] !== null) continue;
		const aliases = FIELD_ALIASES[field];
		const idx = headers.findIndex((h, i) => {
			if (used.has(i)) return false;
			const n = normHeader(h);
			return n.length > 0 && aliases.some((a) => n.includes(a) || a.includes(n));
		});
		if (idx >= 0) {
			mapping[field] = idx;
			used.add(idx);
			headerMatches++;
		}
	}

	// Pass 3: content-based sniffing for high-signal columns (LCSC #, URL, Qty, Price)
	const sample = dataRows.slice(0, 20);
	if (sample.length > 0) {
		for (let col = 0; col < headers.length; col++) {
			const vals = sample.map((r) => (r[col] ?? '').trim()).filter(Boolean);
			if (vals.length === 0) continue;
			if (mapping.ref === null && vals.filter((v) => LCSC_RE.test(v)).length / vals.length >= 0.6) {
				mapping.ref = col;
				used.add(col);
			} else if (mapping.url === null && vals.filter((v) => URL_RE.test(v)).length / vals.length >= 0.6) {
				mapping.url = col;
				used.add(col);
			}
		}
		if (mapping.unitPrice === null) {
			for (let col = 0; col < headers.length; col++) {
				if (used.has(col)) continue;
				const vals = sample.map((r) => (r[col] ?? '').trim()).filter(Boolean);
				if (vals.length === 0) continue;
				const moneyRatio = vals.filter((v) => /^[$€£¥]?\s*\d+(\.\d+)?$/.test(v.replace(/,/g, ''))).length / vals.length;
				const hasCurrencyOrDecimal = vals.some((v) => /[$€£¥.]/.test(v));
				if (moneyRatio >= 0.7 && hasCurrencyOrDecimal) {
					mapping.unitPrice = col;
					used.add(col);
					break;
				}
			}
		}
		if (mapping.quantity === null) {
			for (let col = 0; col < headers.length; col++) {
				if (used.has(col)) continue;
				const vals = sample.map((r) => (r[col] ?? '').trim()).filter(Boolean);
				if (vals.length === 0) continue;
				const intRatio = vals.filter((v) => /^\d{1,5}$/.test(v)).length / vals.length;
				if (intRatio >= 0.8) {
					mapping.quantity = col;
					used.add(col);
					break;
				}
			}
		}
	}

	return { mapping, headerMatches };
}

export function parseBomCsv(rawInput: string, overrides?: BomColumnMap): BomParseResult {
	const warnings: string[] = [];
	// Strip UTF-8 BOM if present
	const text = rawInput.replace(/^\uFEFF/, '');
	if (!text.trim()) {
		return {
			delimiter: ',',
			headers: [],
			rows: [],
			mapping: {
				ref: null,
				mpn: null,
				part: null,
				description: null,
				quantity: null,
				unitPrice: null,
				subtotal: null,
				supplier: null,
				url: null
			},
			items: [],
			confidence: 'low',
			warnings: ['BOM file is empty.'],
			broken: true
		};
	}

	// Quick binary check
	if (text.includes('\u0000')) {
		return {
			delimiter: ',',
			headers: [],
			rows: [],
			mapping: {
				ref: null,
				mpn: null,
				part: null,
				description: null,
				quantity: null,
				unitPrice: null,
				subtotal: null,
				supplier: null,
				url: null
			},
			items: [],
			confidence: 'low',
			warnings: ['File appears to be binary or UTF-16 encoded rather than plain CSV text.'],
			broken: true
		};
	}

	const delimiter = detectDelimiter(text);
	if (delimiter !== ',') {
		warnings.push(`Detected ${delimiter === '\t' ? 'tab' : 'semicolon'}-separated format.`);
	}

	const { rows: allRows, unclosedQuote } = parseDelimited(text, delimiter);
	if (unclosedQuote) {
		warnings.push('Unclosed quote detected — some rows may be shifted. Check column mapping or raw CSV.');
	}
	if (allRows.length < 2) {
		return {
			delimiter,
			headers: allRows[0] ?? [],
			rows: [],
			mapping: {
				ref: null,
				mpn: null,
				part: null,
				description: null,
				quantity: null,
				unitPrice: null,
				subtotal: null,
				supplier: null,
				url: null
			},
			items: [],
			confidence: 'low',
			warnings: [...warnings, 'Expected a header row and at least one part row.'],
			broken: true
		};
	}

	// Scan first 10 rows to find the most likely header row
	let headerIdx = 0;
	let bestScore = -1;
	for (let i = 0; i < Math.min(10, allRows.length); i++) {
		const s = scoreHeaderRow(allRows[i]);
		if (s > bestScore) {
			bestScore = s;
			headerIdx = i;
		}
	}
	if (headerIdx > 0) {
		warnings.push(`Skipped ${headerIdx} banner row${headerIdx === 1 ? '' : 's'} above the header.`);
	}

	const headers = allRows[headerIdx].map((h, i) => h || `Column ${i + 1}`);
	const dataRows = allRows.slice(headerIdx + 1);

	const mismatchCount = dataRows.filter((r) => Math.abs(r.length - headers.length) > 1).length;
	const broken = unclosedQuote || (dataRows.length >= 3 && mismatchCount / dataRows.length > 0.5);
	if (mismatchCount > 0) {
		warnings.push(`${mismatchCount} row${mismatchCount === 1 ? '' : 's'} had mismatched column counts.`);
	}

	const { mapping: autoMap, headerMatches } = autoMapColumns(headers, dataRows);
	const mapping: Record<BomField, number | null> = { ...autoMap };
	if (overrides) {
		for (const key of Object.keys(overrides) as BomField[]) {
			const val = overrides[key];
			if (val !== undefined) mapping[key] = val;
		}
	}

	const confidence: 'high' | 'medium' | 'low' =
		headerMatches >= 3 && (mapping.part !== null || mapping.mpn !== null || mapping.ref !== null)
			? 'high'
			: headerMatches >= 2
				? 'medium'
				: 'low';

	const items: ParsedBomItem[] = [];
	for (const r of dataRows) {
		const firstNonEmpty = r.find((c) => c.length > 0) ?? '';
		if (!firstNonEmpty || SUMMARY_RE.test(firstNonEmpty)) continue;

		const get = (f: BomField) => {
			const idx = mapping[f];
			return idx !== null && idx >= 0 && idx < r.length ? r[idx].trim() : '';
		};

		const lcscVal = get('ref');
		const mpnVal = get('mpn');
		const partVal = get('part') || mpnVal || lcscVal;
		if (!partVal) continue;

		const qtyRaw = get('quantity');
		const qtyCleaned = qtyRaw ? qtyRaw.replace(/[,\s]/g, '').trim() : '';
		const qtyParsed = qtyCleaned ? Number.parseFloat(qtyCleaned) : 1;
		const quantity = Number.isFinite(qtyParsed) && qtyParsed > 0 ? qtyParsed : 1;

		let unitPrice = parseNumber(get('unitPrice'));
		const subtotal = parseNumber(get('subtotal'));
		if (unitPrice === undefined && subtotal !== undefined && quantity > 0) {
			unitPrice = subtotal / quantity;
		}

		const ref = lcscVal || mpnVal || undefined;
		const rawUrl = get('url');
		let url: string | undefined;
		let linkKind: ParsedBomItem['linkKind'];
		let supplier = get('supplier') || undefined;

		if (rawUrl && URL_RE.test(rawUrl)) {
			url = rawUrl;
			linkKind = 'direct';
			if (!supplier) {
				try {
					supplier = new URL(rawUrl).hostname.replace(/^www\./, '');
				} catch {}
			}
		} else if (ref && LCSC_RE.test(ref)) {
			url = `https://www.lcsc.com/product-detail/${encodeURIComponent(ref.toUpperCase())}.html`;
			linkKind = 'lcsc';
			supplier = supplier ?? 'LCSC';
		} else if (mpnVal || (ref && !LCSC_RE.test(ref))) {
			const q = mpnVal || ref!;
			url = `https://www.lcsc.com/search?q=${encodeURIComponent(q)}`;
			linkKind = 'search';
			supplier = supplier ?? 'Search';
		}

		items.push({
			ref,
			part: partVal,
			description: get('description') || undefined,
			quantity,
			unitPrice,
			supplier,
			url,
			linkKind
		});
	}

	return { delimiter, headers, rows: dataRows, mapping, items, confidence, warnings, broken };
}
