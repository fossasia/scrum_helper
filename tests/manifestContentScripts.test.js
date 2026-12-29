import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// emailClientAdapter.js and scrumHelper.js call sanitizeHtml() unguarded in the
// content-script context, so every browser manifest must load DOMPurify and
// domSanitizer.js before them, in that order.
const MANIFESTS = ['chrome', 'firefox', 'opera'];

function contentScriptFiles(browser) {
	const manifest = JSON.parse(readFileSync(resolve(`src/manifests/${browser}.json`), 'utf8'));
	return manifest.content_scripts.flatMap((entry) => entry.js);
}

describe.each(MANIFESTS)('%s manifest content scripts', (browser) => {
	it('loads DOMPurify and domSanitizer before the scripts that call sanitizeHtml', () => {
		const files = contentScriptFiles(browser);
		const purifyIndex = files.indexOf('libs/purify.min.js');
		const sanitizerIndex = files.indexOf('scripts/domSanitizer.js');

		expect(purifyIndex).toBeGreaterThanOrEqual(0);
		expect(sanitizerIndex).toBeGreaterThan(purifyIndex);
		expect(files.indexOf('scripts/emailClientAdapter.js')).toBeGreaterThan(sanitizerIndex);
		expect(files.indexOf('scripts/scrumHelper.js')).toBeGreaterThan(sanitizerIndex);
	});

	it('only references content script files that exist', () => {
		for (const file of contentScriptFiles(browser)) {
			expect(existsSync(resolve('src', file)), `${browser}: missing src/${file}`).toBe(true);
		}
	});
});
