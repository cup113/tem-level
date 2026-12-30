// Shared vocabulary facts and input rules. This module is safe to import in
// the browser: it contains no word list, only the level names and the rules
// for normalising what the user typed.

/** Membership priority: the first list a word belongs to is its primary level. */
export const LEVELS = ['CET4', 'CET6', 'TEM4', 'TEM8'] as const;

export type Level = (typeof LEVELS)[number];

export const UNLISTED_LABEL = '未收录';
export const MAX_WORD_LENGTH = 100;
export const MAX_WORDS = 50;

/** Trim, lowercase and collapse internal whitespace. Nothing else. */
export function normalizeWord(word: string): string {
	return String(word ?? '')
		.trim()
		.toLowerCase()
		.replace(/\s+/g, ' ');
}

export type WordValidation =
	| { ok: true; /** the trimmed query, case preserved for display */ query: string; /** the normalised lookup key */ word: string }
	| { ok: false; reason: 'not_string' | 'empty' | 'too_long' | 'no_letters' };

/**
 * Validate one lookup query. Unknown-but-well-formed English words are valid
 * and resolve to an unlisted result; only malformed input is refused.
 */
export function validateWord(raw: unknown): WordValidation {
	if (typeof raw !== 'string') return { ok: false, reason: 'not_string' };
	const query = raw.trim();
	if (!query) return { ok: false, reason: 'empty' };
	if (query.length > MAX_WORD_LENGTH) return { ok: false, reason: 'too_long' };
	// Same rule as the original page: an English word needs at least one
	// Latin letter. Punctuation such as "A. D." is fine.
	if (!/[A-Za-z]/.test(query)) return { ok: false, reason: 'no_letters' };
	return { ok: true, query, word: normalizeWord(query) };
}

/** What a single card's badge says. */
export function levelLabel(level: Level | null): string {
	return level ?? UNLISTED_LABEL;
}
