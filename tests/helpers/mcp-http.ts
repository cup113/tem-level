import { createServer, request as httpRequest } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { createCloseableMcpWebHandler, type McpWebHandlerOptions } from '../../src/lib/server/mcp.ts';

export interface McpTestServer {
	url: string;
	port: number;
	close: () => Promise<void>;
}

export interface McpTestServerOptions {
	/**
	 * Scheme used in the Request URL handed to the handler. 'https' simulates
	 * adapter-node's default request.url protocol for a local socket.
	 */
	requestScheme?: 'http' | 'https';
}

/**
 * Wrap the same web-standard MCP handler the SvelteKit route uses in a plain
 * Node HTTP server, converting each request to a Web Request and back. This is
 * deliberately a real socket: the official client performs actual HTTP.
 */
export async function startMcpServer(
	options: McpWebHandlerOptions = {},
	serverOptions: McpTestServerOptions = {}
): Promise<McpTestServer> {
	const mcp = createCloseableMcpWebHandler(options);
	let listeningPort = 0;
	const requestScheme = serverOptions.requestScheme ?? 'http';
	const server = createServer(async (req, res) => {
		try {
			const chunks: Buffer[] = [];
			for await (const chunk of req) chunks.push(chunk as Buffer);
			const method = req.method ?? 'GET';
			const hasBody = method !== 'GET' && method !== 'HEAD';
			const body = hasBody && chunks.length > 0 ? Buffer.concat(chunks) : undefined;

			const headers = new Headers();
			for (const [name, value] of Object.entries(req.headers)) {
				if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
				else if (value !== undefined) headers.set(name, value);
			}

			const host = req.headers.host ?? `127.0.0.1:${listeningPort}`;
			const request = new Request(`${requestScheme}://${host}${req.url ?? '/mcp'}`, { method, headers, body });
			const response = await mcp.fetch(request);

			const outgoing: Record<string, string> = {};
			response.headers.forEach((value, key) => {
				outgoing[key] = value;
			});
			res.writeHead(response.status, outgoing);
			res.end(Buffer.from(await response.arrayBuffer()));
		} catch (error) {
			res.writeHead(500, { 'content-type': 'text/plain' });
			res.end(error instanceof Error ? error.stack ?? error.message : String(error));
		}
	});

	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const address = server.address();
	if (!address || typeof address === 'string') throw new Error('MCP test server did not get a TCP address');
	listeningPort = address.port;

	return {
		url: `http://127.0.0.1:${address.port}/mcp`,
		port: address.port,
		close: async () => {
			await mcp.close();
			server.closeAllConnections();
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
	};
}

export interface RawResponse {
	status: number;
	headers: IncomingHttpHeaders;
	body: string;
}

/** Raw HTTP request, so a test can choose a Host header that fetch would refuse. */
export function rawRequest(
	port: number,
	options: { method: string; path?: string; headers?: Record<string, string>; body?: string | Buffer }
): Promise<RawResponse> {
	return new Promise((resolve, reject) => {
		const req = httpRequest(
			{
				host: '127.0.0.1',
				port,
				method: options.method,
				path: options.path ?? '/mcp',
				headers: options.headers
			},
			(res) => {
				const chunks: Buffer[] = [];
				res.on('data', (chunk) => chunks.push(chunk));
				res.on('end', () =>
					resolve({
						status: res.statusCode ?? 0,
						headers: res.headers,
						body: Buffer.concat(chunks).toString('utf8')
					})
				);
			}
		);
		req.on('error', reject);
		if (options.body !== undefined) req.write(options.body);
		req.end();
	});
}
