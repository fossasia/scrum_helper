import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = readFileSync(resolve('docs/index.html'), 'utf8');
const css = readFileSync(resolve('docs/style.css'), 'utf8');
const htmlWithoutExternalStylesheets = html.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, '');
const doc = new DOMParser().parseFromString(htmlWithoutExternalStylesheets, 'text/html');

describe('Landing page Part D: spacing scale and footer', () => {
	it('defines the standardized spacing scale and footer classes in docs/style.css without !important', () => {
		expect(css).toContain('--space-xs: 0.5rem;');
		expect(css).toContain('--space-sm: 1rem;');
		expect(css).toContain('--space-md: 2rem;');
		expect(css).toContain('--space-lg: 4rem;');
		expect(css).toContain('.landing-section');
		expect(css).toContain('#how-it-works');
		expect(css).toContain('.landing-section-header');
		expect(css).toContain('#how-it-works > div > .text-center');
		expect(css).toContain('.landing-footer');
		expect(css).not.toContain('!important');
	});

	it('follows CONTRIBUTING.md CSS rules with no inline styles or embedded style tags', () => {
		expect(doc.querySelectorAll('style').length).toBe(0);
		expect(doc.querySelectorAll('[style]').length).toBe(0);
	});

	it('applies standardized spacing classes while keeping scroll-reveal selector hooks intact', () => {
		for (const id of ['features', 'download', 'extensions']) {
			const section = doc.getElementById(id);
			expect(section, `#${id} should exist`).not.toBeNull();
			expect(section.classList.contains('landing-section'), `#${id} should have .landing-section`).toBe(true);

			const header = section.querySelector(':scope > div > .text-center');
			expect(header, `#${id} should preserve :scope > div > .text-center`).not.toBeNull();
			expect(
				header.classList.contains('landing-section-header'),
				`#${id} header should have .landing-section-header`,
			).toBe(true);
		}

		const howItWorks = doc.getElementById('how-it-works');
		expect(howItWorks, '#how-it-works should exist').not.toBeNull();
		expect(
			howItWorks.querySelector(':scope > div > .text-center'),
			'#how-it-works header should match CSS spacing hook',
		).not.toBeNull();
	});

	it('preserves all dynamic download DOM hooks and element types used by docs/script.js', () => {
		const expectedHooks = {
			'os-icon': 'I',
			'os-name': 'SPAN',
			'download-title': 'H3',
			'download-description': 'P',
			'download-button': 'A',
			'win-download': 'A',
			'win-download-label': 'SPAN',
			'mac-arm-download': 'A',
			'mac-arm-download-label': 'SPAN',
			'mac-intel-download': 'A',
			'mac-intel-download-label': 'SPAN',
			'linux-download': 'A',
			'linux-download-label': 'SPAN',
		};

		for (const [id, expectedTag] of Object.entries(expectedHooks)) {
			const el = doc.getElementById(id);
			expect(el, `#${id} should exist`).not.toBeNull();
			expect(el.tagName, `#${id} should be a <${expectedTag.toLowerCase()}> element`).toBe(expectedTag);

			if (expectedTag === 'A') {
				const href = el.getAttribute('href');
				expect(href, `#${id} should have a fallback href`).toBeTruthy();
				const parsed = new URL(href);
				expect(parsed.protocol, `#${id} fallback href should use https`).toBe('https:');
			}
		}
	});

	it('renders a structured footer with valid in-page anchors, safe external URLs, and footer > div container', () => {
		const footer = doc.querySelector('footer.landing-footer');
		expect(footer).not.toBeNull();
		expect(footer.querySelector(':scope > div')).not.toBeNull();
		expect(footer.querySelectorAll('nav').length).toBe(3);

		for (const anchor of footer.querySelectorAll('a[href^="#"]')) {
			const href = anchor.getAttribute('href');
			if (href && href.length > 1) {
				expect(doc.getElementById(href.slice(1)), `footer anchor ${href} should resolve`).not.toBeNull();
			}
		}

		const externalLinks = Array.from(footer.querySelectorAll('a[target="_blank"]'));
		expect(externalLinks.length).toBeGreaterThanOrEqual(7);

		const externalHrefs = new Set();
		for (const link of externalLinks) {
			const rel = link.getAttribute('rel') ?? '';
			expect(rel).toContain('noopener');
			expect(rel).toContain('noreferrer');

			const href = link.getAttribute('href') ?? '';
			expect(href.startsWith('#'), `target="_blank" link should not point to a fragment (${href})`).toBe(false);
			const parsed = new URL(href);
			expect(parsed.protocol, `external link ${href} should use https`).toBe('https:');
			expect(parsed.hostname.length, `external link ${href} should have a hostname`).toBeGreaterThan(0);
			externalHrefs.add(href);
		}

		const expectedExternalDestinations = [
			'https://fossasia.org/',
			'https://chromewebstore.google.com/detail/Scrum%20Helper/begjldpiiihpnaflcbdbbophiifphokg',
			'https://addons.mozilla.org/en-US/firefox/addon/scrum-helper-by-fossasia/',
			'https://addons.opera.com/en/extensions/details/scrum-helper/',
			'https://github.com/fossasia/scrum_helper',
			'https://github.com/fossasia/scrum_helper/issues',
			'https://github.com/fossasia/scrum_helper/releases/latest',
		];
		for (const expectedUrl of expectedExternalDestinations) {
			expect(externalHrefs.has(expectedUrl), `footer should link to ${expectedUrl}`).toBe(true);
		}

		expect(footer.textContent).toContain('FOSSASIA');
		expect(footer.textContent).toContain('LGPL-2.1');
	});
});