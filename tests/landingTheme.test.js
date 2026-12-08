import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const landingHtml = readFileSync(resolve('docs/index.html'), 'utf8');
const landingCss = readFileSync(resolve('docs/style.css'), 'utf8');

function mountLandingBody() {
	const bodyMatch = landingHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
	document.body.innerHTML = bodyMatch ? bodyMatch[1] : landingHtml;
}

function stubMatchMedia(initialDark, { useLegacyListener = false } = {}) {
	const listeners = [];
	const mql = useLegacyListener
		? {
				matches: initialDark,
				media: '(prefers-color-scheme: dark)',
				addListener: vi.fn((fn) => listeners.push(fn)),
				removeListener: vi.fn((fn) => {
					const idx = listeners.indexOf(fn);
					if (idx !== -1) listeners.splice(idx, 1);
				}),
			}
		: {
				matches: initialDark,
				media: '(prefers-color-scheme: dark)',
				addEventListener: vi.fn((event, fn) => {
					if (event === 'change') listeners.push(fn);
				}),
				removeEventListener: vi.fn((event, fn) => {
					if (event === 'change') {
						const idx = listeners.indexOf(fn);
						if (idx !== -1) listeners.splice(idx, 1);
					}
				}),
			};

	vi.stubGlobal(
		'matchMedia',
		vi.fn((query) => {
			if (query === '(prefers-color-scheme: dark)') return mql;
			return {
				matches: false,
				media: query,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
			};
		}),
	);

	return {
		mql,
		triggerChange(nextDark) {
			mql.matches = nextDark;
			for (const fn of [...listeners]) {
				fn({ matches: nextDark, media: mql.media });
			}
		},
	};
}

let activeThemeApi = null;

async function bootThemeOnly() {
	vi.resetModules();
	activeThemeApi = await import('../docs/theme.js');
	return activeThemeApi;
}

async function bootThemeAndLandingScript() {
	await bootThemeOnly();
	const domLoadedHandlers = [];
	const origAddEventListener = document.addEventListener.bind(document);
	const addListenerSpy = vi.spyOn(document, 'addEventListener').mockImplementation((event, handler, options) => {
		if (event === 'DOMContentLoaded') {
			domLoadedHandlers.push(handler);
			return;
		}
		origAddEventListener(event, handler, options);
	});
	try {
		await import('../docs/script.js');
	} finally {
		addListenerSpy.mockRestore();
	}
	for (const handler of domLoadedHandlers) {
		await handler();
	}
	await Promise.resolve();
}

