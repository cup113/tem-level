// Rebuilds the vendored ECDICT subset from the pinned upstream file.
//
//   pnpm fetch:ecdict                 download (or reuse .cache/ecdict/ecdict.csv)
//   pnpm fetch:ecdict -- --raw FILE   filter a local copy of the pinned raw file
//
// The raw 66 MB file is never committed. Everything is pinned: the commit, the
// upstream SHA-256, the licence SHA-256, the row counts, and the SHA-256 of the
// filtered CSV. Only rows whose tag column contains cet4 or cet6 as a
// whitespace-separated token are kept; all 13 columns are preserved, in the
// original row order, with minimal CSV quoting and LF line endings.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const COMMIT = '39cfb9672c0906b63569e0453c2e6abfb9ab182a';
const RAW_URL = `https://raw.githubusercontent.com/skywind3000/ECDICT/${COMMIT}/ecdict.csv`;
const LICENSE_URL = `https://raw.githubusercontent.com/skywind3000/ECDICT/${COMMIT}/LICENSE`;
const RAW_SHA256 = 'd1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc';
const LICENSE_SHA256 = 'f8552dd246f61a4e064569eae6194a01c6b3d63b03bf27c6ca863593c549ed0f';
const SUBSET_SHA256 = '637bbfd975256777aa86eb2bccbc85577dfc163a11f67be57784d56a5306d66b';
const EXPECTED_ROWS = 5805;
const EXPECTED_CET4 = 3849;
const EXPECTED_CET6 = 5407;
const CACHE = resolve(ROOT, '.cache', 'ecdict');
const RAW_CACHE = resolve(CACHE, 'ecdict.csv');
const SUBSET = resolve(ROOT, 'sources', 'ecdict-cet4-cet6.csv');
const LICENSE_OUT = resolve(ROOT, 'sources', 'ECDICT.LICENSE');

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function fail(message) {
	throw new Error(`fetch-ecdict: ${message}`);
}

async function download(url) {
	const response = await fetch(url, { redirect: 'follow' });
	if (!response.ok) fail(`${url} answered HTTP ${response.status}`);
	return Buffer.from(await response.arrayBuffer());
}

function rawFileArgument() {
	const index = process.argv.indexOf('--raw');
	if (index === -1) return null;
	const value = process.argv[index + 1];
	if (!value) fail('--raw needs a path to ecdict.csv');
	return resolve(process.cwd(), value);
}

async function main() {
	const rawArg = rawFileArgument();
	let raw;
	if (rawArg) {
		raw = readFileSync(rawArg);
	} else {
		if (existsSync(RAW_CACHE) && sha256(readFileSync(RAW_CACHE)) === RAW_SHA256) {
			raw = readFileSync(RAW_CACHE);
			console.log(`raw       ${RAW_CACHE} (cached, sha256 matches)`);
		} else {
			console.log(`downloading ${RAW_URL}`);
			raw = await download(RAW_URL);
			mkdirSync(CACHE, { recursive: true });
			writeFileSync(RAW_CACHE, raw);
			console.log(`raw       ${RAW_CACHE} (${(raw.length / 1024 / 1024).toFixed(1)} MB)`);
		}
	}
	if (sha256(raw) !== RAW_SHA256) {
		fail(`raw ecdict.csv SHA-256 mismatch: got ${sha256(raw)}, expected ${RAW_SHA256} (wrong commit or changed upstream)`);
	}
	console.log(`raw       sha256 ${RAW_SHA256} ok`);

	let license = null;
	if (!rawArg) {
		license = await download(LICENSE_URL);
		if (sha256(license) !== LICENSE_SHA256) {
			fail(`ECDICT LICENSE SHA-256 mismatch: got ${sha256(license)}, expected ${LICENSE_SHA256}`);
		}
		console.log(`license   sha256 ${LICENSE_SHA256} ok`);
	} else {
		const existing = resolve(ROOT, 'sources', 'ECDICT.LICENSE');
		if (existsSync(existing)) {
			license = readFileSync(existing);
			if (sha256(license) !== LICENSE_SHA256) {
				fail(`vendored sources/ECDICT.LICENSE SHA-256 mismatch (expected ${LICENSE_SHA256})`);
			}
			console.log('license   existing sources/ECDICT.LICENSE matches the pin');
		}
	}

	let records;
	try {
		records = parse(raw, { bom: true, skip_empty_lines: true, relax_column_count: false });
	} catch (error) {
		fail(`raw ecdict.csv is not valid CSV: ${error.message}`);
	}
	if (records.length < 2) fail('raw ecdict.csv is empty');
	const header = records[0];
	if (header.length !== 13) fail(`expected 13 columns, got ${header.length}`);
	const tagColumn = header.indexOf('tag');
	if (tagColumn === -1) fail('the tag column is missing');
	const cet4 = records.filter((row) => String(row[tagColumn]).split(/\s+/).includes('cet4')).length;
	const cet6 = records.filter((row) => String(row[tagColumn]).split(/\s+/).includes('cet6')).length;
	const rows = records.filter((row) => {
		const tags = String(row[tagColumn]).split(/\s+/);
		return tags.includes('cet4') || tags.includes('cet6');
	});
	if (rows.length !== EXPECTED_ROWS) fail(`filtered row count ${rows.length}, expected ${EXPECTED_ROWS}`);
	if (cet4 !== EXPECTED_CET4) fail(`cet4 row count ${cet4}, expected ${EXPECTED_CET4}`);
	if (cet6 !== EXPECTED_CET6) fail(`cet6 row count ${cet6}, expected ${EXPECTED_CET6}`);

	// The header row plus the filtered rows, exactly as the original Python
	// filter wrote them: minimal quoting, "\n" between records, no trailing
	// newline. csv-stringify reproduces those bytes.
	const output = Buffer.from(stringify([header, ...rows], { record_delimiter: '\n' }), 'utf8');
	const outputHash = sha256(output);
	if (outputHash !== SUBSET_SHA256) {
		fail(`filtered subset SHA-256 mismatch: got ${outputHash}, expected ${SUBSET_SHA256}`);
	}
	writeFileSync(SUBSET, output);
	console.log(
		`subset    ${SUBSET} — ${rows.length} rows (cet4 ${cet4}, cet6 ${cet6}), ${output.length} bytes, sha256 ${outputHash}`
	);
	if (license) {
		writeFileSync(LICENSE_OUT, license);
		console.log(`license   wrote ${LICENSE_OUT}`);
	}
	console.log('done      raw file stays under .cache/ and is not part of the repository build');
}

await main();
