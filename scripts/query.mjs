// CLI twin of the page, using the same server-side lexicon index.
//   node scripts/query.mjs abandon abacus serendipity
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.env.LEXICON_PATH ??= resolve(ROOT, 'data', 'lexicon.json');

// Node 24 can import the erasable TypeScript modules directly; the lexicon
// module reads LEXICON_PATH (set above) instead of assuming the cwd.
const { lookupWord } = await import('../src/lib/server/lexicon.ts');
const { validateWord } = await import('../src/lib/levels.ts');

const words = process.argv.slice(2);
if (words.length === 0) {
	console.error('usage: node scripts/query.mjs <word> [word ...]');
	process.exit(2);
}

const rank = (n) => `#${n.toLocaleString('en-US')}`;
for (const raw of words) {
	const checked = validateWord(raw);
	if (!checked.ok) {
		console.error(`invalid word: ${JSON.stringify(raw)}`);
		process.exitCode = 2;
		continue;
	}
	const hit = lookupWord(checked.query);
	if (!hit) continue;
	const freq = hit.frequency
		? `${rank(hit.frequency.rank)} (${hit.frequency.total.toLocaleString('en-US')})`
		: '—';
	console.log(`${hit.word}  [${hit.primaryLevel ?? '未收录'}]  freq ${freq}`);
	console.log(`  归属 ${hit.memberships.length ? hit.memberships.join(' > ') : '—'}`);
	console.log(`  ${hit.definition || '（无释义）'}`);
}
