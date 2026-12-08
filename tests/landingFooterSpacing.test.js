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
		expect(css).toContain('.landing-section-header');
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
			expect(header.classList.contains('landing-section-header'), `#${id} header should have .landing-section-header`).toBe(true);
		}
	});

	it('preserves all dynamic download DOM hooks used by docs/script.js', () => {
		const requiredIds = [
			'os-icon',
			'os-name',
			'download-title',
			'download-description',
			'download-button',
			'win-download',
			'win-download-label',
			'mac-arm-download',
			'mac-arm-download-label',
			'mac-intel-download',
			'mac-intel-download-label',
			'linux-download',
			'linux-download-label',
		];
		for (const id of requiredIds) {
			expect(doc.getElementById(id), `#${id} should exist`).not.toBeNull();
		}
	});

	it('renders a structured footer with valid in-page anchors, safe external links, and footer > div container', () => {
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

		const externalLinks = footer.querySelectorAll('a[target="_blank"]');
		expect(externalLinks.length).toBeGreaterThanOrEqual(7);
		for (const link of externalLinks) {
			const rel = link.getAttribute('rel') ?? '';
			expect(rel).toContain('noopener');
			expect(rel).toContain('noreferrer');
		}

		expect(footer.textContent).toContain('FOSSASIA');
		expect(footer.textContent).toContain('LGPL-2.1');
	});
});