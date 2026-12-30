import type { RequestHandler } from './$types';

export const GET: RequestHandler = () =>
	Response.json({ status: 'ok', service: 'tem-level' }, { headers: { 'cache-control': 'no-store' } });
