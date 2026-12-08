import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const landingHtml = readFileSync(resolve('docs/index.html'), 'utf8');
const landingCss = readFileSync(resolve('docs/style.css'), 'utf8');

function mountLandingBody() {
	const bodyMatch = landingHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
	document.body.innerHTML = bodyMatch ? bodyMatch[1] : landingHtml;
}

function parseLandingHtmlWithoutExternalLinks() {
	const htmlNoExternalLinks = landingHtml.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, '');
	return new DOMParser().parseFromString(htmlNoExternalLinks, 'text/html');
}

function extractPrePaintScript() {
	const parsedDoc = parseLandingHtmlWithoutExternalLinks();
	const inlineScript = parsedDoc.head.querySelector('script:not([src])');
	return inlineScript?.textContent || '';
}

function runPrePaintScript() {
	const code = extractPrePaintScript();
	new Function(code)();
}

function dispatchStorageChange({ key, newValue = null, storageArea = window.localStorage } = {}) {
	let event;
	try {
		event = new StorageEvent('storage', { key, newValue, storageArea });
	} catch {
		event = new Event('storage');
		Object.defineProperty(event, 'key', { value: key });
		Object.defineProperty(event, 'newValue', { value: newValue });
		Object.defineProperty(event, 'storageArea', { value: storageArea });
	}
	window.dispatchEvent(event);
}

