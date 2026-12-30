import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import {
	mcpAllowlistsFromEnv,
	normalizeAllowlistEntry,
	resolveMcpPublicOrigin
} from '../src/lib/server/mcp.ts';
import type { McpLookupResult } from '../src/lib/types.ts';
import { rawRequest, startMcpServer, type McpTestServer } from './helpers/mcp-http.ts';

const MODERN_VERSION = '2026-07-28';
const MODERN_ENVELOPE = {
	'io.modelcontextprotocol/protocolVersion': MODERN_VERSION,
	'io.modelcontextprotocol/clientCapabilities': {}
};

function textOf(result: { content?: unknown }): string {
	const blocks = Array.isArray(result.content) ? (result.content as Array<{ type?: string; text?: string }>) : [];
	return blocks
		.filter((block) => block.type === 'text' && typeof block.text === 'string')
		.map((block) => block.text)
		.join('\n');
}

function structured<T>(result: { structuredContent?: unknown }): T {
	expect(result.structuredContent, 'structuredContent is required').toBeTruthy();
	return result.structuredContent as T;
}

/** A successful MCP tool result is one pretty JSON text block matching structuredContent. */
function parseResultJson<T>(result: { isError?: boolean; content?: unknown; structuredContent?: unknown }): T {
	expect(result.isError).not.toBe(true);
	expect(Array.isArray(result.content)).toBe(true);
	const blocks = result.content as Array<{ type?: string; text?: string }>;
	expect(blocks).toHaveLength(1);
	expect(blocks[0]?.type).toBe('text');
	const text = blocks[0]?.text ?? '';
	expect(text).toBe(JSON.stringify(result.structuredContent, null, 2));
	return JSON.parse(text) as T;
}

function expectMembershipFirstKeys(value: Record<string, unknown>): void {
	expect(Object.keys(value)).toEqual(['word', 'memberships', 'definition', 'frequency']);
	expect('primaryLevel' in value).toBe(false);
	expect('query' in value).toBe(false);
	expect('inAnyList' in value).toBe(false);
}

function hostHeader(server: McpTestServer): string {
	return `127.0.0.1:${server.port}`;
}

function legacyHeaders(server: McpTestServer): Record<string, string> {
	return {
		host: hostHeader(server),
		'content-type': 'application/json',
		accept: 'application/json, text/event-stream'
	};
}

function modernHeaders(server: McpTestServer, method: string, name?: string): Record<string, string> {
	return {
		...legacyHeaders(server),
		'mcp-protocol-version': MODERN_VERSION,
		'mcp-method': method,
		...(name ? { 'mcp-name': name } : {})
	};
}

function modernParams(params: Record<string, unknown> = {}): Record<string, unknown> {
	return { ...params, _meta: { ...MODERN_ENVELOPE } };
}

function expectSingleJsonResponse(response: { status: number; headers: Record<string, unknown>; body: string }): unknown {
	expect(response.status).toBe(200);
	expect(String(response.headers['content-type'] ?? '')).toContain('application/json');
	expect(String(response.headers['content-type'] ?? '')).not.toContain('text/event-stream');
	expect(response.body.startsWith('event:')).toBe(false);
	return JSON.parse(response.body);
}

function expectedIcon(server: McpTestServer, origin = `http://${hostHeader(server)}`) {
	return [{ src: `${origin}/favicon.svg`, mimeType: 'image/svg+xml', sizes: ['any'] }];
}

