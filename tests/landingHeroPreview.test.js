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
	const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

	beforeEach(() => {
		mountLandingPage();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(JSON.stringify({ assets: [] }), { status: 200 })),
		);
	});

	afterEach(() => {
		if (originalClipboardDescriptor) {
			Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
		} else {
			delete navigator.clipboard;
		}
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('renders hero CTAs, sample preview label without duplicate static screenshot, and updates ARIA state on tab click', async () => {
		await bootLandingScript();

		const hero = document.querySelector('header');
		expect(document.getElementById('hero-typing-badge')?.textContent).toBe('seconds.');
		expect(hero.querySelector('a[href="#download"]')).not.toBeNull();
		expect(hero.querySelector('a[href="#extensions"]')).not.toBeNull();
		expect(hero.textContent).toContain('Sample preview');
		expect(hero.querySelector('img[src*="image.png"]')).toBeNull();

		const githubTab = document.getElementById('hero-tab-github');
		const gitlabTab = document.getElementById('hero-tab-gitlab');
		const codebergTab = document.getElementById('hero-tab-codeberg');
		const panel = document.getElementById('hero-preview-panel');

		expect(panel.getAttribute('role')).toBe('tabpanel');
		expect(panel.getAttribute('aria-labelledby')).toBe('hero-tab-github');

		for (const tab of [githubTab, gitlabTab, codebergTab]) {
			expect(tab.getAttribute('role')).toBe('tab');
			expect(tab.getAttribute('aria-controls')).toBe('hero-preview-panel');
		}

		expect(githubTab.getAttribute('aria-selected')).toBe('true');
		expect(githubTab.getAttribute('tabindex')).toBe('0');
		expect(gitlabTab.getAttribute('aria-selected')).toBe('false');
		expect(gitlabTab.getAttribute('tabindex')).toBe('-1');
		expect(codebergTab.getAttribute('aria-selected')).toBe('false');
		expect(codebergTab.getAttribute('tabindex')).toBe('-1');

		gitlabTab.click();

		expect(githubTab.getAttribute('aria-selected')).toBe('false');
		expect(githubTab.getAttribute('tabindex')).toBe('-1');
		expect(gitlabTab.getAttribute('aria-selected')).toBe('true');
		expect(gitlabTab.getAttribute('tabindex')).toBe('0');
		expect(codebergTab.getAttribute('aria-selected')).toBe('false');
		expect(codebergTab.getAttribute('tabindex')).toBe('-1');
		expect(panel.getAttribute('aria-labelledby')).toBe('hero-tab-gitlab');
		expect(document.getElementById('hero-preview-source').textContent).toContain('fossasia/open-event-server');
		expect(document.getElementById('hero-preview-meta').textContent).toContain('2 MRs');
		expect(document.getElementById('hero-preview-yesterday').textContent).toContain('Merged MR !412');
	});

	it('supports ArrowLeft, ArrowRight, Home, and End keyboard navigation with roving tabindex', async () => {
		await bootLandingScript();

		const githubTab = document.getElementById('hero-tab-github');
		const gitlabTab = document.getElementById('hero-tab-gitlab');
		const codebergTab = document.getElementById('hero-tab-codeberg');
		const panel = document.getElementById('hero-preview-panel');

		githubTab.focus();
		githubTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		expect(gitlabTab.getAttribute('aria-selected')).toBe('true');
		expect(gitlabTab.getAttribute('tabindex')).toBe('0');
		expect(githubTab.getAttribute('tabindex')).toBe('-1');
		expect(panel.getAttribute('aria-labelledby')).toBe('hero-tab-gitlab');
		expect(document.activeElement).toBe(gitlabTab);

		gitlabTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
		expect(codebergTab.getAttribute('aria-selected')).toBe('true');
		expect(codebergTab.getAttribute('tabindex')).toBe('0');
		expect(gitlabTab.getAttribute('tabindex')).toBe('-1');
		expect(panel.getAttribute('aria-labelledby')).toBe('hero-tab-codeberg');
		expect(document.activeElement).toBe(codebergTab);

		codebergTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
		expect(gitlabTab.getAttribute('aria-selected')).toBe('true');
		expect(document.activeElement).toBe(gitlabTab);

		gitlabTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
		expect(githubTab.getAttribute('aria-selected')).toBe('true');
		expect(githubTab.getAttribute('tabindex')).toBe('0');
		expect(codebergTab.getAttribute('tabindex')).toBe('-1');
		expect(panel.getAttribute('aria-labelledby')).toBe('hero-tab-github');
		expect(document.activeElement).toBe(githubTab);
	});

	it('copies the active platform report and resets button feedback after timeout', async () => {
		vi.useFakeTimers();
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText },
			configurable: true,
		});

		await bootLandingScript();

		document.getElementById('hero-tab-codeberg').click();
		const copyBtn = document.getElementById('hero-copy-preview');
		copyBtn.click();
		await Promise.resolve();

		expect(writeText).toHaveBeenCalledTimes(1);
		const copiedText = writeText.mock.calls[0][0];
		expect(copiedText).toContain('1. What did I do yesterday?');
		expect(copiedText).toContain('Fixed pagination cursor handling in Codeberg helper (#891)');
		expect(copiedText).toContain('3. Any blockers?\nNone');
		expect(copyBtn.querySelector('span').textContent).toBe('Copied!');
		expect(copyBtn.querySelector('i').className).toContain('fa-check');

		await vi.advanceTimersByTimeAsync(1800);
		expect(copyBtn.querySelector('span').textContent).toBe('Copy Report');
		expect(copyBtn.querySelector('i').className).toContain('fa-copy');
	});

	it('shows Copy failed when clipboard writeText rejects and resets after timeout', async () => {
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

		expect(copyBtn.querySelector('span').textContent).toBe('Copy failed');
		expect(copyBtn.querySelector('span').textContent).not.toBe('Copied!');
		expect(copyBtn.querySelector('i').className).toContain('fa-circle-exclamation');

		await vi.advanceTimersByTimeAsync(1800);
		expect(copyBtn.querySelector('span').textContent).toBe('Copy Report');
		expect(copyBtn.querySelector('i').className).toContain('fa-copy');
	});

	it('shows Copy failed without throwing when navigator.clipboard is unavailable', async () => {
		vi.useFakeTimers();
		Object.defineProperty(navigator, 'clipboard', {
			value: undefined,
			configurable: true,
		});

		await bootLandingScript();

		const copyBtn = document.getElementById('hero-copy-preview');
		copyBtn.click();
		await Promise.resolve();

		expect(copyBtn.querySelector('span').textContent).toBe('Copy failed');
		expect(copyBtn.querySelector('span').textContent).not.toBe('Copied!');
		expect(copyBtn.querySelector('i').className).toContain('fa-circle-exclamation');

		await vi.advanceTimersByTimeAsync(1800);
		expect(copyBtn.querySelector('span').textContent).toBe('Copy Report');
	});

	it('ignores a late rejection from an earlier copy click after a newer copy resolves', async () => {
		vi.useFakeTimers();
		let rejectFirst;
		let resolveSecond;
		const writeText = vi
			.fn()
			.mockImplementationOnce(
				() =>
					new Promise((_, reject) => {
						rejectFirst = reject;
					}),
			)
			.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						resolveSecond = resolve;
					}),
			);

		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText },
			configurable: true,
		});

		await bootLandingScript();

		const copyBtn = document.getElementById('hero-copy-preview');
		copyBtn.click();
		copyBtn.click();

		resolveSecond();
		await Promise.resolve();
		await Promise.resolve();

		expect(copyBtn.querySelector('span').textContent).toBe('Copied!');
		expect(copyBtn.querySelector('i').className).toContain('fa-check');

		rejectFirst(new Error('Stale clipboard failure'));
		await Promise.resolve();
		await Promise.resolve();

		expect(copyBtn.querySelector('span').textContent).toBe('Copied!');
		expect(copyBtn.querySelector('i').className).toContain('fa-check');

		await vi.advanceTimersByTimeAsync(1800);
		expect(copyBtn.querySelector('span').textContent).toBe('Copy Report');
	});
});