function stubMatchMedia(initialDark, { useLegacyListener = false, initialReducedMotion = false } = {}) {
	const darkListeners = [];
	const motionListeners = [];
	const createMql = (matches, media, list) =>
		useLegacyListener
			? {
					matches,
					media,
					addListener: vi.fn((fn) => list.push(fn)),
					removeListener: vi.fn((fn) => {
						const idx = list.indexOf(fn);
						if (idx !== -1) list.splice(idx, 1);
					}),
				}
			: {
					matches,
					media,
					addEventListener: vi.fn((event, fn) => {
						if (event === 'change') list.push(fn);
					}),
					removeEventListener: vi.fn((event, fn) => {
						if (event === 'change') {
							const idx = list.indexOf(fn);
							if (idx !== -1) list.splice(idx, 1);
						}
					}),
				};

	const darkMql = createMql(initialDark, '(prefers-color-scheme: dark)', darkListeners);
	const motionMql = createMql(initialReducedMotion, '(prefers-reduced-motion: reduce)', motionListeners);

	vi.stubGlobal(
		'matchMedia',
		vi.fn((query) => {
			if (query === '(prefers-color-scheme: dark)') return darkMql;
			if (query === '(prefers-reduced-motion: reduce)') return motionMql;
			return {
				matches: false,
				media: query,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
			};
		}),
	);

	return {
		mql: darkMql,
		motionMql,
		triggerChange(nextDark) {
			darkMql.matches = nextDark;
			for (const fn of [...darkListeners]) {
				fn({ matches: nextDark, media: darkMql.media });
			}
		},
		triggerReducedMotion(nextReduced) {
			motionMql.matches = nextReduced;
			for (const fn of [...motionListeners]) {
				fn({ matches: nextReduced, media: motionMql.media });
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
		activeThemeApi?.detachListeners();
		activeThemeApi = null;
		vi.useRealTimers();
		document.documentElement.removeAttribute('data-theme');
		document.documentElement.classList.remove('dark');
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
		localStorage.clear();
	});

	it('runs minimal inline pre-paint initializer before deferred theme.js and defines tokens and reduced-motion rules without inline styles or !important', () => {
		const htmlNoStylesheets = landingHtml.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, '');
		const parsedDoc = new DOMParser().parseFromString(htmlNoStylesheets, 'text/html');

		expect(parsedDoc.querySelectorAll('style').length).toBe(0);
		expect(parsedDoc.querySelectorAll('[style]').length).toBe(0);

		const inlineScript = parsedDoc.head.querySelector('script:not([src])');
		expect(inlineScript).not.toBeNull();
		expect(inlineScript?.textContent).toContain('scrumHelperLandingTheme');

		const deferredThemeTag = '<script defer src="theme.js"></script>';
		expect(landingHtml).not.toContain('<script src="theme.js"></script>');

		const inlineInitPos = landingHtml.indexOf('<script>');
		const themeScriptPos = landingHtml.indexOf(deferredThemeTag);
		const tailwindPos = landingHtml.indexOf('<script src="https://cdn.tailwindcss.com"></script>');
		const styleLinkPos = landingHtml.indexOf('<link rel="stylesheet" href="style.css">');
		const mainScriptPos = landingHtml.indexOf('<script src="script.js"></script>');
		const bodyPos = landingHtml.indexOf('<body');

		expect(inlineInitPos).toBeGreaterThan(-1);
		expect(inlineInitPos).toBeLessThan(themeScriptPos);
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

		// Reduced-motion CSS rules for scroll-smooth, hero pulse dot, hover scales and transitions
		expect(landingCss).toContain('html.scroll-smooth');
		expect(landingCss).toContain(':root .landing-body .animate-pulse');
		expect(landingCss).toContain('nav.landing-nav a.group:hover > div:first-child');
		expect(landingCss).toContain('#extensions a.group:hover > div:first-child');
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

	it('synchronizes theme state across tabs on storage events and handles removed, cleared, invalid, and unrelated keys', async () => {
		const { triggerChange } = stubMatchMedia(false);
		mountLandingBody();
		const api = await bootThemeOnly();
		await import('../docs/script.js');

		const toggleBtn = document.getElementById('theme-toggle');
		const setSpy = vi.spyOn(window.localStorage, 'setItem');

		// Tab B writes dark -> Tab A adopts dark without writing back to localStorage
		dispatchStorageChange({ key: 'scrumHelperLandingTheme', newValue: 'dark' });
		expect(api.getManualPreference()).toBe('dark');
		expect(api.getActiveTheme()).toBe('dark');
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
		expect(toggleBtn.querySelector('.theme-icon-sun')?.classList.contains('hidden')).toBe(false);
		expect(setSpy).not.toHaveBeenCalled();

		// Unrelated key and sessionStorage events are ignored cleanly
		dispatchStorageChange({ key: 'otherKey', newValue: 'light' });
		dispatchStorageChange({
			key: 'scrumHelperLandingTheme',
			newValue: 'light',
			storageArea: window.sessionStorage,
		});
		expect(api.getManualPreference()).toBe('dark');
		expect(api.getActiveTheme()).toBe('dark');

		// Subsequent OS change still does not override synchronized manual preference
		triggerChange(false);
		expect(api.getActiveTheme()).toBe('dark');

		// Tab B removes the key -> reverts to system theme and re-enables live OS tracking
		dispatchStorageChange({ key: 'scrumHelperLandingTheme', newValue: null });
		expect(api.getManualPreference()).toBeNull();
		expect(api.getActiveTheme()).toBe('light');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
		expect(setSpy).not.toHaveBeenCalled();

		triggerChange(true);
		expect(api.getActiveTheme()).toBe('dark');

		// Tab B writes an invalid theme -> clears manual preference and tracks OS
		dispatchStorageChange({ key: 'scrumHelperLandingTheme', newValue: 'sepia' });
		expect(api.getManualPreference()).toBeNull();
		expect(api.getActiveTheme()).toBe('dark');
		triggerChange(false);
		expect(api.getActiveTheme()).toBe('light');

		// Tab B sets light, then clears all localStorage (key === null) -> reverts to OS without redundant write
		dispatchStorageChange({ key: 'scrumHelperLandingTheme', newValue: 'light' });
		expect(api.getManualPreference()).toBe('light');
		dispatchStorageChange({ key: null, newValue: null });
		expect(api.getManualPreference()).toBeNull();
		triggerChange(true);
		expect(api.getActiveTheme()).toBe('dark');
		expect(setSpy).not.toHaveBeenCalled();
	});

	it('avoids duplicate storage listeners across re-initialization and avoids redundant setItem when stored value already matches', async () => {
		stubMatchMedia(false);
		mountLandingBody();
		localStorage.setItem('scrumHelperLandingTheme', 'dark');

		const addWindowListenerSpy = vi.spyOn(window, 'addEventListener');
		const removeWindowListenerSpy = vi.spyOn(window, 'removeEventListener');
		const api = await bootThemeOnly();

		api.initializeTheme();
		expect(removeWindowListenerSpy).toHaveBeenCalledWith('storage', expect.any(Function));
		expect(addWindowListenerSpy.mock.calls.filter(([evt]) => evt === 'storage')).toHaveLength(2);

		const setSpy = vi.spyOn(window.localStorage, 'setItem');
		api.setManualTheme('dark');
		expect(setSpy).not.toHaveBeenCalled();

		api.setManualTheme('light');
		expect(setSpy).toHaveBeenCalledTimes(1);
		expect(setSpy).toHaveBeenCalledWith('scrumHelperLandingTheme', 'light');
	});

	it('applies inline pre-paint theme before theme.js loads and reconciles preference changes occurring while deferred theme.js is in flight', async () => {
		// 1. Pre-paint script sets dark from OS even when localStorage throws, without needing theme.js
		const { triggerChange } = stubMatchMedia(true);
		const getSpy = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
			throw new DOMException('Blocked', 'SecurityError');
		});
		runPrePaintScript();
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
		getSpy.mockRestore();

		// Even if theme.js fails/is delayed while body parses and script.js runs, DOM keeps pre-paint theme without errors
		mountLandingBody();
		await import('../docs/script.js');
		expect(document.documentElement.dataset.theme).toBe('dark');

		// 2. Suppose OS flips light -> stored dark added by another tab while deferred theme.js was still loading
		triggerChange(false);
		localStorage.setItem('scrumHelperLandingTheme', 'light');
		const api = await bootThemeOnly();
		expect(api.getManualPreference()).toBe('light');
		expect(document.documentElement.dataset.theme).toBe('light');
		expect(document.documentElement.classList.contains('dark')).toBe(false);
		expect(document.getElementById('theme-toggle')?.getAttribute('aria-pressed')).toBe('false');

		// 3. Reconcile OS change during slow deferred load when no stored preference exists
		localStorage.clear();
		runPrePaintScript();
		expect(document.documentElement.dataset.theme).toBe('light');
		triggerChange(true);
		const api2 = await bootThemeOnly();
		expect(api2.getActiveTheme()).toBe('dark');
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(document.getElementById('theme-toggle')?.getAttribute('aria-pressed')).toBe('true');

		// 4. Preserve inline pre-paint dataset.theme when matchMedia is unavailable on delayed init
		vi.stubGlobal('matchMedia', undefined);
		document.documentElement.dataset.theme = 'dark';
		const api3 = await bootThemeOnly();
		expect(api3.getActiveTheme()).toBe('dark');
	});

	it('stops and resets the hero typewriter effect when prefers-reduced-motion: reduce is active or enabled dynamically', async () => {
		vi.useFakeTimers();

		// Case 1: reduced motion enabled on initial load
		stubMatchMedia(false, { initialReducedMotion: true });
		mountLandingBody();
		await bootThemeAndLandingScript();

		const badge = document.getElementById('hero-typing-badge');
		expect(badge?.textContent).toBe('seconds.');
		vi.advanceTimersByTime(5000);
		expect(badge?.textContent).toBe('seconds.');

		// Case 2: reduced motion turned on dynamically mid-typewriter animation
		activeThemeApi?.detachListeners();
		document.body.innerHTML = '';
		const { triggerReducedMotion } = stubMatchMedia(false, { initialReducedMotion: false });
		mountLandingBody();
		await bootThemeAndLandingScript();

		const dynamicBadge = document.getElementById('hero-typing-badge');
		expect(dynamicBadge?.textContent).toBe('seconds.');
		vi.advanceTimersByTime(1250);
		expect(dynamicBadge?.textContent).not.toBe('seconds.');

		triggerReducedMotion(true);
		expect(dynamicBadge?.textContent).toBe('seconds.');
		vi.advanceTimersByTime(5000);
		expect(dynamicBadge?.textContent).toBe('seconds.');
	});
});
