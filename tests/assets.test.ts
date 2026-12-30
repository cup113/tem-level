import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const appHtml = readFileSync(resolve(ROOT, 'src', 'app.html'), 'utf8');
const ico = readFileSync(resolve(ROOT, 'static', 'favicon.ico'));

describe('static assets and head tags', () => {
	it('puts the exact Umami script in the initial head', () => {
		expect(appHtml).toContain(
			'<script defer src="https://umami.cup11.top/script.js" data-website-id="01ee8e46-25b7-4a86-8027-855c4037a4e7"></script>'
		);
		expect(appHtml.indexOf('umami.cup11.top/script.js')).toBeLessThan(appHtml.indexOf('</head>'));
	});

	it('links the SVG icon with its type and provides an ICO fallback', () => {
		expect(appHtml).toContain(
			'<link rel="icon" href="%sveltekit.assets%/favicon.svg" type="image/svg+xml" sizes="any" />'
		);
		expect(appHtml).toContain(
			'<link rel="icon" href="%sveltekit.assets%/favicon.ico" type="image/x-icon" sizes="any" />'
		);
	});

	it('has a valid multi-size favicon.ico (16/32/48)', () => {
		expect(ico.readUInt16LE(0)).toBe(0);
		expect(ico.readUInt16LE(2)).toBe(1);
		const count = ico.readUInt16LE(4);
		const sizes = [];
		for (let index = 0; index < count; index += 1) {
			const width = ico[6 + index * 16] || 256;
			const height = ico[6 + index * 16 + 1] || 256;
			sizes.push([width, height]);
		}
		expect(sizes).toEqual([
			[16, 16],
			[32, 32],
			[48, 48]
		]);
		const svg = readFileSync(resolve(ROOT, 'static', 'favicon.svg'), 'utf8');
		expect(svg.trimStart().startsWith('<svg')).toBe(true);
	});
});