describe('MCP protocol over real HTTP with the official v2 client', () => {
	let server!: McpTestServer;
	let client!: Client;

	beforeAll(async () => {
		server = await startMcpServer({
			allowedHosts: ['127.0.0.1', 'localhost'],
			allowedOrigins: ['127.0.0.1', 'localhost']
		});
		client = new Client({ name: 'tem-level-tests', version: '0.0.1' });
		await client.connect(new StreamableHTTPClientTransport(new URL(server.url)));
	});

	afterAll(async () => {
		await client?.close();
		await server?.close();
	});

	it('lists both read-only tools with annotations, schemas and icons', async () => {
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name).sort()).toEqual(['lookup_word', 'lookup_words']);

		for (const tool of tools) {
			expect(tool.annotations).toMatchObject({
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false
			});
			expect(tool.description).toBeTruthy();
			expect(tool.outputSchema, `${tool.name} outputSchema`).toBeTruthy();
			expect(tool.icons).toEqual(expectedIcon(server));
		}

		const wordTool = tools.find((tool) => tool.name === 'lookup_word')!;
		expect(wordTool.inputSchema.required).toEqual(['word']);
		expect(Object.keys(wordTool.inputSchema.properties ?? {})).toEqual(['word']);
		expect(Object.keys(wordTool.outputSchema?.properties ?? {})).toEqual([
			'word',
			'memberships',
			'definition',
			'frequency'
		]);
		expect(Object.keys(wordTool.outputSchema?.properties ?? {})).not.toContain('primaryLevel');
		expect(Object.keys(wordTool.outputSchema?.properties ?? {})).not.toContain('query');
		expect(Object.keys(wordTool.outputSchema?.properties ?? {})).not.toContain('inAnyList');

		const wordsTool = tools.find((tool) => tool.name === 'lookup_words')!;
		expect(wordsTool.inputSchema.required).toEqual(['words']);
		expect(wordsTool.inputSchema.properties?.words).toMatchObject({
			type: 'array',
			items: { type: 'string' }
		});
		expect(Object.keys(wordsTool.outputSchema?.properties ?? {})).toEqual(['results']);
	});

	it('advertises serverInfo with title, description, websiteUrl and an absolute icon', () => {
		const info = client.getServerVersion();
		expect(info).toMatchObject({
			name: 'tem-level',
			version: '0.2.0',
			title: 'CET / TEM 词级查询',
			websiteUrl: `http://${hostHeader(server)}/`,
			icons: expectedIcon(server)
		});
		expect(info?.description).toBeTruthy();
		const instructions = client.getInstructions() ?? '';
		expect(instructions).toContain('membership-first JSON');
		expect(instructions).not.toContain('primaryLevel');
		expect(instructions).not.toContain('inAnyList');
	});

	it('lookup_word returns membership-first JSON, not the web API shape', async () => {
		const result = await client.callTool({ name: 'lookup_word', arguments: { word: '  AbAnDon  ' } });
		const data = parseResultJson<McpLookupResult>(result);
		expect(data).toEqual(structured<McpLookupResult>(result));
		expectMembershipFirstKeys(data as unknown as Record<string, unknown>);
		expect(data.word).toBe('abandon');
		expect(data.memberships).toEqual(['CET4', 'CET6', 'TEM4']);
		expect(data.definition).toContain('放弃');
		expect(data.definition).not.toContain('\\n');
		expect(data.frequency).toEqual({ rank: 2195, total: 16540 });
		const text = textOf(result);
		expect(text).not.toContain('primaryLevel');
		expect(text).not.toContain('inAnyList');
		expect(text).not.toContain('"query"');
	});

	it('lookup_word returns a valid unlisted JSON object, not an error', async () => {
		const result = await client.callTool({ name: 'lookup_word', arguments: { word: 'serendipity' } });
		const data = parseResultJson<McpLookupResult>(result);
		expect(data).toEqual(structured<McpLookupResult>(result));
		expectMembershipFirstKeys(data as unknown as Record<string, unknown>);
		expect(data).toEqual({
			word: 'serendipity',
			memberships: [],
			definition: '',
			frequency: { rank: 24935, total: 465 }
		});
	});

	it('lookup_words preserves input order and duplicates as pretty JSON', async () => {
		const result = await client.callTool({
			name: 'lookup_words',
			arguments: { words: ['abandon', 'zzzzqx', 'abacus', 'an', 'ABANDON'] }
		});
		const payload = parseResultJson<{ results: McpLookupResult[] }>(result);
		expect(payload).toEqual(structured<{ results: McpLookupResult[] }>(result));
		expect(Object.keys(payload)).toEqual(['results']);
		const { results } = payload;
		for (const entry of results) expectMembershipFirstKeys(entry as unknown as Record<string, unknown>);
		expect(results.map((entry) => entry.word)).toEqual(['abandon', 'zzzzqx', 'abacus', 'an', 'abandon']);
		expect(results.map((entry) => entry.memberships)).toEqual([
			['CET4', 'CET6', 'TEM4'],
			[],
			['TEM8'],
			['TEM4'],
			['CET4', 'CET6', 'TEM4']
		]);
		expect(results[1]).toMatchObject({ definition: '', frequency: null });
		expect(results[3].frequency).toBeNull();
		expect(results[4].frequency).toEqual({ rank: 2195, total: 16540 });
		expect(textOf(result)).toBe(JSON.stringify({ results }, null, 2));
	});

	it('enforces the 1-50 batch range', async () => {
		const fifty = Array.from({ length: 50 }, (_, index) => (index % 2 === 0 ? 'abandon' : 'abacus'));
		const ok = await client.callTool({ name: 'lookup_words', arguments: { words: fifty } });
		const payload = parseResultJson<{ results: McpLookupResult[] }>(ok);
		expect(payload.results).toHaveLength(50);
		expect(payload.results[0].word).toBe('abandon');
		expect(payload.results[49].word).toBe('abacus');

		const fiftyOne = await client.callTool({
			name: 'lookup_words',
			arguments: { words: Array.from({ length: 51 }, () => 'abandon') }
		});
		expect(fiftyOne.isError).toBe(true);
		expect(textOf(fiftyOne)).toContain('at most 50 items');

		const empty = await client.callTool({ name: 'lookup_words', arguments: { words: [] } });
		expect(empty.isError).toBe(true);
		expect(textOf(empty)).toContain('at least 1 item');
	});

	it('lookup_words serves recovered spellings, keeps phrases whole, and returns junk as unlisted', async () => {
		const corrected = ['casino', 'authorize', 'authorise', 'add-on', "coup d'état", 'ad hoc', 'A. D.'];
		const result = await client.callTool({ name: 'lookup_words', arguments: { words: corrected } });
		const payload = parseResultJson<{ results: McpLookupResult[] }>(result);
		expect(payload.results.map((entry) => entry.word)).toEqual([
			'casino',
			'authorize',
			'authorise',
			'add-on',
			"coup d'état",
			'ad hoc',
			'A. D.'
		]);
		expect(payload.results.map((entry) => entry.memberships)).toEqual([
			['TEM4'],
			['TEM4'],
			['TEM4'],
			['TEM8'],
			['TEM8'],
			['TEM8'],
			['TEM4']
		]);
		expect(payload.results.every((entry) => entry.definition.trim().length > 0)).toBe(true);

		// These malformed head fragments must not match; they are still
		// well-formed queries, so the answer is a valid unlisted object.
		const junk = ['casino k', 'add-on n.', 'chaotic / ke', "coup d'é tat", 'authorise authorize', 'judg'];
		const junkResult = await client.callTool({ name: 'lookup_words', arguments: { words: junk } });
		const junkPayload = parseResultJson<{ results: McpLookupResult[] }>(junkResult);
		expect(junkPayload.results.every((entry) => entry.memberships.length === 0 && entry.definition === '')).toBe(
			true
		);
	});

	it('rejects malformed tool input with an error result', async () => {
		const cases = [{ word: '' }, { word: '   ' }, { word: '123' }, { word: 'a'.repeat(101) }];
		for (const args of cases) {
			const result = await client.callTool({ name: 'lookup_word', arguments: args });
			expect(result.isError, JSON.stringify(args)).toBe(true);
			expect(textOf(result)).toContain('word is invalid');
			expect(result.structuredContent).toBeUndefined();
		}

		const badBatch = await client.callTool({ name: 'lookup_words', arguments: { words: ['abandon', ''] } });
		expect(badBatch.isError).toBe(true);
		expect(textOf(badBatch)).toContain('words[1] is invalid');

		const letterless = await client.callTool({ name: 'lookup_words', arguments: { words: ['abandon', '123'] } });
		expect(letterless.isError).toBe(true);
		expect(textOf(letterless)).toContain('Latin letter');

		const nonString = await client.callTool({ name: 'lookup_word', arguments: { word: 123 } as never });
		expect(nonString.isError).toBe(true);
		expect(textOf(nonString)).toContain('Input validation error');
	});

	it('answers GET and DELETE with 405 and only allows POST', async () => {
		for (const method of ['GET', 'DELETE']) {
			const response = await rawRequest(server.port, {
				method,
				headers: { host: hostHeader(server) }
			});
			expect(response.status, method).toBe(405);
			expect(response.headers.allow).toBe('POST');
			expect(response.headers['content-type']).toContain('application/json');
			expect(response.headers['cache-control']).toBe('no-store');
			expect(response.body).toContain('Method not allowed.');
		}
	});

	it('rejects a foreign Host and a foreign Origin before the protocol layer', async () => {
		const badHost = await rawRequest(server.port, {
			method: 'POST',
			headers: { host: 'evil.example', 'content-type': 'application/json' },
			body: '{}'
		});
		expect(badHost.status).toBe(403);
		expect(badHost.headers['cache-control']).toBe('no-store');
		expect(badHost.body).toContain('Invalid Host');

		const badOrigin = await rawRequest(server.port, {
			method: 'POST',
			headers: {
				host: hostHeader(server),
				origin: 'https://evil.example',
				'content-type': 'application/json'
			},
			body: '{}'
		});
		expect(badOrigin.status).toBe(403);
		expect(badOrigin.body).toContain('Invalid Origin');

		const allowedOrigin = await rawRequest(server.port, {
			method: 'GET',
			headers: { host: hostHeader(server), origin: `http://${hostHeader(server)}` }
		});
		expect(allowedOrigin.status).toBe(405);
	});

	it('does not advertise CORS: OPTIONS is 405 and allowed Origins get no ACAO header', async () => {
		const host = hostHeader(server);
		const preflight = await rawRequest(server.port, {
			method: 'OPTIONS',
			headers: {
				host,
				origin: `http://${host}`,
				'access-control-request-method': 'POST',
				'access-control-request-headers': 'content-type, accept'
			}
		});
		expect(preflight.status).toBe(405);
		expect(preflight.headers.allow).toBe('POST');
		expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
		expect(preflight.headers['access-control-allow-methods']).toBeUndefined();

		const allowedOriginGet = await rawRequest(server.port, {
			method: 'GET',
			headers: { host, origin: `http://${host}` }
		});
		expect(allowedOriginGet.status).toBe(405);
		expect(allowedOriginGet.headers['access-control-allow-origin']).toBeUndefined();
	});

	it('rejects malformed, wrong-content-type and oversized HTTP requests', async () => {
		const base = { host: hostHeader(server), accept: 'application/json, text/event-stream' };

		const malformed = await rawRequest(server.port, {
			method: 'POST',
			headers: { ...base, 'content-type': 'application/json' },
			body: '{'
		});
		expect(malformed.status).toBe(400);
		expect(malformed.headers['content-type']).toContain('application/json');
		expect(malformed.headers['cache-control']).toBe('no-store');
		expect(malformed.body).toContain('Parse error');

		const wrongType = await rawRequest(server.port, {
			method: 'POST',
			headers: { ...base, 'content-type': 'text/plain' },
			body: 'hello'
		});
		expect(wrongType.status).toBe(415);
		expect(wrongType.body).toContain('Unsupported Media Type');

		const oversized = await rawRequest(server.port, {
			method: 'POST',
			headers: { ...base, 'content-type': 'application/json' },
			body: 'x'.repeat(1024 * 1024 + 100)
		});
		expect(oversized.status).toBe(413);
		expect(oversized.body).toContain('Payload Too Large');
	});

	it('serves legacy 2025 requests as single JSON (no SSE) with the same result shape', async () => {
		const headers = legacyHeaders(server);

		const initialize = await rawRequest(server.port, {
			method: 'POST',
			headers,
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				method: 'initialize',
				params: {
					protocolVersion: '2025-06-18',
					capabilities: {},
					clientInfo: { name: 'legacy-test', version: '1.0.0' }
				}
			})
		});
		const initializeBody = expectSingleJsonResponse(initialize) as {
			result: { serverInfo: { websiteUrl: string; icons: unknown[] } };
		};
		expect(initializeBody.result.serverInfo.websiteUrl).toBe(`http://${hostHeader(server)}/`);
		expect(initializeBody.result.serverInfo.icons).toEqual(expectedIcon(server));

		const list = await rawRequest(server.port, {
			method: 'POST',
			headers,
			body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
		});
		const listBody = expectSingleJsonResponse(list) as { result: { tools: Array<{ icons: unknown[] }> } };
		for (const tool of listBody.result.tools) expect(tool.icons).toEqual(expectedIcon(server));

		const call = await rawRequest(server.port, {
			method: 'POST',
			headers,
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 3,
				method: 'tools/call',
				params: { name: 'lookup_word', arguments: { word: 'abandon' } }
			})
		});
		const callBody = expectSingleJsonResponse(call) as {
			result: { content: Array<{ type: string; text: string }>; structuredContent: McpLookupResult };
		};
		expect(callBody.result.structuredContent).toEqual({
			word: 'abandon',
			memberships: ['CET4', 'CET6', 'TEM4'],
			definition: 'vt. 放弃，抛弃，遗弃，使屈从，沉溺，放纵；n. 放任，无拘束，狂热',
			frequency: { rank: 2195, total: 16540 }
		});
		expect(JSON.parse(callBody.result.content[0].text)).toEqual(callBody.result.structuredContent);
		expect(callBody.result.content[0].text).toBe(JSON.stringify(callBody.result.structuredContent, null, 2));
	});

	it('serves modern 2026 requests as single JSON (no SSE) with icons and the same result shape', async () => {
		const list = await rawRequest(server.port, {
			method: 'POST',
			headers: modernHeaders(server, 'tools/list'),
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				method: 'tools/list',
				params: modernParams()
			})
		});
		const listBody = expectSingleJsonResponse(list) as { result: { tools: Array<{ icons: unknown[] }> } };
		for (const tool of listBody.result.tools) expect(tool.icons).toEqual(expectedIcon(server));

		const call = await rawRequest(server.port, {
			method: 'POST',
			headers: modernHeaders(server, 'tools/call', 'lookup_word'),
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 2,
				method: 'tools/call',
				params: modernParams({ name: 'lookup_word', arguments: { word: 'serendipity' } })
			})
		});
		const callBody = expectSingleJsonResponse(call) as {
			result: { content: Array<{ type: string; text: string }>; structuredContent: McpLookupResult };
		};
		expect(callBody.result.structuredContent).toEqual({
			word: 'serendipity',
			memberships: [],
			definition: '',
			frequency: { rank: 24935, total: 465 }
		});
		expect(JSON.parse(callBody.result.content[0].text)).toEqual(callBody.result.structuredContent);
		expect(callBody.result.content[0].text).toBe(JSON.stringify(callBody.result.structuredContent, null, 2));
	});

	it('uses MCP_PUBLIC_URL for server/tool icons and serverInfo websiteUrl', async () => {
		const previous = process.env.MCP_PUBLIC_URL;
		let publicServer: McpTestServer | undefined;
		process.env.MCP_PUBLIC_URL = 'https://words.example.com';
		try {
			publicServer = await startMcpServer({
				allowedHosts: ['127.0.0.1', 'localhost'],
				allowedOrigins: ['127.0.0.1', 'localhost']
			});
			const legacy = legacyHeaders(publicServer);
			const initialize = await rawRequest(publicServer.port, {
				method: 'POST',
				headers: legacy,
				body: JSON.stringify({
					jsonrpc: '2.0',
					id: 1,
					method: 'initialize',
					params: {
						protocolVersion: '2025-06-18',
						capabilities: {},
						clientInfo: { name: 'public-url-test', version: '1.0.0' }
					}
				})
			});
			const initializeBody = expectSingleJsonResponse(initialize) as {
				result: {
					serverInfo: { websiteUrl: string; icons: Array<{ src: string }> };
					tools?: unknown;
				};
			};
			expect(initializeBody.result.serverInfo.websiteUrl).toBe('https://words.example.com/');
			expect(initializeBody.result.serverInfo.icons[0]?.src).toBe('https://words.example.com/favicon.svg');

			const list = await rawRequest(publicServer.port, {
				method: 'POST',
				headers: modernHeaders(publicServer, 'tools/list'),
				body: JSON.stringify({
					jsonrpc: '2.0',
					id: 2,
					method: 'tools/list',
					params: modernParams()
				})
			});
			const listBody = expectSingleJsonResponse(list) as {
				result: { tools: Array<{ icons: Array<{ src: string }> }> };
			};
			for (const tool of listBody.result.tools) {
				expect(tool.icons[0]?.src).toBe('https://words.example.com/favicon.svg');
			}
		} finally {
			await publicServer?.close();
			if (previous === undefined) delete process.env.MCP_PUBLIC_URL;
			else process.env.MCP_PUBLIC_URL = previous;
		}
	});

	it('uses http icon URLs for a loopback https request when ORIGIN and MCP_PUBLIC_URL are unset', async () => {
		const loopback = await startMcpServer(
			{
				allowedHosts: ['127.0.0.1', 'localhost'],
				allowedOrigins: ['127.0.0.1', 'localhost'],
				env: {}
			},
			{ requestScheme: 'https' }
		);
		try {
			const host = hostHeader(loopback);
			const initialize = await rawRequest(loopback.port, {
				method: 'POST',
				headers: legacyHeaders(loopback),
				body: JSON.stringify({
					jsonrpc: '2.0',
					id: 1,
					method: 'initialize',
					params: {
						protocolVersion: '2025-06-18',
						capabilities: {},
						clientInfo: { name: 'loopback-test', version: '1.0.0' }
					}
				})
			});
			const initializeBody = expectSingleJsonResponse(initialize) as {
				result: { serverInfo: { websiteUrl: string; icons: Array<{ src: string }> } };
			};
			expect(initializeBody.result.serverInfo.websiteUrl).toBe(`http://${host}/`);
			expect(initializeBody.result.serverInfo.icons[0]?.src).toBe(`http://${host}/favicon.svg`);

			const list = await rawRequest(loopback.port, {
				method: 'POST',
				headers: modernHeaders(loopback, 'tools/list'),
				body: JSON.stringify({
					jsonrpc: '2.0',
					id: 2,
					method: 'tools/list',
					params: modernParams()
				})
			});
			const listBody = expectSingleJsonResponse(list) as {
				result: { tools: Array<{ icons: Array<{ src: string }> }> };
			};
			expect(listBody.result.tools.every((tool) => tool.icons[0]?.src === `http://${host}/favicon.svg`)).toBe(
				true
			);
		} finally {
			await loopback.close();
		}
	});

	it('does not emit the responseMode=json warning', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		let quiet: McpTestServer | undefined;
		try {
			quiet = await startMcpServer({
				allowedHosts: ['127.0.0.1', 'localhost'],
				allowedOrigins: ['127.0.0.1', 'localhost']
			});
			const response = await rawRequest(quiet.port, {
				method: 'POST',
				headers: legacyHeaders(quiet),
				body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
			});
			expect(response.status).toBe(200);
			const messages = warn.mock.calls.map((call) => call.map(String).join(' ')).join('\n');
			expect(messages).not.toContain("responseMode: 'json'");
			expect(messages).not.toContain('drops mid-call notifications');
		} finally {
			await quiet?.close();
			warn.mockRestore();
		}
	});
});

