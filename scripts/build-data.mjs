// Builds data/lexicon.json from the vendored sources in sources/.
//
//   sources/英语专业四八级词汇表.txt           headwords, "*"-starred = TEM8-only
//   sources/word-frequency-60000-english.csv   COCA ranks (UTF-8; the original
//                                              GB18030 dump is still accepted)
//   sources/ecdict-cet4-cet6.csv               ECDICT rows tagged cet4/cet6
//   sources/ecdict.meta.json                   pin, filter and hashes for ECDICT
//
// The build is offline: the 66 MB ECDICT upstream file is never read here. The
// vendored subset is checked against its recorded hash and row counts first.
// Every parse has exact guards, so a collapsed or drifted parse fails loudly
// instead of silently losing words.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SOURCE_TXT = resolve(ROOT, 'sources', '英语专业四八级词汇表.txt');
const SOURCE_COCA = resolve(ROOT, 'sources', 'word-frequency-60000-english.csv');
const SOURCE_ECDICT = resolve(ROOT, 'sources', 'ecdict-cet4-cet6.csv');
const SOURCE_ECDICT_META = resolve(ROOT, 'sources', 'ecdict.meta.json');
const OUT = resolve(ROOT, 'data', 'lexicon.json');

const LEVELS = ['CET4', 'CET6', 'TEM4', 'TEM8'];

