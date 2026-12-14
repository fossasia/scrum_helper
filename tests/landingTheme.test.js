import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const landingHtml = readFileSync(resolve('docs/index.html'), 'utf8');
const landingCss = readFileSync(resolve('docs/style.css'), 'utf8');
const landingScript = readFileSync(resolve('docs/script.js'), 'utf8');

function parseLandingHtmlWithoutExternalLinks() {
	const htmlNoExternalLinks = landingHtml.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, '');
	return new DOMParser().parseFromString(htmlNoExternalLinks, 'text/html');
}

function mountLandingBody() {
	const bodyMatch = landingHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
	document.body.innerHTML = bodyMatch ? bodyMatch[1] : landingHtml;
}

function runPrePaintScript() {
	const parsedDoc = parseLandingHtmlWithoutExternalLinks();
	const inlineScript = parsedDoc.head.querySelector('script:not([src])');
	new Function(inlineScript?.textContent || '')();
}

function stubMatchMedia(initialDark, { useLegacyListener = false } = {}) {
	const darkListeners = [];
	const darkMql = useLegacyListener
		? {
				matches: initialDark,
				media: '(prefers-color-scheme: dark)',
				addListener: vi.fn((fn) => darkListeners.push(fn)),
				removeListener: vi.fn(),
			}
		: {
				matches: initialDark,
				media: '(prefers-color-scheme: dark)',
				addEventListener: vi.fn((event, fn) => {
					if (event === 'change') darkListeners.push(fn);
				}),
				removeEventListener: vi.fn(),
			};

	vi.stubGlobal(
		'matchMedia',
		vi.fn((query) => {
			if (query === '(prefers-color-scheme: dark)') return darkMql;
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
		triggerChange(nextDark) {
			darkMql.matches = nextDark;
			for (const fn of [...darkListeners]) {
				fn({ matches: nextDark, media: darkMql.media });
			}
		},
	};
}

async function bootThemeOnly() {
	vi.resetModules();
	return import('../docs/theme.js');
}

describe('Landing page Part A: design tokens, pre-paint theme & dark mode toggle', () => {
	beforeEach(() => {
		localStorage.clear();
		document.documentElement.removeAttribute('data-theme');
		document.body.innerHTML = '';
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(JSON.stringify({ assets: [] }), { status: 200 })),
		);
	});

	afterEach(() => {
		document.documentElement.removeAttribute('data-theme');
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
		localStorage.clear();
	});

	it('runs minimal inline pre-paint initializer before deferred theme.js and scopes CSS to tokens, nav, and toggle without !important', () => {
		const parsedDoc = parseLandingHtmlWithoutExternalLinks();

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
		expect(landingCss).toMatch(/\.theme-toggle-icon\.hidden\s*\{\s*display:\s*none;\s*\}/);

		// Structural dark-mode selectors for other sections, darkMode: 'class', and PR #1001/#1003 animation changes remain absent
		expect(landingCss).not.toMatch(/:root\[data-theme="dark"\]\s+(?:header|#how-it-works|#features|#download|#extensions|footer)/);
		expect(landingCss).not.toContain('html.scroll-smooth');
		expect(landingCss).not.toContain('.animate-pulse');
		expect(landingScript).not.toContain("darkMode: 'class'");

		// Semantic surface, border, heading and muted text classes are defined and used on hero, section wrappers, and exposed headings/subtitles
		for (const cls of [
			'.landing-surface',
			'.landing-surface-subtle',
			'.landing-border',
			'.landing-heading',
			'.landing-text-muted',
			'.landing-brand-text',
			'.landing-brand-link',
		]) {
			expect(landingCss).toContain(cls);
		}
		const heroHeading = parsedDoc.querySelector('header h1');
		const heroDesc = parsedDoc.querySelector('header p');
		const heroChecklist = parsedDoc.querySelector('header ul');
		const heroTrustMetrics = parsedDoc.querySelector('header .border-t');
		expect(heroHeading?.classList.contains('landing-heading')).toBe(true);
		expect(heroHeading?.classList.contains('text-slate-900')).toBe(false);
		expect(heroDesc?.classList.contains('landing-text-muted')).toBe(true);
		expect(heroDesc?.classList.contains('text-slate-600')).toBe(false);
		expect(heroChecklist?.classList.contains('landing-text-muted')).toBe(true);
		expect(heroChecklist?.classList.contains('text-slate-600')).toBe(false);
		expect(heroTrustMetrics?.classList.contains('landing-text-muted')).toBe(true);
		expect(heroTrustMetrics?.classList.contains('landing-border')).toBe(true);
		expect(heroTrustMetrics?.classList.contains('text-slate-500')).toBe(false);

		for (const icon of parsedDoc.querySelectorAll('header ul i, header .border-t i')) {
			expect(icon.classList.contains('landing-brand-text')).toBe(true);
			expect(icon.classList.contains('text-brand-600')).toBe(false);
		}

		const sections = Array.from(parsedDoc.querySelectorAll('body > section'));
		expect(sections.length).toBe(7);
		for (const section of sections) {
			expect(section.classList.contains('bg-white')).toBe(false);
			expect(section.classList.contains('bg-slate-50/70')).toBe(false);
			expect(section.classList.contains('border-slate-200/70')).toBe(false);
			expect(
				section.classList.contains('landing-surface') || section.classList.contains('landing-surface-subtle'),
			).toBe(true);
			const eyebrow = section.querySelector(':scope > div > .text-center > span');
			if (eyebrow) {
				expect(eyebrow.classList.contains('landing-brand-text')).toBe(true);
				expect(eyebrow.classList.contains('text-brand-600')).toBe(false);
			}
			const sectionHeading = section.querySelector(':scope > div h2');
			expect(sectionHeading?.classList.contains('landing-heading')).toBe(true);
			expect(sectionHeading?.classList.contains('text-slate-900')).toBe(false);
			const exposedLabelOrDesc = section.querySelector(':scope > div > p, :scope > div > .text-center > p');
			expect(exposedLabelOrDesc?.classList.contains('landing-text-muted')).toBe(true);
			expect(exposedLabelOrDesc?.classList.contains('text-slate-500')).toBe(false);
			expect(exposedLabelOrDesc?.classList.contains('text-slate-600')).toBe(false);
		}

		const fossasiaLink = parsedDoc.querySelector('footer p a[href="https://fossasia.org/"]');
		expect(fossasiaLink?.classList.contains('landing-brand-link')).toBe(true);
		expect(fossasiaLink?.classList.contains('text-brand-600')).toBe(false);
		expect(fossasiaLink?.classList.contains('hover:text-brand-700')).toBe(false);
		expect(parsedDoc.getElementById('hero-typing-badge')?.classList.contains('text-brand-600')).toBe(true);
	});

	it('wires toggle via DOMContentLoaded during loading without window globals or duplicate click listeners', async () => {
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

			// Re-invoking initToggle() must not register duplicate click handlers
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

		stubMatchMedia(false);
		await bootThemeOnly();
		expect(document.documentElement.dataset.theme).toBe('light');
	});

	it('respects valid stored light/dark preferences over system preference', async () => {
		localStorage.setItem('scrumHelperLandingTheme', 'light');
		stubMatchMedia(true);
		await bootThemeOnly();
		expect(document.documentElement.dataset.theme).toBe('light');

		localStorage.setItem('scrumHelperLandingTheme', 'dark');
		stubMatchMedia(false);
		await bootThemeOnly();
		expect(document.documentElement.dataset.theme).toBe('dark');
	});

	it('ignores invalid localStorage values and falls back to system preference', async () => {
		for (const invalidValue of ['', 'sepia', 'DARK', 'system', 'null']) {
			localStorage.setItem('scrumHelperLandingTheme', invalidValue);
			stubMatchMedia(true);
			await bootThemeOnly();
			expect(document.documentElement.dataset.theme).toBe('dark');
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
			await bootThemeOnly();

			expect(getSpy).toHaveBeenCalled();
			expect(document.documentElement.dataset.theme).toBe('light');

			const toggleBtn = document.getElementById('theme-toggle');
			expect(() => toggleBtn.click()).not.toThrow();
			expect(setSpy).toHaveBeenCalledWith('scrumHelperLandingTheme', 'dark');
			expect(document.documentElement.dataset.theme).toBe('dark');
			expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');

			// OS switches dark -> light -> dark; explicit manual session choice must stay dark
			triggerChange(false);
			triggerChange(true);
			triggerChange(false);
			expect(document.documentElement.dataset.theme).toBe('dark');
			expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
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
			await bootThemeOnly();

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
		await bootThemeOnly();

		const toggleBtn = document.getElementById('theme-toggle');
		expect(document.documentElement.dataset.theme).toBe('light');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');

		triggerChange(true);
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
		expect(toggleBtn.querySelector('.theme-icon-sun')?.classList.contains('hidden')).toBe(false);
		expect(toggleBtn.querySelector('.theme-icon-moon')?.classList.contains('hidden')).toBe(true);

		triggerChange(false);
		expect(document.documentElement.dataset.theme).toBe('light');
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
		await bootThemeOnly();

		expect(document.documentElement.dataset.theme).toBe('light');
		triggerChange(true);
		expect(document.documentElement.dataset.theme).toBe('dark');
	});

	it('keeps stable "Dark mode" accessible label and toggles aria-pressed and inline SVGs without Tailwind', async () => {
		expect(window.tailwind).toBeUndefined();
		stubMatchMedia(false);
		mountLandingBody();
		await bootThemeOnly();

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
	});

	it('applies inline pre-paint theme before theme.js loads and reconciles preference changes during loading', async () => {
		const { triggerChange } = stubMatchMedia(true);
		const getSpy = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
			throw new DOMException('Blocked', 'SecurityError');
		});
		runPrePaintScript();
		expect(document.documentElement.dataset.theme).toBe('dark');
		getSpy.mockRestore();

		// Landing page still renders cleanly without errors even if theme.js is delayed or fails
		mountLandingBody();
		vi.resetModules();
		await import('../docs/script.js');
		expect(document.documentElement.dataset.theme).toBe('dark');

		// Reconcile stored preference added while deferred theme.js was in flight
		triggerChange(false);
		localStorage.setItem('scrumHelperLandingTheme', 'light');
		await bootThemeOnly();
		expect(document.documentElement.dataset.theme).toBe('light');
		expect(document.getElementById('theme-toggle')?.getAttribute('aria-pressed')).toBe('false');

		// Reconcile OS change during delayed load when no stored preference exists
		localStorage.clear();
		runPrePaintScript();
		expect(document.documentElement.dataset.theme).toBe('light');
		triggerChange(true);
		await bootThemeOnly();
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(document.getElementById('theme-toggle')?.getAttribute('aria-pressed')).toBe('true');

		// Adopt pre-rendered dataset.theme when matchMedia is unavailable
		vi.stubGlobal('matchMedia', undefined);
		document.documentElement.dataset.theme = 'dark';
		await bootThemeOnly();
		expect(document.documentElement.dataset.theme).toBe('dark');
	});
});