describe('MCP public origin resolution', () => {
	const request = (url: string) => new Request(url);

	it('uses http for loopback https request URLs without ORIGIN or MCP_PUBLIC_URL', () => {
		for (const loopback of ['localhost', '127.0.0.1', '[::1]']) {
			expect(
				resolveMcpPublicOrigin(request(`https://${loopback}:4174/mcp`), { env: {} }),
				loopback
			).toBe(`http://${loopback}:4174`);
		}
		expect(resolveMcpPublicOrigin(request('https://localhost/mcp'), { env: {} })).toBe('http://localhost');
		expect(resolveMcpPublicOrigin(request('http://127.0.0.1:4174/mcp'), { env: {} })).toBe(
			'http://127.0.0.1:4174'
		);
	});

	it('keeps https for non-loopback/public origins', () => {
		expect(resolveMcpPublicOrigin(request('https://words.example.com/mcp'), { env: {} })).toBe(
			'https://words.example.com'
		);
		expect(resolveMcpPublicOrigin(request('http://words.example.com:8080/mcp'), { env: {} })).toBe(
			'http://words.example.com:8080'
		);
	});

	it('keeps explicit ORIGIN https even on loopback', () => {
		expect(
			resolveMcpPublicOrigin(request('https://localhost:4174/mcp'), {
				env: { ORIGIN: 'https://localhost:4174' }
			})
		).toBe('https://localhost:4174');
		expect(
			resolveMcpPublicOrigin(request('https://127.0.0.1:4174/mcp'), {
				env: { ORIGIN: 'https://127.0.0.1:4174' }
			})
		).toBe('https://127.0.0.1:4174');
	});

	it('prefers MCP_PUBLIC_URL/publicUrl over the loopback default', () => {
		expect(
			resolveMcpPublicOrigin(request('https://127.0.0.1:4174/mcp'), {
				env: { MCP_PUBLIC_URL: 'https://words.example.com' }
			})
		).toBe('https://words.example.com');
		expect(
			resolveMcpPublicOrigin(request('https://127.0.0.1:4174/mcp'), {
				publicUrl: 'https://proxy.example.com/base',
				env: {}
			})
		).toBe('https://proxy.example.com');
	});
});