// Pinned expectations. These are intentionally exact: a changed source, a
// parser regression, or a half-written file must stop the build.
const EXPECTED = {
	temEntries: 12740,
	tem4: 8740,
	tem8: 4000,
	temMerged: 284,
	temSkipped: 1,
	ecdictRows: 5805,
	ecdictCet4: 3849,
	ecdictCet6: 5407,
	ecdictOnly: 389,
	ecdictOnlyCet4: 17,
	ecdictOnlyCet6: 271,
	ecdictOnlyBoth: 101,
	total: 13129,
	frequency: 53795
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function fail(message) {
	throw new Error(`build-data: ${message}`);
}

function expectEqual(label, actual, expected) {
	if (actual !== expected) fail(`${label}: expected ${expected}, got ${actual}`);
}

// A part-of-speech tag inside the definition tail, e.g. "v." or "adj.".
const POS_RE = /(?:^|[^A-Za-z])((?:n|v|adj|adv|prep|conj|pron|art|int|num|abbre|aux|vt|vi)\.)(?=\s|[\u4e00-\u9fff]|$)/;
const CJK_RE = /[\u4e00-\u9fff]/;
const POS_ONLY = /^(?:n|v|adj|adv|prep|conj|pron|art|int|num|abbre|aux|vt|vi)\.$/;
const POS_TAIL = /\s(?:n|v|adj|adv|prep|conj|pron|art|int|num|abbre|aux|vt|vi)\.$/;

// Genuine lowercase multiword headwords in this pinned source. Every other
// all-lowercase, space-separated head is a group of variant spellings (the
// source forgot the comma on these lines, e.g. "authorise authorize").
const TRUE_MULTIWORD_HEADS = new Set([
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
	'zip code'
]);

// Head forms that are not a simple optional-parenthesis variant. These are
// the only three the pinned source needs interpreted by hand.
const HEAD_VARIANTS = new Map([
	// "judg(e) ment" has a stray space after the optional "e".
	['judg(e) ment', ['judgment', 'judgement']],
	// "coup d'é tat(s)" has a stray space and an optional plural "s".
	["coup d'é tat(s)", ["coup d'état", "coup d'états"]],
	// "(n)" is not optional in the real spelling; do not emit "questionaire".
	['question(n)aire', ['questionnaire']]
]);

function stripHeadNumber(value) {
	return value.trim().replace(/\s+\d+$/, '').trim();
}

/** Split commas only at the top level, so "(worse, worst)" stays one item. */
function splitHeadAliases(text) {
	const parts = [];
	let depth = 0;
	let start = 0;
	for (let index = 0; index < text.length; index += 1) {
		const char = text[index];
		if (char === '(') depth += 1;
		else if (char === ')') depth = Math.max(0, depth - 1);
		else if ((char === ',' || char === '，') && depth === 0) {
			parts.push(text.slice(start, index));
			start = index + 1;
		}
	}
	parts.push(text.slice(start));
	return parts;
}

/**
 * Expand a head part's optional spelling. "afterward(s)" becomes afterward and
 * afterwards; "council(l)or" becomes councilor and councillor. Parentheses
 * holding grammatical notes such as "bad(worse, worst)" only leave the base
 * spelling. A few irregular forms are handled by HEAD_VARIANTS above.
 */
function expandParentheticalHead(part) {
	const override = HEAD_VARIANTS.get(part);
	if (override) return [...override];
	const match = /^(.*?)\(([^()]*)\)(.*)$/.exec(part);
	if (!match) return [part];
	const before = match[1].trimEnd();
	const inner = match[2].trim();
	const after = match[3];
	if (/^[a-z]+$/.test(inner) && !/^\s/.test(after)) {
		return [...new Set([`${before}${after}`.trim(), `${before}${inner}${after}`.trim()])];
	}
	return [before.replace(/\s+/g, ' ').trim()];
}

/**
 * A lowercase word-group that is not a known phrase is a set of variants:
 * "authorise authorize", "carcass  carcase", "paralyse paralyze". Phrase
 * heads are kept whole, and heads with periods, apostrophes, accents or
 * hyphens are never split here.
 */
function splitVariantWords(variant) {
	const collapsed = variant.trim().replace(/\s+/g, ' ');
	if (!collapsed.includes(' ') || TRUE_MULTIWORD_HEADS.has(collapsed)) return [collapsed];
	const tokens = collapsed.split(' ');
	if (tokens.every((token) => /^[a-z]+$/.test(token))) return tokens;
	return [collapsed];
}

/** All real spellings carried by the text before the pronunciation bracket. */
function headVariantsOf(headRegion) {
	const variants = [];
	for (const rawPart of splitHeadAliases(headRegion)) {
		const part = stripHeadNumber(rawPart);
		if (!part) continue;
		for (const expanded of expandParentheticalHead(part)) {
			for (const word of splitVariantWords(stripHeadNumber(expanded))) {
				const cleaned = word.trim().replace(/\s+/g, ' ');
				if (cleaned) variants.push(cleaned);
			}
		}
	}
	return [...new Set(variants)];
}

/**
 * Separate the head region from the pronunciation/definition tail.
 *
 * Lines with a bracketed pronunciation are easy: everything before the first
 * "[" is the head. Lines without one (a known upstream defect) start with the
 * headword and then give the pronunciation directly, e.g.
 * "casino kəˈsiːnəʊ /n. 赌场". For those, the first token (or a spaced
 * initialism such as "e. g.") is the head, never the first syllable of the
 * pronunciation. This is deliberately narrower than a general regex because
 * the source also contains true phrases and hyphenated heads.
 */
function extractHeadAndRest(body) {
	const bracket = body.indexOf('[');
	if (bracket !== -1) {
		return { headRegion: body.slice(0, bracket).trim(), rest: body.slice(bracket) };
	}
	const initialism = /^(?:[A-Za-z]\.\s*)+/.exec(body);
	if (initialism) {
		return {
			headRegion: initialism[0].trim().replace(/\s+/g, ' '),
			rest: body.slice(initialism[0].length)
		};
	}
	const first = /^[A-Za-z][A-Za-z0-9'’\-]*/.exec(body);
	if (!first) return { headRegion: '', rest: body };
	return { headRegion: first[0], rest: body.slice(first[0].length) };
}

/** Strip the phonetics and the leading POS noise; keep the definition. */
function definitionOf(rest) {
	let s = rest.trim();
	if (s.startsWith('[')) {
		const end = s.indexOf(']');
		s = end === -1 ? '' : s.slice(end + 1).trim();
	}
	// Where does the definition actually start? First POS tag, first CJK, or a
	// parenthetical gloss such as "(abbre for Anno Domini)".
	let start = -1;
	const pos = POS_RE.exec(s);
	if (pos) start = pos.index + pos[0].indexOf(pos[1]);
	const cjk = s.search(CJK_RE);
	if (cjk !== -1 && (start === -1 || cjk < start)) start = cjk;
	const paren = s.indexOf('(');
	if (paren !== -1 && (start === -1 || paren < start)) start = paren;
	if (start > 0) s = s.slice(start);
	return s
		.replace(/^[\s/·]+/, '')
		// A second pronunciation slipped into the definition: "[əˈbjuːs]". Brackets
		// holding Chinese are idioms and stay.
		.replace(/\[[^\]\u4e00-\u9fff]{0,48}\]/g, ' ')
		// "(s)" / "(al)" suffix markers left over from a headword.
		.replace(/^\([a-z]{1,2}\)\s*/i, '')
		.replace(/\s+/g, ' ')
		// Source typos: "v. . 1." and "(abbre …)n.".
		.replace(/(\b(?:n|v|adj|adv|prep)\.)\s+\.\s*/g, '$1 ')
		.replace(/\)(?=(?:n|v|adj|adv|prep)\.)/g, ') ')
		.trim();
}

