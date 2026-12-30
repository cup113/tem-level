import type { RequestHandler } from './$types';
import { MAX_WORD_LENGTH, validateWord } from '../../../lib/levels.ts';
import { lookupWord } from '../../../lib/server/lexicon.ts';

const NO_STORE = { 'cache-control': 'no-store' };

function json(body: unknown, status = 200): Response {
	return Response.json(body, { status, headers: NO_STORE });
}

function messageFor(reason: 'not_string' | 'empty' | 'too_long' | 'no_letters'): string {
	if (reason === 'too_long') return `输入过长，请控制在 ${MAX_WORD_LENGTH} 个字符以内。`;
	return '请输入英文单词。';
}

export const POST: RequestHandler = async ({ request }) => {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: '请求格式不正确。' }, 400);
	}
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		return json({ error: '请求格式不正确。' }, 400);
	}

	const checked = validateWord((body as { word?: unknown }).word);
	if (!checked.ok) return json({ error: messageFor(checked.reason) }, 400);

	// Well-formed but unknown words get a normal 200 unlisted result.
	const hit = lookupWord(checked.query);
	if (!hit) return json({ error: messageFor('empty') }, 400);
	return json(hit);
};
