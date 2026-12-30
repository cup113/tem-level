// Build-time guard: the generated lexicon is server-only. Run after `vite
// build`; fails if any client asset contains lexicon definitions, a lexicon
// file name, or an implausibly large payload.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const CLIENT = resolve(ROOT, 'build', 'client');
const MAX_BYTES = 512 * 1024;

function fail(message) {
	throw new Error(`verify-client: ${message}`);
}

if (!existsSync(CLIENT)) fail('build/client does not exist; run "vite build" first');

function walk(dir) {
	const files = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) files.push(...walk(path));
		else if (entry.isFile()) files.push(path);
	}
	return files;
}

const lexicon = JSON.parse(readFileSync(resolve(ROOT, 'data', 'lexicon.json'), 'utf8'));
const words = new Map(lexicon.words.map((entry) => [entry.word, entry]));
// Definitions that exist only in the server-side lexicon. A handful of
// representative entries (an ECDICT-only word, a TEM-only word, a merged
// word) catches both inlining the JSON and importing the loader into a
// client chunk.
const sentinels = ['abandon', 'ability', 'abacus', 'biotech', 'B.C.']
	.map((word) => words.get(word)?.definition)
	.filter(Boolean);
if (sentinels.length < 4) fail(`expected representative lexicon definitions, found ${sentinels.length}`);

function unicodeEscaped(text) {
	return [...text]
		.map((char) => {
			const code = char.codePointAt(0);
			if (code === undefined || code < 0x80) return char;
			return `\\u${code.toString(16).padStart(4, '0')}`;
		})
		.join('');
}

const files = walk(CLIENT);
let largest = { path: '', size: 0 };
for (const file of files) {
	const name = relative(CLIENT, file);
	const size = statSync(file).size;
	if (size > largest.size) largest = { path: name, size };
	if (size > MAX_BYTES) fail(`${name} is ${(size / 1024).toFixed(0)} KiB, above the ${MAX_BYTES / 1024} KiB client budget`);
	if (/lexicon/i.test(name)) fail(`client asset name "${name}" looks like the lexicon`);

	// Only text-like assets can carry the data; images are skipped by extension.
	if (!/\.(js|mjs|css|html|json|txt|svg|map)$/i.test(name)) continue;
	const text = readFileSync(file, 'utf8');
	for (const definition of sentinels) {
		if (text.includes(definition) || text.includes(unicodeEscaped(definition))) {
			fail(`${name} contains lexicon definition text (${JSON.stringify(definition.slice(0, 24))}…)`);
		}
	}
	if (text.includes('"schemaVersion"') && text.includes('"memberships"')) {
		fail(`${name} looks like an inlined lexicon payload`);
	}
}

console.log(
	`verify-client: ok — ${files.length} client assets, largest ${largest.path} ${(largest.size / 1024).toFixed(1)} KiB, no lexicon data`
);
