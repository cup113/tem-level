// Server-only access to the generated lexicon. The JSON file is read from disk
// at runtime and never imported by a client module; only this file (and the
// server routes) know its contents.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalizeWord } from '../levels.ts';
import type { FrequencyFact, LexiconData, LexiconWord, LookupResult } from '../types.ts';

interface Indexed {
	words: Map<string, LexiconWord>;
	freq: Map<string, FrequencyFact>;
	stats: LexiconData['stats'];
}

let cached: Indexed | undefined;

function lexiconPath(): string {
	return process.env.LEXICON_PATH?.trim() || resolve(process.cwd(), 'data', 'lexicon.json');
}

function readLexicon(): LexiconData {
	let raw: string;
	try {
		raw = readFileSync(lexiconPath(), 'utf8');
	} catch {
		// Deliberately omit the filesystem path: server errors can reach an
		// MCP client as tool-error text.
		throw new Error('Word list is unavailable. Run "pnpm build:data" first.');
	}
	let data: LexiconData;
	try {
		data = JSON.parse(raw) as LexiconData;
	} catch {
		throw new Error('Word list data is not valid JSON.');
	}
	if (!data || !Array.isArray(data.words) || !Array.isArray(data.freq)) {
		throw new Error('Lexicon data has an unexpected shape: words/freq arrays are required');
	}
	return data;
}

function index(): Indexed {
	if (cached) return cached;
	const data = readLexicon();
	const words = new Map<string, LexiconWord>();
	for (const entry of data.words) {
		const key = normalizeWord(entry.word);
		if (!key) throw new Error('Lexicon data contains an empty headword');
		if (words.has(key)) throw new Error(`Lexicon data has duplicate headword ${JSON.stringify(key)}`);
		if (!entry.memberships?.length || entry.primaryLevel !== entry.memberships[0]) {
			throw new Error(`Lexicon data has an invalid primary level for ${JSON.stringify(entry.word)}`);
		}
		if (!entry.definition?.trim()) {
			throw new Error(`Lexicon data has an empty definition for ${JSON.stringify(entry.word)}`);
		}
		words.set(key, entry);
	}
	const freq = new Map<string, FrequencyFact>();
	for (const [word, rank, total] of data.freq) {
		const key = normalizeWord(word);
		const previous = freq.get(key);
		if (!previous || rank < previous.rank) freq.set(key, { rank, total });
	}
	cached = { words, freq, stats: data.stats };
	return cached;
}

/** Expose only aggregate counts, never file paths or the raw dataset. */
export function lexiconStats(): LexiconData['stats'] {
	return index().stats;
}

/**
 * Exact normalised lookup: trim, lowercase, collapse whitespace. Frequency is
 * keyed by the same rule, so "A. D." never borrows "ad"'s rank and "an" never
 * borrows "a"'s.
 */
export function lookupWord(raw: string): LookupResult | null {
	const query = String(raw ?? '').trim();
	const key = normalizeWord(query);
	if (!key) return null;
	const { words, freq } = index();
	const entry = words.get(key);
	const frequency = freq.get(key) ?? null;
	return {
		query,
		word: entry ? entry.word : query,
		inAnyList: Boolean(entry),
		primaryLevel: entry ? entry.primaryLevel : null,
		memberships: entry ? [...entry.memberships] : [],
		definition: entry ? entry.definition : '',
		frequency
	};
}