/**
 * Parse the TEM syllabus. The original rules still apply: numbered homographs
 * merge, comma-separated spellings become separate rows, and a TEM4 sense wins
 * over a TEM8 alias. In addition, space-separated and parenthetical variant
 * spellings become their own rows, while true phrases (A. D., ad hoc, Grand
 * Prix, ...) stay whole. Returns [word, level, definition].
 */
function parseSyllabus(text) {
	const rows = new Map();
	let merged = 0;
	let skipped = 0;
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('* 表示')) continue;
		const star = line.startsWith('*');
		const body = (star ? line.slice(1) : line).trim();

		const { headRegion, rest } = extractHeadAndRest(body);
		// One damaged line begins "v. 1. (日月等)…" with the headword gone.
		if (!headRegion || !/[A-Za-z]/.test(headRegion) || POS_ONLY.test(headRegion) || /^(?:n|v|adj|adv|prep|conj|pron|art)\.\s*\d/.test(headRegion)) {
			skipped += 1;
			continue;
		}

		const variants = headVariantsOf(headRegion).filter(
			(word) => /[A-Za-z]/.test(word) && !POS_ONLY.test(word) && !POS_TAIL.test(word) && !/[()[\]/]/.test(word)
		);
		if (variants.length === 0) {
			skipped += 1;
			continue;
		}

		const def = definitionOf(rest);
		if (!def) {
			skipped += 1;
			continue;
		}
		const level = star ? 'TEM8' : 'TEM4';
		for (const word of variants) {
			const key = normalizeWord(word);
			if (!key) continue;
			const seen = rows.get(key);
			if (!seen) {
				rows.set(key, [word, level, def]);
			} else {
				if (!seen[2].includes(def)) seen[2] += `；${def}`;
				if (level === 'TEM4') seen[1] = 'TEM4';
				merged += 1;
			}
		}
	}
	return { rows: [...rows.values()], skipped, merged };
}

function decodeCsv(buffer) {
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
	} catch {
		// The original frequency file is a GB18030 Excel export; keep accepting it.
		return new TextDecoder('gb18030').decode(buffer);
	}
}

/**
 * Parse COCA ranks exactly as the original build did: one representative
 * spelling per punctuation/case-insensitive group, the lowest rank winning.
 * Lookup still matches the representative spelling (and only that spelling)
 * after trim/lowercase/whitespace normalisation.
 */