describe('MCP allowlist configuration', () => {
	it('falls back to safe localhost hosts and origins when env is unset or empty', () => {
		for (const env of [{}, { MCP_ALLOWED_HOSTS: '', MCP_ALLOWED_ORIGINS: ' , ' }]) {
			const allow = mcpAllowlistsFromEnv(env as NodeJS.ProcessEnv);
			expect(allow.allowedHosts).toEqual(expect.arrayContaining(['localhost', '127.0.0.1', '[::1]']));
			expect(allow.allowedOrigins).toEqual(expect.arrayContaining(['localhost', '127.0.0.1', '[::1]']));
		}
	});

	it('reads comma-separated env allowlists and reduces URLs to hostnames', () => {
		const allow = mcpAllowlistsFromEnv({
			MCP_ALLOWED_HOSTS: 'example.com, https://www.example.com:8443/path',
			MCP_ALLOWED_ORIGINS: 'https://app.example.com, localhost:5173'
		} as NodeJS.ProcessEnv);
		expect(allow.allowedHosts).toEqual(['example.com', 'www.example.com']);
		expect(allow.allowedOrigins).toEqual(['app.example.com', 'localhost']);
		expect(normalizeAllowlistEntry('[::1]')).toBe('[::1]');
		expect(normalizeAllowlistEntry('moz-extension://*')).toBe('moz-extension://*');
	});

	it('actually applies a custom host allowlist', async () => {
		const custom = await startMcpServer({ allowedHosts: ['example.com'], allowedOrigins: ['example.com'] });
		try {
			const rejected = await rawRequest(custom.port, {
				method: 'GET',
				headers: { host: `127.0.0.1:${custom.port}` }
			});
			expect(rejected.status).toBe(403);
			expect(rejected.body).toContain('Invalid Host');
		} finally {
			await custom.close();
		}
	});
});
