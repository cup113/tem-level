// Read-only MCP surface, served from SvelteKit's web-standard Request/Response
// route. Modern 2026-07-28 traffic goes through the official createMcpHandler;
// legacy 2025-era traffic is routed to the same server factory over a
// WebStandardStreamableHTTPServerTransport with JSON responses enabled. Both
// eras answer these tools as a single application/json response (never SSE).
//
// No CORS is implemented on purpose: responses carry no Access-Control-Allow-*
// headers and OPTIONS gets 405. MCP_ALLOWED_ORIGINS only rejects disallowed
// Origin headers; it does not grant cross-origin reads to web pages. Same-origin
// pages, extensions with host permissions and non-browser clients (which send
// no Origin) work directly.
import {
	McpServer,
	WebStandardStreamableHTTPServerTransport,
	createMcpHandler,
	hostHeaderValidationResponse,
	isLegacyRequest,
	localhostAllowedHostnames,
	localhostAllowedOrigins,
	originValidationResponse
} from '@modelcontextprotocol/server';
import { z } from 'zod';
import { LEVELS, MAX_WORDS, validateWord } from '../levels.ts';
import type { LookupResult, McpLookupResult } from '../types.ts';
import { lookupWord } from './lexicon.ts';

const TOOL_VERSION = '0.2.0';
const DEFAULT_MAX_REQUEST_BODY = 1024 * 1024;
const SERVER_TITLE = 'CET / TEM 词级查询';
const SERVER_DESCRIPTION =
	'Read-only CET4 / CET6 / TEM4 / TEM8 word lookup with Chinese definitions and COCA frequency.';

const levelSchema = z.enum(LEVELS);

const frequencySchema = z
	.object({
		rank: z.number().int().nonnegative(),
		total: z.number().int().nonnegative()
	})
	.nullable();

const mcpResultSchema = z.object({
	word: z.string(),
	memberships: z.array(levelSchema),
	definition: z.string(),
	frequency: frequencySchema
});

const lookupWordsOutputSchema = z.object({ results: z.array(mcpResultSchema) });

const readOnlyAnnotations = {
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: false
} as const;

function toMcpResult(hit: LookupResult): McpLookupResult {
	return {
		word: hit.word,
		memberships: [...hit.memberships],
		definition: hit.definition,
		frequency: hit.frequency ? { ...hit.frequency } : null
	};
}

function jsonText(payload: McpLookupResult | { results: McpLookupResult[] }): string {
	return JSON.stringify(payload, null, 2);
}

