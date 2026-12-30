import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			adapter: adapter(),
			compilerOptions: { runes: true },
			// SvelteKit's built-in CSRF check rejects a body-less DELETE before
			// the route runs, which would hide /mcp's own 405. This app has no
			// form actions: the only mutating routes are the JSON-only lookup
			// API and /mcp, which performs its own Host and Origin validation.
			csrf: { trustedOrigins: ['*'] }
		})
	]
});