function parseFrequencies(buffer) {
	const text = decodeCsv(buffer);
	const best = new Map();
	let rows = 0;
	for (const line of text.split(/\r?\n/).slice(1)) {
		if (!line.trim()) continue;
		const cells = line.split(',');
		if (cells.length < 4) continue;
		const rank = Number(cells[0]);
		if (!Number.isFinite(rank)) continue;
		// The word column sometimes wraps a lemma in parentheses: "  (abbey)".
		const word = cells[2].trim().replace(/^\((.*)\)$/, '$1').trim();
		if (!word) continue;
		rows += 1;
		const key = word.toLowerCase().replace(/[.'\s-]/g, '');
		const total = Number(cells[3]) || 0;
		const prev = best.get(key);
		if (!prev || rank < prev[0]) best.set(key, [word, rank, total]);
	}
	const list = [...best.values()].sort((a, b) => a[1] - b[1]);
	return { rows, list };
}

/** Trim, lowercase and collapse whitespace. Keep in step with src/lib/levels.ts. */
function normalizeWord(word) {
	return String(word ?? '')
		.trim()
		.toLowerCase()
		.replace(/\s+/g, ' ');
}

/**
 * Make ECDICT's translation column readable in the page: its line breaks are
 * stored as literal "\n" escape pairs, and its senses use ASCII punctuation.
 * Keep every sense, join lines with "；", and leave the Chinese text intact.
 */
function normalizeEcdictTranslation(raw) {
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

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

const ecdictMeta = JSON.parse(readFileSync(SOURCE_ECDICT_META, 'utf8'));
const ecdictBytes = readFileSync(SOURCE_ECDICT);
expectEqual('ECDICT subset bytes', ecdictBytes.length, ecdictMeta.vendored.bytes);
expectEqual('ECDICT subset SHA-256', sha256(ecdictBytes), ecdictMeta.vendored.sha256);
if (ecdictMeta.commit !== '39cfb9672c0906b63569e0453c2e6abfb9ab182a') {
	fail('ECDICT commit pin changed; update the fetch script and this guard together');
}
if (ecdictMeta.license?.spdx !== 'MIT') fail('ECDICT licence is expected to be MIT');

const syllabus = parseSyllabus(readFileSync(SOURCE_TXT, 'utf8').replace(/^\uFEFF/, ''));
expectEqual('TEM entries', syllabus.rows.length, EXPECTED.temEntries);
expectEqual('TEM merged aliases', syllabus.merged, EXPECTED.temMerged);
expectEqual('TEM skipped lines', syllabus.skipped, EXPECTED.temSkipped);
const tem4Count = syllabus.rows.filter((row) => row[1] === 'TEM4').length;
const tem8Count = syllabus.rows.filter((row) => row[1] === 'TEM8').length;
expectEqual('TEM4 entries', tem4Count, EXPECTED.tem4);
expectEqual('TEM8 entries', tem8Count, EXPECTED.tem8);

// CSV parsing, not line splitting: a quoted field may contain a newline or an
// escaped quote. All 13 columns are retained.
let ecdictRecords;
try {
	ecdictRecords = parse(ecdictBytes, {
		columns: true,
		bom: true,
		skip_empty_lines: true,
		relax_column_count: false
	});
} catch (error) {
	fail(`ECDICT subset is not a valid CSV: ${error.message}`);
}
expectEqual('ECDICT rows', ecdictRecords.length, EXPECTED.ecdictRows);
for (const [index, record] of ecdictRecords.entries()) {
	const keys = Object.keys(record);
	if (keys.length !== 13) fail(`ECDICT row ${index + 1} has ${keys.length} columns, expected 13`);
}
if (ecdictRecords.some((record) => !String(record.word ?? '').trim())) {
	fail('ECDICT subset contains a row with an empty word');
}

const ecdict = new Map();
let ecdicCet4 = 0;
let ecdicCet6 = 0;
let ecdicBoth = 0;
for (const record of ecdictRecords) {
	const tags = String(record.tag ?? '')
		.trim()
		.split(/\s+/)
		.filter(Boolean);
	const hasCet4 = tags.includes('cet4');
	const hasCet6 = tags.includes('cet6');
	if (!hasCet4 && !hasCet6) fail(`ECDICT row ${record.word} has no CET tag in the vendored subset`);
	if (hasCet4) ecdicCet4 += 1;
	if (hasCet6) ecdicCet6 += 1;
	if (hasCet4 && hasCet6) ecdicBoth += 1;
	const word = String(record.word).trim();
	const key = normalizeWord(word);
	if (!key) fail('ECDICT subset has an empty normalised headword');
	if (ecdict.has(key)) fail(`ECDICT subset has duplicate normalised headword ${JSON.stringify(key)}`);
	const definition = normalizeEcdictTranslation(record.translation);
	if (!definition) fail(`ECDICT row ${JSON.stringify(word)} has an empty translation`);
	if (!CJK_RE.test(definition)) fail(`ECDICT row ${JSON.stringify(word)} has no Chinese text`);
	ecdict.set(key, {
		word,
		memberships: [...(hasCet4 ? ['CET4'] : []), ...(hasCet6 ? ['CET6'] : [])],
		definition
	});
}
expectEqual('ECDICT cet4 Rows', ecdicCet4, EXPECTED.ecdictCet4);
expectEqual('ECDICT cet6 Rows', ecdicCet6, EXPECTED.ecdictCet6);
expectEqual('ECDICT cet4+cet6 rows', ecdicBoth, ecdictMeta.filter.cet4AndCet6Rows);
expectEqual('ECDICT unique normalised words', ecdict.size, EXPECTED.ecdictRows);

const freq = parseFrequencies(readFileSync(SOURCE_COCA));
expectEqual('COCA unique lemmas', freq.list.length, EXPECTED.frequency);
if (freq.list.length < 45_000) fail(`frequency parse collapsed: ${freq.list.length} keys`);

// ---------------------------------------------------------------------------
// Merge: memberships are multi-label, ordered CET4 > CET6 > TEM4 > TEM8.
// A word's definition comes from ECDICT when it carries a CET tag; TEM-only
// words keep the TEM definition. Unlisted words are not in this dataset.
// ---------------------------------------------------------------------------
const words = new Map();

for (const [word, level, definition] of syllabus.rows) {
	const key = normalizeWord(word);
	if (!key) fail('TEM row has an empty normalised headword');
	if (words.has(key)) fail(`duplicate TEM headword ${JSON.stringify(key)}`);
	const ecdictEntry = ecdict.get(key);
	const memberships = [...(ecdictEntry ? ecdictEntry.memberships : []), level];
	const chosenDefinition = ecdictEntry ? ecdictEntry.definition : definition;
	if (!chosenDefinition.trim()) fail(`empty definition for ${JSON.stringify(word)}`);
	words.set(key, {
		word,
		memberships,
		primaryLevel: memberships[0],
		definition: chosenDefinition
	});
}

let ecdictOnly = 0;
let ecdictOnlyCet4 = 0;
let ecdictOnlyCet6 = 0;
let ecdictOnlyBoth = 0;
for (const [key, entry] of ecdict) {
	if (words.has(key)) continue;
	ecdictOnly += 1;
	if (entry.memberships.length === 1 && entry.memberships[0] === 'CET4') ecdictOnlyCet4 += 1;
	else if (entry.memberships.length === 1 && entry.memberships[0] === 'CET6') ecdictOnlyCet6 += 1;
	else ecdictOnlyBoth += 1;
	words.set(key, {
		word: entry.word,
		memberships: entry.memberships,
		primaryLevel: entry.memberships[0],
		definition: entry.definition
	});
}
expectEqual('ECDICT-only entries', ecdictOnly, EXPECTED.ecdictOnly);
expectEqual('ECDICT-only CET4 entries', ecdictOnlyCet4, EXPECTED.ecdictOnlyCet4);
expectEqual('ECDICT-only CET6 entries', ecdictOnlyCet6, EXPECTED.ecdictOnlyCet6);
expectEqual('ECDICT-only CET4+CET6 entries', ecdictOnlyBoth, EXPECTED.ecdictOnlyBoth);
expectEqual('total entries', words.size, EXPECTED.total);

// Every vendored ECDICT row must be represented, with both its CET memberships
// and all its TEM memberships, in priority order.
for (const [key, entry] of ecdict) {
	const merged = words.get(key);
	if (!merged) fail(`ECDICT row ${entry.word} was dropped from the dataset`);
	for (const membership of entry.memberships) {
		if (!merged.memberships.includes(membership)) {
			fail(`ECDICT row ${entry.word} lost membership ${membership}`);
		}
	}
	if (JSON.stringify(merged.memberships.slice(0, entry.memberships.length)) !== JSON.stringify(entry.memberships)) {
		fail(`ECDICT row ${entry.word} memberships are out of priority order`);
	}
}

const list = [...words.values()].sort((a, b) => {
	const left = normalizeWord(a.word);
	const right = normalizeWord(b.word);
	return left < right ? -1 : left > right ? 1 : 0;
});
if (list.some((entry) => !entry.definition.trim())) fail('at least one entry has an empty definition');

const values = [...words.values()];
const countByPrimary = Object.fromEntries(
	LEVELS.map((level) => [level, values.filter((entry) => entry.primaryLevel === level).length])
);
const countByMembership = Object.fromEntries(
	LEVELS.map((level) => [level, values.filter((entry) => entry.memberships.includes(level)).length])
);

const payload = {
	schemaVersion: 1,
	levels: LEVELS,
	sources: {
		ecdict: {
			repository: ecdictMeta.repository,
			commit: ecdictMeta.commit,
			rawFile: ecdictMeta.upstream.file,
			rawUrl: ecdictMeta.upstream.url,
			rawSha256: ecdictMeta.upstream.sha256,
			subsetFile: ecdictMeta.vendored.file,
			subsetSha256: ecdictMeta.vendored.sha256,
			license: ecdictMeta.license.spdx,
			rows: ecdictRecords.length,
			cet4Rows: ecdicCet4,
			cet6Rows: ecdicCet6
		},
		tem: { file: '英语专业四八级词汇表.txt', entries: syllabus.rows.length, license: 'unresolved' },
		coca: { file: 'word-frequency-60000-english.csv', entries: freq.list.length, license: 'unresolved' }
	},
	stats: {
		totalWords: list.length,
		temEntries: syllabus.rows.length,
		tem4: tem4Count,
		tem8: tem8Count,
		ecdictRows: ecdictRecords.length,
		ecdictCet4: ecdicCet4,
		ecdictCet6: ecdicCet6,
		ecdictOnly,
		ecdictOnlyCet4,
		ecdictOnlyCet6,
		ecdictOnlyBoth,
		frequencyEntries: freq.list.length
	},
	words: list,
	freq: freq.list
};

mkdirSync(dirname(OUT), { recursive: true });
const serialized = `${JSON.stringify(payload)}\n`;
writeFileSync(OUT, serialized, 'utf8');

const covered = new Set(freq.list.map((row) => normalizeWord(row[0])));
const missingRank = list.filter((entry) => !covered.has(normalizeWord(entry.word))).length;
console.log(
	`lexicon   ${list.length} entries (CET4 ${countByMembership.CET4} / CET6 ${countByMembership.CET6} / TEM4 ${countByMembership.TEM4} / TEM8 ${countByMembership.TEM8})`
);
console.log(
	`primary   ${LEVELS.map((level) => `${level} ${countByPrimary[level]}`).join(' / ')}; memberships are multi-label`
);
console.log(
	`ecdict    ${ecdictRecords.length} rows (cet4 ${ecdictRecords.filter((r) => String(r.tag).split(/\s+/).includes('cet4')).length} / cet6 ${ecdictRecords.filter((r) => String(r.tag).split(/\s+/).includes('cet6')).length}); ${ecdictOnly} new words beyond TEM (cet4-only ${ecdictOnlyCet4}, cet6-only ${ecdictOnlyCet6}, both ${ecdictOnlyBoth})`
);
console.log(
	`tem       ${syllabus.rows.length} entries (TEM4 ${tem4Count} / TEM8 ${tem8Count}), ${syllabus.merged} homographs merged, ${syllabus.skipped} lines skipped`
);
console.log(
	`frequency ${freq.list.length} unique lemmas from ${freq.rows} rows, ${missingRank} listed words without a rank`
);
console.log(`wrote     ${OUT} (${(Buffer.byteLength(serialized) / 1024 / 1024).toFixed(2)} MB)`);
