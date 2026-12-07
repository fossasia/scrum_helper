import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const landingHtml = readFileSync(resolve('docs/index.html'), 'utf8');

function mountLandingPage() {
	const bodyMatch = landingHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
	document.body.innerHTML = bodyMatch ? bodyMatch[1] : landingHtml;
}

async function bootLandingScript() {
	vi.resetModules();
	let domLoadedHandler = null;
	const addListenerSpy = vi.spyOn(document, 'addEventListener').mockImplementation((event, handler) => {
		if (event === 'DOMContentLoaded') {
			domLoadedHandler = handler;
		}
	});
	try {
		await import('../docs/script.js');
	} finally {
		addListenerSpy.mockRestore();
	}
	await domLoadedHandler?.();
}

describe('Landing page hero preview', () => {
	beforeEach(() => {
		mountLandingPage();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(JSON.stringify({ assets: [] }), { status: 200 })),
		);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('renders hero CTAs and switches preview content when clicking platform tabs', async () => {
		await bootLandingScript();

		expect(document.getElementById('hero-typing-badge')?.textContent).toBe('seconds.');
		expect(document.querySelector('header a[href="#download"]')).not.toBeNull();
		expect(document.querySelector('header a[href="#extensions"]')).not.toBeNull();

		const githubTab = document.querySelector('[data-hero-platform="github"]');
		const gitlabTab = document.querySelector('[data-hero-platform="gitlab"]');
		const codebergTab = document.querySelector('[data-hero-platform="codeberg"]');

		expect(githubTab.getAttribute('aria-selected')).toBe('true');
		expect(gitlabTab.getAttribute('aria-selected')).toBe('false');

		gitlabTab.click();

		expect(githubTab.getAttribute('aria-selected')).toBe('false');
		expect(gitlabTab.getAttribute('aria-selected')).toBe('true');
		expect(codebergTab.getAttribute('aria-selected')).toBe('false');
		expect(document.getElementById('hero-preview-source').textContent).toContain('fossasia/open-event-server');
		expect(document.getElementById('hero-preview-meta').textContent).toContain('2 MRs');
		expect(document.getElementById('hero-preview-yesterday').textContent).toContain('Merged MR !412');
	});

	it('supports ArrowLeft and ArrowRight keyboard navigation across platform tabs', async () => {
		await bootLandingScript();

		const githubTab = document.querySelector('[data-hero-platform="github"]');
		const gitlabTab = document.querySelector('[data-hero-platform="gitlab"]');
		const codebergTab = document.querySelector('[data-hero-platform="codeberg"]');

		githubTab.focus();
		githubTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		expect(gitlabTab.getAttribute('aria-selected')).toBe('true');
		expect(document.activeElement).toBe(gitlabTab);

		gitlabTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		expect(codebergTab.getAttribute('aria-selected')).toBe('true');
		expect(document.activeElement).toBe(codebergTab);

		codebergTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
		expect(gitlabTab.getAttribute('aria-selected')).toBe('true');
		expect(document.activeElement).toBe(gitlabTab);
	});

	it('copies the active platform report and resets button feedback after timeout', async () => {
		vi.useFakeTimers();
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText },
			configurable: true,
		});

		await bootLandingScript();

		document.querySelector('[data-hero-platform="codeberg"]').click();
		const copyBtn = document.getElementById('hero-copy-preview');
		copyBtn.click();
		await Promise.resolve();

		expect(writeText).toHaveBeenCalledTimes(1);
		const copiedText = writeText.mock.calls[0][0];
		expect(copiedText).toContain('1. What did I do yesterday?');
		expect(copiedText).toContain('Fixed pagination cursor handling in Codeberg helper (#891)');
		expect(copiedText).toContain('3. Any blockers?\nNone');
		expect(copyBtn.querySelector('span').textContent).toBe('Copied!');

		await vi.advanceTimersByTimeAsync(1800);
		expect(copyBtn.querySelector('span').textContent).toBe('Copy Report');
	});

	it('handles rejected clipboard writes without throwing', async () => {
		vi.useFakeTimers();
		const writeText = vi.fn().mockRejectedValue(new Error('Clipboard blocked'));
		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText },
			configurable: true,
		});

		await bootLandingScript();

		const copyBtn = document.getElementById('hero-copy-preview');
		copyBtn.click();
		await Promise.resolve();

		expect(copyBtn.querySelector('span').textContent).toBe('Copied!');
		await vi.advanceTimersByTimeAsync(1800);
		expect(copyBtn.querySelector('span').textContent).toBe('Copy Report');
	});
});
