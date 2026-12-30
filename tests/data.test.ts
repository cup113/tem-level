import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'csv-parse/sync';
import { describe, expect, it } from 'vitest';
import { LEVELS, normalizeWord } from '../src/lib/levels.ts';
import type { LexiconData, LexiconWord } from '../src/lib/types.ts';

const ROOT = process.cwd();
const data = JSON.parse(readFileSync(resolve(ROOT, 'data', 'lexicon.json'), 'utf8')) as LexiconData;
const byKey = new Map<string, LexiconWord>(data.words.map((entry) => [normalizeWord(entry.word), entry]));
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

const ecdictMeta = JSON.parse(readFileSync(resolve(ROOT, 'sources', 'ecdict.meta.json'), 'utf8')) as {
	commit: string;
	upstream: { file: string; url: string; sha256: string; bytes: number };
	license: { spdx: string; sha256: string; vendoredAs: string };
	filter: {
		rows: number;
		cet4Rows: number;
		cet6Rows: number;
		cet4AndCet6Rows: number;
		columns: string[];
	};
	vendored: { file: string; sha256: string; bytes: number };
};

const ecdictBytes = readFileSync(resolve(ROOT, 'sources', ecdictMeta.vendored.file));
const ecdictRows = parse(ecdictBytes, {
	columns: true,
	bom: true,
	skip_empty_lines: true,
	relax_column_count: false
}) as Record<string, string>[];

/** Mirrors scripts/build-data.mjs: literal "\n" escapes become readable line breaks. */
function normalizeEcdictTranslation(raw: string): string {
	let s = String(raw ?? '')
		.replace(/\\r\\n|\\n|\\r/g, '\n')
		.replace(/\r\n?/g, '\n');
	s = s
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean)
		.join('；');
	return s
		.replace(/[ \t]+/g, ' ')
		.replace(/\s*,\s*/g, '，')
		.replace(/\s*;\s*/g, '；')
		.replace(/；{2,}/g, '；')
		.trim();
}

const freqByKey = new Map(data.freq.map(([word, rank, total]) => [normalizeWord(word), { rank, total }]));

describe('ECDICT provenance and vendored subset', () => {
	it('pins the upstream commit, raw file hash and licence hash', () => {
		expect(ecdictMeta.commit).toBe('39cfb9672c0906b63569e0453c2e6abfb9ab182a');
		expect(ecdictMeta.upstream.file).toBe('ecdict.csv');
		expect(ecdictMeta.upstream.sha256).toBe('d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc');
		expect(ecdictMeta.upstream.url).toContain(ecdictMeta.commit);
		expect(ecdictMeta.license.spdx).toBe('MIT');
		expect(ecdictMeta.license.vendoredAs).toBe('ECDICT.LICENSE');
		expect(existsSync(resolve(ROOT, 'sources', 'ECDICT.LICENSE'))).toBe(true);
		expect(sha256(readFileSync(resolve(ROOT, 'sources', 'ECDICT.LICENSE')))).toBe(ecdictMeta.license.sha256);
		expect(readFileSync(resolve(ROOT, 'sources', 'ECDICT.LICENSE'), 'utf8')).toMatch(/^MIT License/);
	});

	it('ships the 5,805-row subset with the recorded bytes and hash, not the 66 MB raw file', () => {
		expect(ecdictBytes.length).toBe(ecdictMeta.vendored.bytes);
		expect(ecdictBytes.length).toBe(1_654_636);
		expect(sha256(ecdictBytes)).toBe('637bbfd975256777aa86eb2bccbc85577dfc163a11f67be57784d56a5306d66b');
		expect(existsSync(resolve(ROOT, 'sources', 'ecdict.csv'))).toBe(false);
		// The two other CSVs are the original TEM/COCA sources; the 66 MB ECDICT
		// raw file is deliberately absent.
		expect(readdirSync(resolve(ROOT, 'sources')).filter((name) => /^ecdict\.csv$/i.test(name))).toEqual([]);
	});

	it('keeps every original column and only cet4/cet6 rows', () => {
		expect(ecdictRows).toHaveLength(5805);
		expect(ecdictMeta.filter.rows).toBe(5805);
		expect(ecdictMeta.filter.columns).toHaveLength(13);
		expect(Object.keys(ecdictRows[0] ?? {})).toEqual(ecdictMeta.filter.columns);
		const cet4 = ecdictRows.filter((row) => row.tag.split(/\s+/).includes('cet4'));
		const cet6 = ecdictRows.filter((row) => row.tag.split(/\s+/).includes('cet6'));
		const both = ecdictRows.filter((row) => row.tag.split(/\s+/).includes('cet4') && row.tag.split(/\s+/).includes('cet6'));
		expect(cet4).toHaveLength(3849);
		expect(cet6).toHaveLength(5407);
		expect(both).toHaveLength(3451);
		expect(ecdictMeta.filter.cet4Rows).toBe(3849);
		expect(ecdictMeta.filter.cet6Rows).toBe(5407);
		expect(ecdictMeta.filter.cet4AndCet6Rows).toBe(3451);
		for (const row of ecdictRows) {
			const tags = row.tag.split(/\s+/);
			expect(tags.includes('cet4') || tags.includes('cet6')).toBe(true);
			expect(row.word.trim().length).toBeGreaterThan(0);
			expect(row.translation.trim().length).toBeGreaterThan(0);
		}
	});
});

