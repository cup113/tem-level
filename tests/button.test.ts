import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const page = readFileSync(resolve(ROOT, 'src', 'routes', '+page.svelte'), 'utf8');
const css = readFileSync(resolve(ROOT, 'src', 'app.css'), 'utf8');

describe('search button loading state', () => {
	it('keeps the label fixed and moves loading onto a class', () => {
		const button = page.match(/<button\b[^>]*class=\{\['search-button'[\s\S]*?<\/button>/)?.[0] ?? '';
		expect(button).toContain("'is-loading': loading");
		expect(button.replace(/<[^>]*>/g, '').trim()).toBe('查询');
		expect(button).not.toContain('查询中');
	});

	it('shows loading through the background and respects reduced motion', () => {
		expect(css).toMatch(/\.search-button\.is-loading\s*\{[^}]*background:\s*color-mix\(/);
		expect(css).toMatch(/@keyframes query-breathe\s*\{/);
		expect(css).not.toMatch(/\.search-button:disabled\s*\{[^}]*opacity:/);
		const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
		expect(reduced).toContain('.search-button.is-loading');
		expect(reduced).toMatch(/animation:\s*none/);
	});
});
