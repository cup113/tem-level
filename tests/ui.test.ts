import { describe, expect, it } from 'vitest';
import {
	LEVELS,
	MAX_WORD_LENGTH,
	MAX_WORDS,
	UNLISTED_LABEL,
	levelLabel,
	normalizeWord,
	validateWord
} from '../src/lib/levels.ts';

describe('client-safe input rules', () => {
	it('trims and normalises while preserving the display query', () => {
		expect(validateWord('  AbAnDon  ')).toEqual({ ok: true, query: 'AbAnDon', word: 'abandon' });
		expect(validateWord('A.   D.')).toEqual({ ok: true, query: 'A.   D.', word: 'a. d.' });
		expect(normalizeWord('  A\t  B ')).toBe('a b');
		expect(normalizeWord('The')).toBe('the');
	});

	it('refuses empty, non-string, too-long and letterless input', () => {
		expect(validateWord('')).toEqual({ ok: false, reason: 'empty' });
		expect(validateWord('   ')).toEqual({ ok: false, reason: 'empty' });
		expect(validateWord(42)).toEqual({ ok: false, reason: 'not_string' });
		expect(validateWord('123 — 456')).toEqual({ ok: false, reason: 'no_letters' });
		expect(validateWord('a'.repeat(MAX_WORD_LENGTH))).toMatchObject({ ok: true });
		expect(validateWord('a'.repeat(MAX_WORD_LENGTH + 1))).toEqual({ ok: false, reason: 'too_long' });
	});

	it('keeps the four-level order and neutral unlisted label', () => {
		expect(LEVELS).toEqual(['CET4', 'CET6', 'TEM4', 'TEM8']);
		expect(MAX_WORDS).toBe(50);
		expect(levelLabel('CET4')).toBe('CET4');
		expect(levelLabel('TEM8')).toBe('TEM8');
		expect(levelLabel(null)).toBe(UNLISTED_LABEL);
		expect(UNLISTED_LABEL).toBe('未收录');
	});
});
