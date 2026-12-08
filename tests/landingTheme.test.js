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

function stripCssComments(css) {
	return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function normalizeCssText(text) {
	return text.replace(/\s+/g, ' ').trim();
}

function extractBalancedBlock(text, openBraceIdx) {
	let depth = 0;
	let quote = null;
	for (let i = openBraceIdx; i < text.length; i++) {
		const ch = text[i];
		if (quote) {
			if (ch === '\\') {
				i++;
			} else if (ch === quote) {
				quote = null;
			}
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
		} else if (ch === '{') {
			depth++;
		} else if (ch === '}') {
			depth--;
			if (depth === 0) {
				return {
					body: text.slice(openBraceIdx + 1, i),
					endIndex: i,
				};
			}
		}
	}
	throw new Error(`Unbalanced CSS block starting at index ${openBraceIdx}`);
}

function parseCssRuleBlockList(cssBody) {
	const rules = [];
	let i = 0;
	while (i < cssBody.length) {
		while (i < cssBody.length && /\s/.test(cssBody[i])) i++;
		if (i >= cssBody.length) break;

		const openIdx = cssBody.indexOf('{', i);
		if (openIdx === -1) break;

		const selectorRaw = normalizeCssText(cssBody.slice(i, openIdx));
		const { body, endIndex } = extractBalancedBlock(cssBody, openIdx);
		i = endIndex + 1;

		if (selectorRaw.startsWith('@')) continue;

		const selectors = selectorRaw
			.split(',')
			.map((s) => normalizeCssText(s))
			.filter(Boolean);
		const declarations = new Map();
		for (const decl of body.split(';')) {
			const colonIdx = decl.indexOf(':');
			if (colonIdx === -1) continue;
			const prop = normalizeCssText(decl.slice(0, colonIdx)).toLowerCase();
			const value = normalizeCssText(decl.slice(colonIdx + 1)).toLowerCase();
			if (prop) declarations.set(prop, value);
		}
		rules.push({ selectors, declarations });
	}
	return rules;
}

function extractReducedMotionRules(css) {
	const cleaned = stripCssComments(css);
	const rules = [];
	const mediaRegex = /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{/g;
	for (const match of cleaned.matchAll(mediaRegex)) {
		const openIdx = match.index + match[0].length - 1;
		const { body } = extractBalancedBlock(cleaned, openIdx);
		rules.push(...parseCssRuleBlockList(body));
	}
	return rules;
}

function expectCssRuleDeclaration(rules, expectedSelector, expectedDeclarations) {
	const target = normalizeCssText(expectedSelector);
	const matchingRules = rules.filter((rule) => rule.selectors.includes(target));
	expect(matchingRules.length).toBeGreaterThan(0);

	const hasAllDeclarations = matchingRules.some((rule) =>
		Object.entries(expectedDeclarations).every(
			([prop, value]) => rule.declarations.get(prop.toLowerCase()) === value.toLowerCase(),
		),
	);
	expect(hasAllDeclarations).toBe(true);
}

function dispatchRawStorageEvent({ key, newValue = null, oldValue = null, storageArea } = {}) {
	const event = new StorageEvent('storage', { key, newValue, oldValue, storageArea });
	window.dispatchEvent(event);
}

function simulateTabStorageMutation({ key, newValue = null } = {}) {
	const oldValue = key === null ? null : window.localStorage.getItem(key);
	if (key === null) {
		window.localStorage.clear();
	} else if (newValue === null) {
		window.localStorage.removeItem(key);
	} else {
		window.localStorage.setItem(key, newValue);
	}
	dispatchRawStorageEvent({ key, newValue, oldValue, storageArea: window.localStorage });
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
	activeThemeApi?.detachListeners();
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
		vi.clearAllTimers();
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

		// Verify exact reduced-motion CSS declarations inside @media (prefers-reduced-motion: reduce)
		const reducedMotionRules = extractReducedMotionRules(landingCss);
		expect(reducedMotionRules.length).toBeGreaterThan(0);
		expect(reducedMotionRules.some((rule) => rule.selectors.includes('*'))).toBe(false);

		expectCssRuleDeclaration(reducedMotionRules, 'html.scroll-smooth', { 'scroll-behavior': 'auto' });
		expectCssRuleDeclaration(reducedMotionRules, ':root .landing-body .animate-pulse', { animation: 'none' });
		expectCssRuleDeclaration(reducedMotionRules, 'nav.landing-nav a.group:hover > div:first-child', {
			transform: 'none',
			transition: 'none',
		});
		expectCssRuleDeclaration(reducedMotionRules, '#extensions a.group:hover > div:first-child', {
			transform: 'none',
			transition: 'none',
		});
		expectCssRuleDeclaration(reducedMotionRules, '.landing-body .modern-card:hover', {
			transform: 'none',
			transition: 'none',
		});
		for (const transitionSelector of [
			'nav.landing-nav a.group > div:first-child',
			'#extensions a.group > div:first-child',
			'.landing-body .modern-card',
			'.landing-body .landing-nav',
			'.landing-body .theme-toggle-btn',
			'.landing-body .landing-btn-primary',
			'.landing-body header a',
			'.landing-body #download a',
			'.landing-body footer a',
		]) {
			expectCssRuleDeclaration(reducedMotionRules, transitionSelector, { transition: 'none' });
		}

		// Preserve normal animations/transitions outside reduced motion
		const normalRules = parseCssRuleBlockList(stripCssComments(landingCss));
		expectCssRuleDeclaration(normalRules, '.modern-card:hover', { transform: 'translatey(-2px)' });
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

		const toggleBtn = document.getElementById('theme-toggle');
		const setSpy = vi.spyOn(window.localStorage, 'setItem');

		// Tab B writes dark -> Tab A adopts dark without writing back to localStorage
		simulateTabStorageMutation({ key: 'scrumHelperLandingTheme', newValue: 'dark' });
		expect(api.getManualPreference()).toBe('dark');
		expect(api.getActiveTheme()).toBe('dark');
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
		expect(toggleBtn.querySelector('.theme-icon-sun')?.classList.contains('hidden')).toBe(false);
		expect(setSpy).toHaveBeenCalledTimes(1); // Only the helper simulating Tab B's setItem; theme.js made 0 writes

		setSpy.mockClear();

		// Unrelated key, sessionStorage, and missing storageArea events are ignored cleanly
		dispatchRawStorageEvent({ key: 'otherKey', newValue: 'light', storageArea: window.localStorage });
		dispatchRawStorageEvent({
			key: 'scrumHelperLandingTheme',
			newValue: 'light',
			storageArea: window.sessionStorage,
		});
		dispatchRawStorageEvent({ key: 'scrumHelperLandingTheme', newValue: 'light', storageArea: null });
		expect(api.getManualPreference()).toBe('dark');
		expect(api.getActiveTheme()).toBe('dark');
		expect(setSpy).not.toHaveBeenCalled();

		// Subsequent OS change still does not override synchronized manual preference
		triggerChange(false);
		expect(api.getActiveTheme()).toBe('dark');

		// Tab B removes the key -> reverts to system theme and re-enables live OS tracking
		simulateTabStorageMutation({ key: 'scrumHelperLandingTheme', newValue: null });
		expect(api.getManualPreference()).toBeNull();
		expect(api.getActiveTheme()).toBe('light');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
		expect(setSpy).not.toHaveBeenCalled();

		triggerChange(true);
		expect(api.getActiveTheme()).toBe('dark');

		// Tab B writes an invalid theme -> clears manual preference and tracks OS
		simulateTabStorageMutation({ key: 'scrumHelperLandingTheme', newValue: 'sepia' });
		expect(api.getManualPreference()).toBeNull();
		expect(api.getActiveTheme()).toBe('dark');
		triggerChange(false);
		expect(api.getActiveTheme()).toBe('light');

		setSpy.mockClear();

		// Tab B sets light, then clears all localStorage (key === null) -> reverts to OS without redundant write
		simulateTabStorageMutation({ key: 'scrumHelperLandingTheme', newValue: 'light' });
		expect(api.getManualPreference()).toBe('light');
		setSpy.mockClear();
		simulateTabStorageMutation({ key: null, newValue: null });
		expect(api.getManualPreference()).toBeNull();
		triggerChange(true);
		expect(api.getActiveTheme()).toBe('dark');
		expect(setSpy).not.toHaveBeenCalled();
	});

	it('ignores delayed or out-of-order storage events when localStorage already holds a newer state', async () => {
		const { triggerChange } = stubMatchMedia(true);
		mountLandingBody();
		const api = await bootThemeOnly();
		const toggleBtn = document.getElementById('theme-toggle');

		// 1. User selects light locally; queued stale 'dark' event arrives late -> must preserve 'light'
		api.setManualTheme('light');
		dispatchRawStorageEvent({
			key: 'scrumHelperLandingTheme',
			newValue: 'dark',
			oldValue: null,
			storageArea: window.localStorage,
		});
		expect(api.getManualPreference()).toBe('light');
		expect(api.getActiveTheme()).toBe('light');
		expect(document.documentElement.dataset.theme).toBe('light');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');

		// 2. Stale removal / stale clear / stale invalid events arriving after newer 'dark' write -> preserve 'dark'
		api.setManualTheme('dark');
		dispatchRawStorageEvent({
			key: 'scrumHelperLandingTheme',
			newValue: null,
			oldValue: 'light',
			storageArea: window.localStorage,
		});
		dispatchRawStorageEvent({
			key: null,
			newValue: null,
			oldValue: null,
			storageArea: window.localStorage,
		});
		dispatchRawStorageEvent({
			key: 'scrumHelperLandingTheme',
			newValue: 'sepia',
			oldValue: null,
			storageArea: window.localStorage,
		});
		expect(api.getManualPreference()).toBe('dark');
		expect(api.getActiveTheme()).toBe('dark');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');

		// 3. Key is actually removed, then stale 'light' event arrives late -> must stay reverted to OS ('dark')
		simulateTabStorageMutation({ key: 'scrumHelperLandingTheme', newValue: null });
		expect(api.getManualPreference()).toBeNull();
		expect(api.getActiveTheme()).toBe('dark');

		dispatchRawStorageEvent({
			key: 'scrumHelperLandingTheme',
			newValue: 'light',
			oldValue: null,
			storageArea: window.localStorage,
		});
		expect(api.getManualPreference()).toBeNull();
		expect(api.getActiveTheme()).toBe('dark');
		triggerChange(false);
		expect(api.getActiveTheme()).toBe('light');

		// 4. If storage.getItem throws during event dispatch, preserve existing manual state
		api.setManualTheme('dark');
		const getItemSpy = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
			throw new DOMException('Blocked', 'SecurityError');
		});
		dispatchRawStorageEvent({
			key: 'scrumHelperLandingTheme',
			newValue: 'light',
			storageArea: window.localStorage,
		});
		expect(api.getManualPreference()).toBe('dark');
		expect(api.getActiveTheme()).toBe('dark');
		getItemSpy.mockRestore();
	});

	it('rejects sessionStorage or missing-storageArea events when localStorage is blocked or accessible', async () => {
		// Case A: localStorage accessible, no manual preference, OS dark -> foreign storageArea cannot override system theme
		const { triggerChange } = stubMatchMedia(true);
		mountLandingBody();
		const api = await bootThemeOnly();

		window.sessionStorage.setItem('scrumHelperLandingTheme', 'light');
		dispatchRawStorageEvent({
			key: 'scrumHelperLandingTheme',
			newValue: 'light',
			storageArea: window.sessionStorage,
		});
		dispatchRawStorageEvent({
			key: 'scrumHelperLandingTheme',
			newValue: 'light',
			storageArea: null,
		});
		expect(api.getManualPreference()).toBeNull();
		expect(api.getActiveTheme()).toBe('dark');

		// Case B: localStorage inaccessible -> sessionStorage and null storageArea events cannot clobber OS or in-memory selection
		const originalDesc = Object.getOwnPropertyDescriptor(window, 'localStorage');
		Object.defineProperty(window, 'localStorage', {
			get() {
				throw new DOMException('Storage disabled', 'SecurityError');
			},
			configurable: true,
		});
		try {
			const blockedApi = await bootThemeOnly();
			expect(blockedApi.getActiveTheme()).toBe('dark');

			dispatchRawStorageEvent({
				key: 'scrumHelperLandingTheme',
				newValue: 'light',
				storageArea: window.sessionStorage,
			});
			dispatchRawStorageEvent({
				key: 'scrumHelperLandingTheme',
				newValue: null,
				storageArea: window.sessionStorage,
			});
			dispatchRawStorageEvent({
				key: 'scrumHelperLandingTheme',
				newValue: 'light',
				storageArea: null,
			});
			expect(blockedApi.getManualPreference()).toBeNull();
			expect(blockedApi.getActiveTheme()).toBe('dark');

			triggerChange(false);
			expect(blockedApi.getActiveTheme()).toBe('light');

			// Explicit in-memory choice while localStorage is blocked cannot be cleared by sessionStorage events
			const toggleBtn = document.getElementById('theme-toggle');
			toggleBtn.click();
			expect(blockedApi.getManualPreference()).toBe('dark');
			expect(blockedApi.getActiveTheme()).toBe('dark');

			dispatchRawStorageEvent({
				key: 'scrumHelperLandingTheme',
				newValue: null,
				storageArea: window.sessionStorage,
			});
			dispatchRawStorageEvent({
				key: null,
				newValue: null,
				storageArea: window.sessionStorage,
			});
			dispatchRawStorageEvent({
				key: 'scrumHelperLandingTheme',
				newValue: 'light',
				storageArea: null,
			});
			expect(blockedApi.getManualPreference()).toBe('dark');
			expect(blockedApi.getActiveTheme()).toBe('dark');
			triggerChange(false);
			expect(blockedApi.getActiveTheme()).toBe('dark');
		} finally {
			window.sessionStorage.clear();
			if (originalDesc) {
				Object.defineProperty(window, 'localStorage', originalDesc);
			}
		}
	});

	it('detaches previous module instance listeners on bootThemeOnly so stale modules cannot leak', async () => {
		stubMatchMedia(false);
		mountLandingBody();

		const firstApi = await bootThemeOnly();
		const removeSpy = vi.spyOn(window, 'removeEventListener');

		const secondApi = await bootThemeOnly();
		expect(removeSpy).toHaveBeenCalledWith('storage', expect.any(Function));

		// Explicitly detach active instance too and verify events no longer mutate active theme via leaked prior module
		secondApi.detachListeners();
		localStorage.setItem('scrumHelperLandingTheme', 'dark');
		dispatchRawStorageEvent({
			key: 'scrumHelperLandingTheme',
			newValue: 'dark',
			storageArea: window.localStorage,
		});
		expect(firstApi.getActiveTheme()).toBe('light');
		expect(secondApi.getActiveTheme()).toBe('light');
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

	it('does not start hero typewriter when prefers-reduced-motion: reduce is active on load', async () => {
		vi.useFakeTimers();
		stubMatchMedia(false, { initialReducedMotion: true });
		mountLandingBody();
		await bootThemeAndLandingScript();

		const badge = document.getElementById('hero-typing-badge');
		expect(badge?.textContent).toBe('seconds.');
		vi.advanceTimersByTime(5000);
		expect(badge?.textContent).toBe('seconds.');
	});

	it('stops and resets the hero typewriter effect when prefers-reduced-motion: reduce is enabled dynamically', async () => {
		vi.useFakeTimers();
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

	it('preserves an unpersisted manual override against queued storage events, removal/clear, and OS changes until storage catches up', async () => {
		const { triggerChange } = stubMatchMedia(true);
		mountLandingBody();
		localStorage.setItem('scrumHelperLandingTheme', 'dark');

		const api = await bootThemeOnly();
		const toggleBtn = document.getElementById('theme-toggle');
		expect(api.getActiveTheme()).toBe('dark');
		expect(api.getManualPreference()).toBe('dark');

		// 1 & 2. Storage read succeeds ('dark'), but setItem('light') throws; delayed 'dark' event arrives late
		const setItemSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
			throw new DOMException('Quota exceeded', 'QuotaExceededError');
		});
		try {
			api.setManualTheme('light');
			expect(api.getManualPreference()).toBe('light');
			expect(api.getActiveTheme()).toBe('light');
			expect(document.documentElement.dataset.theme).toBe('light');
			expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
			expect(localStorage.getItem('scrumHelperLandingTheme')).toBe('dark');

			dispatchRawStorageEvent({
				key: 'scrumHelperLandingTheme',
				newValue: 'dark',
				oldValue: 'light',
				storageArea: window.localStorage,
			});
			expect(api.getManualPreference()).toBe('light');
			expect(api.getActiveTheme()).toBe('light');
			expect(document.documentElement.dataset.theme).toBe('light');
			expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');

			// 3. Removal and clear events during unpersisted manual override must also preserve 'light'
			localStorage.removeItem('scrumHelperLandingTheme');
			dispatchRawStorageEvent({
				key: 'scrumHelperLandingTheme',
				newValue: null,
				oldValue: 'dark',
				storageArea: window.localStorage,
			});
			expect(api.getManualPreference()).toBe('light');
			expect(api.getActiveTheme()).toBe('light');

			dispatchRawStorageEvent({
				key: null,
				newValue: null,
				oldValue: null,
				storageArea: window.localStorage,
			});
			expect(api.getManualPreference()).toBe('light');
			expect(api.getActiveTheme()).toBe('light');

			// 4. OS preference changes during unpersisted manual override must not override 'light'
			triggerChange(false);
			triggerChange(true);
			expect(api.getManualPreference()).toBe('light');
			expect(api.getActiveTheme()).toBe('light');
		} finally {
			setItemSpy.mockRestore();
		}

		// 5. Once persistence succeeds on a later selection, normal cross-tab sync resumes
		api.setManualTheme('dark');
		expect(api.getActiveTheme()).toBe('dark');
		expect(localStorage.getItem('scrumHelperLandingTheme')).toBe('dark');

		simulateTabStorageMutation({ key: 'scrumHelperLandingTheme', newValue: 'light' });
		expect(api.getManualPreference()).toBe('light');
		expect(api.getActiveTheme()).toBe('light');
		expect(document.documentElement.dataset.theme).toBe('light');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
	});

	it('clears unpersisted override state without redundant writes when manual selection matches existing stored value', async () => {
		stubMatchMedia(false);
		mountLandingBody();
		localStorage.setItem('scrumHelperLandingTheme', 'dark');

		const api = await bootThemeOnly();
		const setItemSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
			throw new DOMException('Quota exceeded', 'QuotaExceededError');
		});
		try {
			// Failed write leaves localStorage at 'dark' while in-memory override is 'light'
			api.setManualTheme('light');
			expect(api.getActiveTheme()).toBe('light');

			// Manual selection matching already-stored 'dark' clears unpersisted override without invoking setItem
			setItemSpy.mockClear();
			api.setManualTheme('dark');
			expect(setItemSpy).not.toHaveBeenCalled();
			expect(api.getManualPreference()).toBe('dark');
			expect(api.getActiveTheme()).toBe('dark');
		} finally {
			setItemSpy.mockRestore();
		}

		// Normal cross-tab synchronization resumes immediately afterward
		simulateTabStorageMutation({ key: 'scrumHelperLandingTheme', newValue: 'light' });
		expect(api.getManualPreference()).toBe('light');
		expect(api.getActiveTheme()).toBe('light');
		expect(document.documentElement.dataset.theme).toBe('light');
	});
});