describe('Landing page Part A: design tokens, pre-paint theme & dark mode toggle', () => {
	beforeEach(() => {
		activeThemeApi = null;
		localStorage.clear();
		document.documentElement.removeAttribute('data-theme');
		document.documentElement.classList.remove('dark');
		document.body.innerHTML = '';
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(JSON.stringify({ assets: [] }), { status: 200 })),
		);
	});

	afterEach(() => {
		activeThemeApi?.detachSystemThemeListener();
		activeThemeApi = null;
		document.documentElement.removeAttribute('data-theme');
		document.documentElement.classList.remove('dark');
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
		localStorage.clear();
	});

	it('loads theme.js synchronously in <head> before style.css and script.js without inline styles or !important', () => {
		const htmlNoStylesheets = landingHtml.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, '');
		const parsedDoc = new DOMParser().parseFromString(htmlNoStylesheets, 'text/html');

		expect(parsedDoc.querySelectorAll('style').length).toBe(0);
		expect(parsedDoc.querySelectorAll('[style]').length).toBe(0);

		const themeScriptPos = landingHtml.indexOf('<script src="theme.js"></script>');
		const tailwindPos = landingHtml.indexOf('<script src="https://cdn.tailwindcss.com"></script>');
		const styleLinkPos = landingHtml.indexOf('<link rel="stylesheet" href="style.css">');
		const mainScriptPos = landingHtml.indexOf('<script src="script.js"></script>');
		const bodyPos = landingHtml.indexOf('<body');

		expect(themeScriptPos).toBeGreaterThan(-1);
		expect(themeScriptPos).toBeLessThan(tailwindPos);
		expect(themeScriptPos).toBeLessThan(styleLinkPos);
		expect(themeScriptPos).toBeLessThan(mainScriptPos);
		expect(themeScriptPos).toBeLessThan(bodyPos);

		expect(landingCss).toContain(':root');
		expect(landingCss).toContain(':root[data-theme="dark"]');
		expect(landingCss).toContain('color-scheme: light;');
		expect(landingCss).toContain('color-scheme: dark;');
		for (const token of ['--bg:', '--text:', '--text-muted:', '--border-color:', '--color-primary:', '--color-accent:']) {
			expect(landingCss).toContain(token);
		}
		expect(landingCss).not.toContain('!important');
		expect(landingCss).toContain('.theme-toggle-btn');
		expect(landingCss).toContain('width: 2rem;');
		expect(landingCss).toContain('.theme-toggle-btn .theme-icon-sun');
	});

	it('wires toggle via DOMContentLoaded when executed synchronously in <head> without window globals or duplicate listeners', async () => {
		stubMatchMedia(true);
		const origReadyStateDesc = Object.getOwnPropertyDescriptor(document, 'readyState');
		Object.defineProperty(document, 'readyState', {
			value: 'loading',
			configurable: true,
		});
		const addListenerSpy = vi.spyOn(document, 'addEventListener');
		try {
			const api = await bootThemeOnly();

			expect(window.ScrumLandingTheme).toBeUndefined();
			expect(document.documentElement.dataset.theme).toBe('dark');
			expect(addListenerSpy).toHaveBeenCalledWith('DOMContentLoaded', api.initToggle, { once: true });

			mountLandingBody();
			const toggleBtn = document.getElementById('theme-toggle');
			expect(toggleBtn).not.toBeNull();
			document.dispatchEvent(new Event('DOMContentLoaded'));

			expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
			expect(toggleBtn.querySelector('.theme-icon-sun')?.classList.contains('hidden')).toBe(false);
			expect(toggleBtn.querySelector('.theme-icon-moon')?.classList.contains('hidden')).toBe(true);

			// Re-invoking initToggle() or toggling must not register duplicate click handlers
			api.initToggle();
			toggleBtn.click();
			expect(document.documentElement.dataset.theme).toBe('light');
			expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
		} finally {
			if (origReadyStateDesc) {
				Object.defineProperty(document, 'readyState', origReadyStateDesc);
			} else {
				delete document.readyState;
			}
		}
	});

	it('applies system dark or light preference before body render when localStorage has no saved preference', async () => {
		stubMatchMedia(true);
		await bootThemeOnly();

		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(document.documentElement.classList.contains('dark')).toBe(true);

		stubMatchMedia(false);
		await bootThemeOnly();

		expect(document.documentElement.dataset.theme).toBe('light');
		expect(document.documentElement.classList.contains('dark')).toBe(false);
	});

	it('respects valid stored light/dark preferences over system preference', async () => {
		localStorage.setItem('scrumHelperLandingTheme', 'light');
		stubMatchMedia(true);
		await bootThemeOnly();

		expect(document.documentElement.dataset.theme).toBe('light');
		expect(document.documentElement.classList.contains('dark')).toBe(false);

		localStorage.setItem('scrumHelperLandingTheme', 'dark');
		stubMatchMedia(false);
		await bootThemeOnly();

		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
	});

	it('ignores invalid localStorage values and falls back to system preference', async () => {
		for (const invalidValue of ['', 'sepia', 'DARK', 'system', 'null']) {
			localStorage.setItem('scrumHelperLandingTheme', invalidValue);
			stubMatchMedia(true);
			await bootThemeOnly();

			expect(document.documentElement.dataset.theme).toBe('dark');
			expect(document.documentElement.classList.contains('dark')).toBe(true);
		}
	});

	it('maintains in-memory manual choice across system changes even when localStorage throws', async () => {
		const { triggerChange } = stubMatchMedia(false);
		const getSpy = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
			throw new DOMException('Blocked', 'SecurityError');
		});
		const setSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
			throw new DOMException('Quota exceeded', 'QuotaExceededError');
		});

		try {
			mountLandingBody();
			await bootThemeAndLandingScript();

			expect(getSpy).toHaveBeenCalled();
			expect(document.documentElement.dataset.theme).toBe('light');

			const toggleBtn = document.getElementById('theme-toggle');
			expect(toggleBtn).not.toBeNull();
			expect(() => toggleBtn.click()).not.toThrow();
			expect(setSpy).toHaveBeenCalledWith('scrumHelperLandingTheme', 'dark');

			expect(document.documentElement.dataset.theme).toBe('dark');
			expect(document.documentElement.classList.contains('dark')).toBe(true);
			expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');

			// OS switches dark -> light -> dark; explicit manual session choice must stay dark
			triggerChange(false);
			expect(document.documentElement.dataset.theme).toBe('dark');
			expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');

			triggerChange(true);
			triggerChange(false);
			expect(document.documentElement.dataset.theme).toBe('dark');
		} finally {
			getSpy.mockRestore();
			setSpy.mockRestore();
		}
	});

	it('handles throwing localStorage property access gracefully', async () => {
		const originalDesc = Object.getOwnPropertyDescriptor(window, 'localStorage');
		Object.defineProperty(window, 'localStorage', {
			get() {
				throw new DOMException('Storage disabled', 'SecurityError');
			},
			configurable: true,
		});
		try {
			const { triggerChange } = stubMatchMedia(true);
			mountLandingBody();
			await bootThemeAndLandingScript();

			expect(document.documentElement.dataset.theme).toBe('dark');
			const toggleBtn = document.getElementById('theme-toggle');
			expect(() => toggleBtn.click()).not.toThrow();
			expect(document.documentElement.dataset.theme).toBe('light');

			triggerChange(true);
			expect(document.documentElement.dataset.theme).toBe('light');
		} finally {
			if (originalDesc) {
				Object.defineProperty(window, 'localStorage', originalDesc);
			}
		}
	});

	it('updates theme live on system preference changes only when no manual preference was set', async () => {
		const { triggerChange } = stubMatchMedia(false);
		mountLandingBody();
		await bootThemeAndLandingScript();

		const toggleBtn = document.getElementById('theme-toggle');
		expect(document.documentElement.dataset.theme).toBe('light');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');

		triggerChange(true);
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
		expect(toggleBtn.querySelector('.theme-icon-sun')?.classList.contains('hidden')).toBe(false);
		expect(toggleBtn.querySelector('.theme-icon-moon')?.classList.contains('hidden')).toBe(true);

		triggerChange(false);
		expect(document.documentElement.dataset.theme).toBe('light');
		expect(document.documentElement.classList.contains('dark')).toBe(false);
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
		expect(toggleBtn.querySelector('.theme-icon-moon')?.classList.contains('hidden')).toBe(false);
		expect(toggleBtn.querySelector('.theme-icon-sun')?.classList.contains('hidden')).toBe(true);

		// Once manually toggled, subsequent OS changes no longer override the choice
		toggleBtn.click();
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(localStorage.getItem('scrumHelperLandingTheme')).toBe('dark');

		triggerChange(false);
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
	});

	it('supports legacy matchMedia addListener fallback', async () => {
		const { triggerChange } = stubMatchMedia(false, { useLegacyListener: true });
		mountLandingBody();
		await bootThemeAndLandingScript();

		expect(document.documentElement.dataset.theme).toBe('light');
		triggerChange(true);
		expect(document.documentElement.dataset.theme).toBe('dark');
	});

	it('keeps stable "Dark mode" accessible label, toggles aria-pressed and inline SVGs without Tailwind, and uses semantic OS icon class on macOS', async () => {
		Object.defineProperty(navigator, 'userAgent', {
			value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
			configurable: true,
		});
		Object.defineProperty(navigator, 'platform', {
			value: 'MacIntel',
			configurable: true,
		});
		expect(window.tailwind).toBeUndefined();
		stubMatchMedia(false);
		mountLandingBody();
		await bootThemeAndLandingScript();

		const toggleBtn = document.getElementById('theme-toggle');
		const moonIcon = toggleBtn?.querySelector('.theme-icon-moon');
		const sunIcon = toggleBtn?.querySelector('.theme-icon-sun');
		expect(toggleBtn.getAttribute('type')).toBe('button');
		expect(toggleBtn.getAttribute('aria-label')).toBe('Dark mode');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
		expect(moonIcon?.getAttribute('aria-hidden')).toBe('true');
		expect(sunIcon?.getAttribute('aria-hidden')).toBe('true');
		expect(moonIcon?.classList.contains('hidden')).toBe(false);
		expect(sunIcon?.classList.contains('hidden')).toBe(true);

		toggleBtn.click();
		expect(toggleBtn.getAttribute('aria-label')).toBe('Dark mode');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
		expect(moonIcon?.classList.contains('hidden')).toBe(true);
		expect(sunIcon?.classList.contains('hidden')).toBe(false);
		expect(localStorage.getItem('scrumHelperLandingTheme')).toBe('dark');

		// Confirm script.js keeps OS icon legible in dark mode without light-only slate class
		const osIcon = document.getElementById('os-icon');
		expect(osIcon?.classList.contains('landing-os-icon--neutral')).toBe(true);
		expect(osIcon?.classList.contains('text-slate-700')).toBe(false);
	});
});