describe('generated lexicon', () => {
	it('has the exact agreed totals and 5,805 ECDICT rows represented', () => {
		expect(data.schemaVersion).toBe(1);
		expect(data.levels).toEqual([...LEVELS]);
		expect(data.words).toHaveLength(13129);
		expect(data.freq).toHaveLength(53795);
		expect(data.stats).toMatchObject({
			totalWords: 13129,
			temEntries: 12740,
			tem4: 8740,
			tem8: 4000,
			ecdictRows: 5805,
			ecdictCet4: 3849,
			ecdictCet6: 5407,
			ecdictOnly: 389,
			ecdictOnlyCet4: 17,
			ecdictOnlyCet6: 271,
			ecdictOnlyBoth: 101,
			frequencyEntries: 53795
		});

		const problems: string[] = [];
		for (const row of ecdictRows) {
			const key = normalizeWord(row.word);
			const entry = byKey.get(key);
			if (!entry) {
				problems.push(`${row.word}: missing from dataset`);
				continue;
			}
			const tags = row.tag.split(/\s+/);
			if (tags.includes('cet4') && !entry.memberships.includes('CET4')) problems.push(`${row.word}: lost CET4`);
			if (tags.includes('cet6') && !entry.memberships.includes('CET6')) problems.push(`${row.word}: lost CET6`);
			if (!tags.includes('cet4') && entry.memberships.includes('CET4')) problems.push(`${row.word}: invented CET4`);
			if (!tags.includes('cet6') && entry.memberships.includes('CET6')) problems.push(`${row.word}: invented CET6`);
			const expected = normalizeEcdictTranslation(row.translation);
			if (entry.definition !== expected) problems.push(`${row.word}: ECDICT definition was not used`);
			if (!/[\u4e00-\u9fff]/.test(entry.definition)) problems.push(`${row.word}: definition has no Chinese text`);
		}
		expect(problems).toEqual([]);
	});

	it('keeps TEM membership and applies the CET > TEM priority', () => {
		expect(byKey.get('abandon')).toMatchObject({
			memberships: ['CET4', 'CET6', 'TEM4'],
			primaryLevel: 'CET4'
		});
		expect(byKey.get('ability')).toMatchObject({
			memberships: ['CET4', 'TEM4'],
			primaryLevel: 'CET4'
		});
		expect(byKey.get('abacus')).toMatchObject({
			memberships: ['TEM8'],
			primaryLevel: 'TEM8'
		});
		expect(byKey.has('serendipity')).toBe(false);
		expect(byKey.has('algorithm')).toBe(false);

		// ECDICT's own CET tags are incomplete: these fall through to TEM4.
		for (const word of ['a', 'able', 'about']) {
			expect(byKey.get(word), word).toMatchObject({ memberships: ['TEM4'], primaryLevel: 'TEM4' });
		}
	});

	it('recovers real spellings from malformed TEM head lines and drops junk keys', () => {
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
			'questionnaire',
			'afterwards',
			'alphabetical',
			'councillor',
			'councilor',
			'counsellor',
			'counselor',
			'soybean',
			'soyabean',
			'homeopathy',
			'homoeopathy'
		];
		for (const word of recovered) {
			const entry = byKey.get(normalizeWord(word));
			expect(entry, word).toBeTruthy();
			expect(entry!.memberships.length, word).toBeGreaterThan(0);
			expect(entry!.definition.trim().length, word).toBeGreaterThan(0);
		}
		expect(byKey.get('authorize')).toMatchObject({ memberships: ['TEM4'], primaryLevel: 'TEM4' });
		expect(byKey.get('authorise')).toMatchObject({ memberships: ['TEM4'], primaryLevel: 'TEM4' });
		expect(byKey.get('casino')).toMatchObject({ memberships: ['TEM4'], primaryLevel: 'TEM4' });
		expect(byKey.get('add-on')).toMatchObject({ memberships: ['TEM8'], primaryLevel: 'TEM8' });
		expect(byKey.get("coup d'état")).toMatchObject({ memberships: ['TEM8'], primaryLevel: 'TEM8' });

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
		for (const word of junk) expect(byKey.has(normalizeWord(word)), word).toBe(false);

		const truePhrases = [
			'A. D.',
			'ad hoc',
			'bona fide',
			'booby trap',
			'buzz word',
			'de luxe',
			'et al',
			'et cetera',
			'kung fu',
			'reductio ad absurdum',
			'space shuttle',
			'zip code',
			'Grand Prix',
			'Santa Claus',
			'United Nations',
			'à la carte',
			'ball-point pen',
			'O. K.',
			'e. g.',
			"coup d'état"
		];
		for (const phrase of truePhrases) expect(byKey.has(normalizeWord(phrase)), phrase).toBe(true);
	});

	it('imports the 389 ECDICT-only words with independent, non-cumulative CET tags', () => {
		const ecdictOnly = data.words.filter((entry) => entry.memberships.every((level) => level === 'CET4' || level === 'CET6'));
		expect(ecdictOnly).toHaveLength(389);
		expect(ecdictOnly.filter((entry) => entry.memberships.length === 1 && entry.memberships[0] === 'CET4')).toHaveLength(17);
		expect(ecdictOnly.filter((entry) => entry.memberships.length === 1 && entry.memberships[0] === 'CET6')).toHaveLength(271);
		expect(ecdictOnly.filter((entry) => entry.memberships.length === 2)).toHaveLength(101);
		expect(ecdictOnly.filter((entry) => entry.primaryLevel === 'CET4')).toHaveLength(118);
		expect(ecdictOnly.filter((entry) => entry.primaryLevel === 'CET6')).toHaveLength(271);

		// Examples of all three ECDICT-only shapes.
		expect(byKey.get('acceleration')).toMatchObject({ memberships: ['CET4'], primaryLevel: 'CET4' });
		expect(byKey.get('biotech')).toMatchObject({ memberships: ['CET6'], primaryLevel: 'CET6' });
		expect(byKey.get(normalizeWord('B.C.'))).toMatchObject({ memberships: ['CET4'], primaryLevel: 'CET4' });
	});

	it('has no duplicate normalized headwords and every entry has a non-empty, ordered membership', () => {
		const keys = data.words.map((entry) => normalizeWord(entry.word));
		expect(new Set(keys).size).toBe(keys.length);
		expect(keys.every(Boolean)).toBe(true);

		const badDefinitions = data.words.filter((entry) => entry.definition.trim().length === 0).map((entry) => entry.word);
		expect(badDefinitions).toEqual([]);

		const badMemberships = data.words.filter((entry) => {
			if (entry.memberships.length === 0) return true;
			if (entry.primaryLevel !== entry.memberships[0]) return true;
			if (new Set(entry.memberships).size !== entry.memberships.length) return true;
			const indices = entry.memberships.map((level) => LEVELS.indexOf(level));
			return indices.some((index, position) => index < 0 || (position > 0 && index <= indices[position - 1]));
		});
		expect(badMemberships.map((entry) => entry.word)).toEqual([]);
	});

	it('keeps the COCA facts and exact-spelling frequency keys', () => {
		expect(freqByKey.get('abandon')).toEqual({ rank: 2195, total: 16540 });
		expect(freqByKey.get('abacus')).toEqual({ rank: 34578, total: 154 });
		expect(freqByKey.get('serendipity')).toEqual({ rank: 24935, total: 465 });
		expect(freqByKey.get('the')).toEqual({ rank: 1, total: 23782115 });
		expect(freqByKey.get('ad')).toEqual({ rank: 1757, total: 22744 });
		expect(freqByKey.get('a')).toEqual({ rank: 5, total: 10999596 });
		// Different spellings are not merged: "an" is absent and "A. D." has no key.
		expect(freqByKey.has('an')).toBe(false);
		expect(freqByKey.has('a. d.')).toBe(false);
		expect(freqByKey.has('a.d.')).toBe(false);
		expect(data.freq.every(([, rank, total]) => Number.isInteger(rank) && Number.isInteger(total) && rank >= 0 && total >= 0)).toBe(true);
	});
});
