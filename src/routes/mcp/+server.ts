import type { RequestHandler } from './$types';
import { createMcpWebHandler, mcpAllowlistsFromEnv } from '../../lib/server/mcp.ts';

// One handler per process, created lazily so runtime env is read when the
// server starts serving rather than at build time.
let handle: ((request: Request) => Promise<Response>) | undefined;

function getHandler(): (request: Request) => Promise<Response> {
	if (!handle) {
		const { allowedHosts, allowedOrigins } = mcpAllowlistsFromEnv();
		handle = createMcpWebHandler({ allowedHosts, allowedOrigins });
	}
	return handle;
}

const dispatch: RequestHandler = ({ request }) => getHandler()(request);

// The wrapper answers every non-POST method with a JSON-RPC 405 and
// Allow: POST. Export OPTIONS/HEAD too so SvelteKit does not synthesize its
// own Allow header or text/plain 405 before the request reaches this handler.
export const GET = dispatch;
export const POST = dispatch;
export const DELETE = dispatch;
export const OPTIONS = dispatch;
export const HEAD = dispatch;
