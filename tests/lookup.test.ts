import { describe, expect, it } from 'vitest';
import { normalizeWord } from '../src/lib/levels.ts';
import { lexiconStats, lookupWord } from '../src/lib/server/lexicon.ts';

const expectHit = (word: string) => {
	const hit = lookupWord(word);
	expect(hit, word).not.toBeNull();
	return hit!;
};

describe('lookup semantics', () => {
	it('returns the agreed examples with all memberships', () => {
		expect(expectHit('abandon')).toMatchObject({
			query: 'abandon',
			word: 'abandon',
			inAnyList: true,
			primaryLevel: 'CET4',
			memberships: ['CET4', 'CET6', 'TEM4'],
			frequency: { rank: 2195, total: 16540 }
		});
		expect(expectHit('abandon').definition).toContain('放弃');
		expect(expectHit('abandon').definition).toContain('使屈从');

		expect(expectHit('ability')).toMatchObject({
			primaryLevel: 'CET4',
			memberships: ['CET4', 'TEM4'],
			frequency: { rank: 783, total: 55884 }
		});
		expect(expectHit('ability').definition).toContain('能力');
		expect(expectHit('ability').definition).toContain('[经]');

		expect(expectHit('abacus')).toMatchObject({
			primaryLevel: 'TEM8',
			memberships: ['TEM8'],
			definition: 'n. 算盘',
			frequency: { rank: 34578, total: 154 }
		});
	});

	it('returns a valid unlisted result for well-formed unknown words', () => {
		for (const [word, rank] of [
			['serendipity', 24935],
			['algorithm', 8382],
			['zzzzqx', null]
		] as const) {
			const hit = expectHit(word);
			expect(hit).toMatchObject({
				query: word,
				word,
				inAnyList: false,
				primaryLevel: null,
				memberships: [],
				definition: ''
			});
			expect(hit.frequency?.rank ?? null).toBe(rank);
			if (hit.frequency) expect(hit.frequency.total).toBeGreaterThan(0);
		}
	});

	it('labels the TEM-only basics without inventing CET4 membership', () => {
		for (const word of ['a', 'able', 'about', 'the', 'an']) {
			const hit = expectHit(word);
			expect(hit, word).toMatchObject({ inAnyList: true, primaryLevel: 'TEM4', memberships: ['TEM4'] });
			expect(hit.definition.length).toBeGreaterThan(0);
		}
	});

	it('normalises case and whitespace exactly like the original lookup', () => {
		expect(expectHit('ABACUS')).toMatchObject({ query: 'ABACUS', word: 'abacus', primaryLevel: 'TEM8' });
		expect(expectHit('  AbAnDon  ')).toMatchObject({
			query: 'AbAnDon',
			word: 'abandon',
			primaryLevel: 'CET4',
			frequency: { rank: 2195, total: 16540 }
		});
		const spaced = expectHit('  a.   d.  ');
		expect(spaced).toMatchObject({ query: 'a.   d.', word: 'A. D.', primaryLevel: 'TEM4', frequency: null });
		expect(expectHit('THE')).toMatchObject({ word: 'the', frequency: { rank: 1, total: 23782115 } });
		expect(normalizeWord('  A\t B  ')).toBe('a b');
	});

	it('never borrows a rank across different spellings', () => {
		expect(expectHit('A. D.').frequency).toBeNull();
		expect(expectHit('ad').frequency).toEqual({ rank: 1757, total: 22744 });
		expect(expectHit('an').frequency).toBeNull();
		expect(expectHit('a').frequency).toEqual({ rank: 5, total: 10999596 });
	});

	it('resolves ordinary spellings recovered from malformed TEM head lines', () => {
		const recovered = [
			'casino',
			'chaotic',
			'add-on',
			'distaste',
			'presumption',
			'sod',
			'continual',
			'draft',
			'false',
			'humanity',
			'authorize',
			'authorise',
			'axe',
			'ax',
			'carcass',
			'carcase',
			'dryer',
			'drier',
			'enrol',
			'enroll',
			'enthral',
			'enthrall',
			'flautist',
			'flutist',
			'labourer',
			'laborer',
			'parlour',
			'parlor',
			'philosophic',
			'philosophical',
			'paralyse',
			'paralyze',
			"coup d'état",
			'judgment',
			'judgement',
			'councilor',
			'councillor',
			'counselor',
			'counsellor',
			'afterwards',
			'alphabetical',
			'questionnaire',
			'soybean',
			'soyabean',
			'homeopathy',
			'homoeopathy'
		];
		for (const word of recovered) {
			const hit = expectHit(word);
			expect(hit.inAnyList, word).toBe(true);
			expect(hit.primaryLevel, word).not.toBeNull();
			expect(hit.definition.trim().length, word).toBeGreaterThan(0);
		}
		expect(expectHit('authorize')).toMatchObject({ primaryLevel: 'TEM4', memberships: ['TEM4'] });
		expect(expectHit('authorise')).toMatchObject({ primaryLevel: 'TEM4', memberships: ['TEM4'] });
		expect(expectHit('casino')).toMatchObject({ primaryLevel: 'TEM4', memberships: ['TEM4'] });
		expect(expectHit('add-on')).toMatchObject({ primaryLevel: 'TEM8', memberships: ['TEM8'] });
		expect(expectHit("coup d'état")).toMatchObject({ primaryLevel: 'TEM8', memberships: ['TEM8'] });

		const junk = [
			'add-on n.',
			'casino k',
			'chaotic / ke',
			'continual k',
			"coup d'é tat",
			'distaste / d',
			'draft dr',
			'false / f',
			'humanity hju',
			'presumption pr',
			'sod /s',
			'authorise authorize',
			'axe ax',
			'carcass  carcase',
			'dryer drier',
			'enrol enroll',
			'enthral enthrall',
			'flautist flutist',
			'labourer laborer',
			'paralyse paralyze',
			'parlour parlor',
			'philosophic philosophical',
			'judg',
			'gonorrh',
			'Hallowe',
			'questionaire'
		];
		for (const word of junk) {
			const hit = lookupWord(word);
			expect(hit?.inAnyList ?? false, word).toBe(false);
		}

		for (const phrase of ['A. D.', 'ad hoc', 'Grand Prix', 'O. K.', 'e. g.', 'à la carte', 'ball-point pen']) {
			expect(expectHit(phrase).inAnyList, phrase).toBe(true);
		}
	});

	it('returns null only for an empty key and reports aggregate stats without paths', () => {
		expect(lookupWord('')).toBeNull();
		expect(lookupWord('   ')).toBeNull();
		expect(lexiconStats()).toMatchObject({ totalWords: 13129, ecdictRows: 5805, ecdictOnly: 389 });
		expect(JSON.stringify(lexiconStats())).not.toContain('lexicon.json');
	});
});