function toolError(text: string) {
	return { isError: true as const, content: [{ type: 'text' as const, text }] };
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface McpPublicOriginOptions {
	/** Programmatic equivalent of MCP_PUBLIC_URL. */
	publicUrl?: string;
	/** Injectable environment for tests; defaults to process.env. */
	env?: NodeJS.ProcessEnv;
}

/**
 * Resolve the origin used for the server/tool icon and websiteUrl.
 *
 * - An explicit MCP_PUBLIC_URL (or publicUrl option) wins.
 * - Otherwise the validated incoming request's origin is used.
 * - adapter-node defaults request.url to https. When neither MCP_PUBLIC_URL nor
 *   ORIGIN is set, a loopback host (localhost / 127.0.0.1 / [::1]) is treated
 *   as http://host[:port], so local HTTP deployments get reachable icon URLs.
 * - Non-loopback/public origins keep the request protocol (https by default);
 *   an explicit ORIGIN suppresses the loopback rewrite as well.
 */
export function resolveMcpPublicOrigin(
	request: Request | undefined,
	options: McpPublicOriginOptions = {}
): string {
	const env = options.env ?? process.env;
	const value = (options.publicUrl ?? env.MCP_PUBLIC_URL)?.trim();
	if (value) {
		try {
			const url = new URL(value);
			if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin;
		} catch {
			// Fall through to the request origin.
		}
	}
	if (request) {
		try {
			const url = new URL(request.url);
			const hasExplicitOrigin = Boolean(env.ORIGIN?.trim());
			if (!hasExplicitOrigin && url.protocol === 'https:' && LOOPBACK_HOSTNAMES.has(url.hostname.toLowerCase())) {
				return `http://${url.host}`;
			}
			return url.origin;
		} catch {
			// Fall through to the local default.
		}
	}
	return 'http://localhost';
}

function createServer(publicOrigin: string): McpServer {
	const websiteUrl = new URL('/', publicOrigin).href;
	const icons = [
		{
			src: new URL('/favicon.svg', websiteUrl).href,
			mimeType: 'image/svg+xml',
			sizes: ['any']
		}
	];

	const server = new McpServer(
		{
			name: 'tem-level',
			version: TOOL_VERSION,
			title: SERVER_TITLE,
			description: SERVER_DESCRIPTION,
			websiteUrl,
			icons
		},
		{
			instructions:
				'Read-only English word lookup across the CET4, CET6, TEM4 and TEM8 lists, with Chinese definitions and COCA frequency. Tool results are membership-first JSON: { word, memberships, definition, frequency }. memberships is the complete array in canonical CET4 > CET6 > TEM4 > TEM8 order, or [] when unlisted; definition is "" when unlisted; frequency is null when the word has no COCA rank.'
		}
	);

	server.registerTool(
		'lookup_word',
		{
			title: 'Look up one English word',
			description:
				'Look up one English word in the CET4, CET6, TEM4 and TEM8 lists. Returns a JSON object { word, memberships, definition, frequency }: memberships contains every list the word belongs to in CET4 > CET6 > TEM4 > TEM8 order ([] when unlisted), definition is the Chinese definition ("" when unlisted), and frequency is { rank, total } or null. A well-formed unknown word returns an unlisted object, not an error.',
			inputSchema: z.object({
				word: z
					.string()
					.describe(
						'One English word or spelling. Surrounding whitespace is ignored; up to 100 characters; must contain a Latin letter.'
					)
			}),
			outputSchema: mcpResultSchema,
			annotations: readOnlyAnnotations,
			icons
		},
		async ({ word }) => {
			const checked = validateWord(word);
			if (!checked.ok) {
				if (checked.reason === 'too_long') {
					return toolError('word is invalid: it must be at most 100 characters after trimming.');
				}
				if (checked.reason === 'empty') return toolError('word is invalid: it must not be empty.');
				if (checked.reason === 'no_letters') {
					return toolError('word is invalid: it must contain at least one Latin letter (A-Z).');
				}
				return toolError('word is invalid: it must be a string.');
			}
			const hit = lookupWord(checked.query);
			if (!hit) return toolError('word is invalid: it must not be empty.');
			const payload = toMcpResult(hit);
			return {
				content: [{ type: 'text', text: jsonText(payload) }],
				structuredContent: payload
			};
		}
	);

	server.registerTool(
		'lookup_words',
		{
			title: 'Look up up to 50 English words',
			description:
				'Look up 1-50 English words and return a JSON object { results: [...] }, one lookup_word-shaped object per input item in the same order (duplicates are kept). Each result has word, memberships, definition and frequency. The whole call fails if the batch is empty, over 50 items, or any item is malformed.',
			inputSchema: z.object({
				words: z
					.array(z.string())
					.describe('1-50 English words or spellings, in the order results should be returned.')
			}),
			outputSchema: lookupWordsOutputSchema,
			annotations: readOnlyAnnotations,
			icons
		},
		async ({ words }) => {
			if (words.length === 0) return toolError('words is invalid: at least 1 item is required.');
			if (words.length > MAX_WORDS) {
				return toolError(`words is invalid: at most ${MAX_WORDS} items are allowed (got ${words.length}).`);
			}
			const results: McpLookupResult[] = [];
			for (const [index, raw] of words.entries()) {
				const checked = validateWord(raw);
				if (!checked.ok) {
					const detail =
						checked.reason === 'too_long'
							? 'at most 100 characters after trimming'
							: checked.reason === 'no_letters'
								? 'must contain at least one Latin letter (A-Z)'
								: checked.reason === 'empty'
									? 'must not be empty'
									: 'must be a string';
					return toolError(`words[${index}] is invalid: ${detail}.`);
				}
				const hit = lookupWord(checked.query);
				if (!hit) return toolError(`words[${index}] is invalid: must not be empty.`);
				results.push(toMcpResult(hit));
			}
			const payload = { results };
			return {
				content: [{ type: 'text', text: jsonText(payload) }],
				structuredContent: payload
			};
		}
	);

	return server;
}

export interface McpWebHandlerOptions {
	allowedHosts?: string[];
	allowedOrigins?: string[];
	maxRequestBodySize?: number;
	/** Optional public origin override; defaults to MCP_PUBLIC_URL or the request origin. */
	publicUrl?: string;
	/** Injectable environment for tests; defaults to process.env. */
	env?: NodeJS.ProcessEnv;
}

/**
 * Parse one env allowlist entry (a hostname, or a full origin URL) into the
 * hostname-only form the SDK's official validators expect.
 */
export function normalizeAllowlistEntry(entry: string): string {
	const trimmed = entry.trim();
	if (!trimmed) return '';
	// The origin validator supports scheme wildcards such as moz-extension://*.
	if (/^[a-z][a-z0-9+.-]*:\/\/\*$/i.test(trimmed)) return trimmed.toLowerCase();
	try {
		return new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`).hostname.toLowerCase();
	} catch {
		return trimmed.toLowerCase();
	}
}

function envAllowlist(value: string | undefined): string[] | null {
	if (value === undefined) return null;
	const entries = value
		.split(',')
		.map(normalizeAllowlistEntry)
		.filter(Boolean);
	return entries.length > 0 ? entries : null;
}

/** Safe localhost defaults when the env vars are absent or empty. */
export function mcpAllowlistsFromEnv(env: NodeJS.ProcessEnv = process.env): {
	allowedHosts: string[];
	allowedOrigins: string[];
} {
	return {
		allowedHosts: envAllowlist(env.MCP_ALLOWED_HOSTS) ?? localhostAllowedHostnames(),
		allowedOrigins: envAllowlist(env.MCP_ALLOWED_ORIGINS) ?? localhostAllowedOrigins()
	};
}

function methodNotAllowedResponse(): Response {
	return Response.json(
		{ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null },
		{ status: 405, headers: { allow: 'POST' } }
	);
}

function mediaTypeOf(contentType: string | null): string {
	return (contentType ?? '').split(';')[0].trim().toLowerCase();
}

/**
 * Serve a legacy (2025-era) POST with the same server factory and a fresh
 * stateless transport per exchange. enableJsonResponse makes every result a
 * single JSON body; the SSE fallback below is only a defensive cleanup path.
 */
async function handleLegacyRequest(
	request: Request,
	publicOrigin: string,
	maxRequestBodySize: number
): Promise<Response> {
	const server = createServer(publicOrigin);
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true,
		maxRequestBodySize
	});

	let tornDown = false;
	const teardown = () => {
		if (tornDown) return;
		tornDown = true;
		transport.close().catch(() => {});
		server.close().catch(() => {});
	};

	try {
		await server.connect(transport);
		request.signal?.addEventListener('abort', teardown, { once: true });
		const response = await transport.handleRequest(request);

		if (response.body === null || mediaTypeOf(response.headers.get('content-type')) !== 'text/event-stream') {
			teardown();
			return response;
		}

		// enableJsonResponse should prevent SSE for these tools. If a future SDK
		// or exchange does emit it, keep the per-request server alive until the
		// body is consumed or cancelled.
		const reader = response.body.getReader();
		let completed = false;
		const complete = () => {
			if (completed) return;
			completed = true;
			teardown();
		};
		const body = new ReadableStream<Uint8Array>({
			async pull(controller) {
				try {
					const { done, value } = await reader.read();
					if (done) {
						complete();
						controller.close();
						return;
					}
					if (value !== undefined) controller.enqueue(value);
				} catch (error) {
					complete();
					controller.error(error);
				}
			},
			cancel(reason) {
				complete();
				return reader.cancel(reason).catch(() => {});
			}
		});
		return new Response(body, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers
		});
	} catch {
		teardown();
		return Response.json(
			{ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error.' }, id: null },
			{ status: 500 }
		);
	}
}

function buildMcpHandler(options: McpWebHandlerOptions): {
	fetch: (request: Request) => Promise<Response>;
	close: () => Promise<void>;
} {
	const allowedHosts = options.allowedHosts ?? localhostAllowedHostnames();
	const allowedOrigins = options.allowedOrigins ?? localhostAllowedOrigins();
	const maxRequestBodySize = options.maxRequestBodySize ?? DEFAULT_MAX_REQUEST_BODY;
	const env = options.env ?? process.env;
	const publicUrl = options.publicUrl ?? env.MCP_PUBLIC_URL;

	// Modern (2026-07-28) traffic. 'auto' keeps the single-JSON response for
	// these notification-free tools; the SDK no longer prints the
	// responseMode='json' informational warning.
	const modern = createMcpHandler(
		(ctx) => createServer(resolveMcpPublicOrigin(ctx.requestInfo, { publicUrl, env })),
		{
			legacy: 'reject',
			responseMode: 'auto',
			maxRequestBodySize
		}
	);

	const fetch = async (request: Request): Promise<Response> => {
		// Host/Origin validation runs before any protocol or body handling.
		const rejected =
			hostHeaderValidationResponse(request, allowedHosts) ??
			originValidationResponse(request, allowedOrigins);
		if (rejected) {
			rejected.headers.set('cache-control', 'no-store');
			rejected.headers.set('x-content-type-options', 'nosniff');
			return rejected;
		}

		// This endpoint is POST-only. GET/DELETE (and OPTIONS without CORS)
		// return 405 for both protocol eras.
		if (request.method.toUpperCase() !== 'POST') {
			const response = methodNotAllowedResponse();
			response.headers.set('cache-control', 'no-store');
			response.headers.set('x-content-type-options', 'nosniff');
			return response;
		}

		// The SDK predicate classifies the same request the modern handler
		// would; the original body stays readable for whichever leg serves it.
		const legacy = await isLegacyRequest(request, undefined, { maxRequestBodySize });
		const response = legacy
			? await handleLegacyRequest(
					request,
					resolveMcpPublicOrigin(request, { publicUrl, env }),
					maxRequestBodySize
				)
			: await modern.fetch(request);
		response.headers.set('cache-control', 'no-store');
		response.headers.set('x-content-type-options', 'nosniff');
		return response;
	};

	return {
		fetch,
		close: () => modern.close()
	};
}

/**
 * Create the web-standard fetch handler for /mcp. Host and Origin validation
 * use the SDK's official helpers and run before the protocol handler.
 */
export function createMcpWebHandler(
	options: McpWebHandlerOptions = {}
): (request: Request) => Promise<Response> {
	return buildMcpHandler(options).fetch;
}

/** Close the underlying handler (used by tests and graceful shutdown). */
export function createCloseableMcpWebHandler(options: McpWebHandlerOptions = {}): {
	fetch: (request: Request) => Promise<Response>;
	close: () => Promise<void>;
} {
	return buildMcpHandler(options);
}
