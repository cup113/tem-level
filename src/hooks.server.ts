import type { Handle } from '@sveltejs/kit/hooks';

const SECURITY_HEADERS: Record<string, string> = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'no-referrer',
	'x-frame-options': 'DENY',
	'permissions-policy': 'camera=(), microphone=(), geolocation=()'
};

export const handle: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
		response.headers.set(name, value);
	}
	const path = event.url.pathname;
	if (path === '/mcp' || path === '/healthz' || path.startsWith('/api/')) {
		response.headers.set('cache-control', 'no-store');
	} else if (path === '/') {
		response.headers.set('cache-control', 'no-cache');
	}
	return response;
};
