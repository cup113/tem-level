import { describe, expect, it } from 'vitest';
import { handle } from '../src/hooks.server.ts';
import { POST as lookupPost } from '../src/routes/api/lookup/+server.ts';
import { GET as healthGet } from '../src/routes/healthz/+server.ts';
import {
	DELETE as mcpDelete,
	GET as mcpGet,
	HEAD as mcpHead,
	OPTIONS as mcpOptions,
	POST as mcpPost
} from '../src/routes/mcp/+server.ts';

function post(body: unknown, raw = false) {
	const request = new Request('http://localhost/api/lookup', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: raw ? String(body) : JSON.stringify(body)
	});
	return lookupPost({ request } as never);
}

describe('POST /api/lookup', () => {
	it('returns the server-side lexicon result with no-store', async () => {
		const response = await post({ word: '  AbAnDon  ' });
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toContain('application/json');
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toMatchObject({
			query: 'AbAnDon',
			word: 'abandon',
			inAnyList: true,
			primaryLevel: 'CET4',
			memberships: ['CET4', 'CET6', 'TEM4'],
			frequency: { rank: 2195, total: 16540 }
		});
	});

	it('returns 200 unlisted results for unknown words', async () => {
		const response = await post({ word: 'serendipity' });
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			query: 'serendipity',
			word: 'serendipity',
			inAnyList: false,
			primaryLevel: null,
			memberships: [],
			definition: '',
			frequency: { rank: 24935, total: 465 }
		});
	});

	it('rejects malformed requests and invalid words with 400', async () => {
		const invalidJson = await post('{', true);
		expect(invalidJson.status).toBe(400);
		expect(await invalidJson.json()).toEqual({ error: '请求格式不正确。' });

		for (const body of [{}, { word: '' }, { word: '   ' }, { word: 123 }, { word: '123' }, { word: ['abandon'] }]) {
			const response = await post(body);
			expect(response.status, JSON.stringify(body)).toBe(400);
			expect(await response.json()).toEqual({ error: '请输入英文单词。' });
		}

		const tooLong = await post({ word: 'a'.repeat(101) });
		expect(tooLong.status).toBe(400);
		const tooLongBody = (await tooLong.json()) as { error: string };
		expect(tooLongBody.error).toContain('100');

		const boundary = await post({ word: 'a'.repeat(100) });
		expect(boundary.status).toBe(200);
	});

	it('rejects a body that is not a JSON object', async () => {
		for (const body of ['"abandon"', '[]', 'null']) {
			const response = await post(body, true);
			expect(response.status, body).toBe(400);
			expect(await response.json()).toEqual({ error: '请求格式不正确。' });
		}
	});
});

describe('health and security headers', () => {
	it('GET /healthz is a small, uncached JSON check', async () => {
		const response = await healthGet({} as never);
		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toEqual({ status: 'ok', service: 'tem-level' });
	});

	it('adds security headers and dynamic no-store via hooks', async () => {
		for (const path of ['/api/lookup', '/mcp', '/healthz']) {
			const response = await handle({
				event: { url: new URL(`http://localhost${path}`) },
				resolve: async () => new Response('ok')
			} as never);
			expect(response.headers.get('x-content-type-options'), path).toBe('nosniff');
			expect(response.headers.get('referrer-policy'), path).toBe('no-referrer');
			expect(response.headers.get('x-frame-options'), path).toBe('DENY');
			expect(response.headers.get('permissions-policy'), path).toContain('camera=()');
			expect(response.headers.get('cache-control'), path).toBe('no-store');
		}

		const page = await handle({
			event: { url: new URL('http://localhost/') },
			resolve: async () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } })
		} as never);
		expect(page.headers.get('x-content-type-options')).toBe('nosniff');
		expect(page.headers.get('cache-control')).toBe('no-cache');
	});
});

describe('SvelteKit /mcp route wiring', () => {
	const event = (method: string, request: Request) => ({ request, method } as never);

	it('delegates GET and DELETE to the handler, which answers 405', async () => {
		for (const [method, handler] of [
			['GET', mcpGet],
			['DELETE', mcpDelete]
		] as const) {
			const request = new Request('http://127.0.0.1:3000/mcp', {
				method,
				headers: { host: '127.0.0.1:3000' }
			});
			const response = await handler(event(method, request));
			expect(response.status, method).toBe(405);
			expect(response.headers.get('allow')).toBe('POST');
			expect(response.headers.get('cache-control')).toBe('no-store');
		}
	});

	it('uses the default localhost allowlist and rejects a foreign Host with 403', async () => {
		const request = new Request('http://evil.example/mcp', {
			method: 'POST',
			headers: { host: 'evil.example', 'content-type': 'application/json' },
			body: '{}'
		});
		const response = await mcpPost(event('POST', request));
		expect(response.status).toBe(403);
		expect(await response.text()).toContain('Invalid Host');
	});

	it('delegates OPTIONS and HEAD to the MCP handler: JSON-RPC 405 with Allow: POST and no CORS', async () => {
		for (const [method, handler] of [
			['OPTIONS', mcpOptions],
			['HEAD', mcpHead]
		] as const) {
			const request = new Request('http://127.0.0.1:3000/mcp', {
				method,
				headers: {
					host: '127.0.0.1:3000',
					origin: 'http://127.0.0.1:3000',
					...(method === 'OPTIONS'
						? {
								'access-control-request-method': 'POST',
								'access-control-request-headers': 'content-type, accept'
							}
						: {})
				}
			});
			const response = await handler(event(method, request));
			expect(response.status, method).toBe(405);
			expect(response.headers.get('allow'), method).toBe('POST');
			expect(response.headers.get('content-type'), method).toContain('application/json');
			expect(response.headers.get('cache-control'), method).toBe('no-store');
			expect(response.headers.get('access-control-allow-origin'), method).toBeNull();
			expect(response.headers.get('access-control-allow-methods'), method).toBeNull();
			expect(await response.text(), method).toContain('Method not allowed.');
		}
	});
});
