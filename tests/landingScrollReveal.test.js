import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const landingHtml = readFileSync(resolve('docs/index.html'), 'utf8');
const landingCss = readFileSync(resolve('docs/style.css'), 'utf8');
const scriptSource = readFileSync(resolve('docs/script.js'), 'utf8');

function mountLandingPage() {
	const bodyMatch = landingHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
	document.body.innerHTML = bodyMatch ? bodyMatch[1] : landingHtml;
}

function rect(top) {
	return { top, bottom: top + 200, left: 0, right: 0, width: 320, height: 200 };
}

function stubRevealTops(topFor) {
	const spies = new Map();
	for (const el of document.querySelectorAll('.scroll-reveal')) {
		const top = typeof topFor === 'function' ? topFor(el) : topFor;
		spies.set(el, vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(rect(top)));
	}
	return {
		moveTop(el, top) {
			spies.get(el)?.mockReturnValue(rect(top));
		},
	};
}

function createObserverStub() {
	const observed = new Set();
	const unobserved = new Set();
	const callbacks = [];

	class MockIntersectionObserver {
		constructor(cb) {
			callbacks.push(cb);
		}
		observe(target) {
			observed.add(target);
		}
		unobserve(target) {
			unobserved.add(target);
		}
		disconnect() {}
	}

	vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
	return {
		observed,
		unobserved,
		trigger(entries) {
			// The first observer is the scroll-reveal one; later observers animate
			// unrelated components (e.g. the integrations row).
			callbacks[0]?.(entries);
		},
	};
}

function createMatchMediaStub(initialMatches) {
	const changeHandlers = [];
	vi.stubGlobal(
		'matchMedia',
		vi.fn((query) => ({
			matches: query === '(prefers-reduced-motion: reduce)' ? initialMatches : false,
			addEventListener: vi.fn((event, handler) => {
				if (event === 'change') changeHandlers.push(handler);
			}),
		})),
	);
	return changeHandlers;
}

async function bootLandingScript(trackedFocusinListeners) {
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

	const originalAddEventListener = document.addEventListener.bind(document);
	const focusinSpy = vi.spyOn(document, 'addEventListener').mockImplementation((event, handler, options) => {
		if (event === 'focusin' && trackedFocusinListeners) {
			trackedFocusinListeners.push(handler);
		}
		return originalAddEventListener(event, handler, options);
	});
	try {
		await domLoadedHandler?.();
	} finally {
		focusinSpy.mockRestore();
	}
	await Promise.resolve();
	await Promise.resolve();
}

describe('Landing page scroll-reveal and reduced motion', () => {
	const trackedFocusinListeners = [];

	beforeEach(() => {
		document.documentElement.classList.remove('js-scroll-reveal');
		mountLandingPage();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(JSON.stringify({ assets: [] }), { status: 200 })),
		);
	});

	afterEach(() => {
		while (trackedFocusinListeners.length > 0) {
			const handler = trackedFocusinListeners.pop();
			document.removeEventListener('focusin', handler);
		}
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('opts in through the explicit scroll-reveal class instead of structural selectors', () => {
		expect(`${landingHtml}${landingCss}${scriptSource}`).not.toMatch(/^(<{7}|={7}|>{7})/m);
		expect(scriptSource).toContain("document.querySelectorAll('.scroll-reveal')");
		expect(scriptSource).not.toMatch(/:scope\s*>/);
		expect(scriptSource).not.toMatch(/querySelectorAll\('(section|footer|\.grid|\.modern-card)'\)/);
		expect(scriptSource).not.toContain('scroll-reveal-delay-${');

		// Hero/above-the-fold content must not opt in to the reveal animation.
		const hero = document.querySelector('header');
		expect(hero.querySelectorAll('.scroll-reveal')).toHaveLength(0);

		// Below-the-fold sections, cards and footer opt in explicitly.
		for (const card of document.querySelectorAll('#how-it-works .modern-card')) {
			expect(card.classList.contains('scroll-reveal')).toBe(true);
		}
		for (const card of document.querySelectorAll('#features .modern-card')) {
			expect(card.classList.contains('scroll-reveal')).toBe(true);
		}
		for (const card of document.querySelectorAll('#extensions a.modern-card')) {
			expect(card.classList.contains('scroll-reveal')).toBe(true);
		}
		expect(document.querySelector('#download .modern-card').classList.contains('scroll-reveal')).toBe(true);
		expect(document.querySelector('footer > div').classList.contains('scroll-reveal')).toBe(true);

		// Elements that do not opt in stay untouched.
		expect(document.querySelector('#mail-clients .mail-slider').classList.contains('scroll-reveal')).toBe(false);

		// Hover lift is class-based and wired on the main interactive controls.
		expect(document.getElementById('download-button').classList.contains('hover-lift')).toBe(true);
		expect(document.querySelectorAll('.hover-lift').length).toBeGreaterThan(5);
		expect(landingCss).toContain('.hover-lift:hover');
		expect(landingCss).toContain('.hover-lift:active');
		expect(landingCss).not.toContain('header .rounded-2xl.border');
		expect(landingCss).not.toContain('#download a.rounded-xl');
		expect(landingCss).not.toMatch(/nav a\.rounded-lg/);
	});

	it('keeps revealed content visible until the script turns on the JS reveal state', async () => {
		// Without the JS-added state the hidden pre-reveal rule must not apply.
		expect(landingCss).not.toMatch(/^\.scroll-reveal:not\(\.is-visible\)/m);
		expect(landingCss).toContain('.js-scroll-reveal .scroll-reveal:not(.is-visible)');
		expect(scriptSource).toContain("document.documentElement.classList.add('js-scroll-reveal')");

		// Reduced motion disables card and hover transitions and transforms.
		expect(landingCss).toMatch(
			/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.modern-card,\s*\.hover-lift \{\s*transition: none;\s*\}/,
		);
		expect(landingCss).toMatch(
			/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.modern-card\.is-visible:hover,\s*a\.modern-card:active,\s*a\.modern-card\.is-visible:active \{\s*transform: none;\s*\}/,
		);

		// The display font matches the font loaded in docs/index.html.
		expect(scriptSource).toContain("display: ['Plus Jakarta Sans', 'sans-serif']");
		expect(scriptSource).not.toContain("'Outfit'");
		expect(landingHtml).toContain('Plus+Jakarta+Sans');

		// The state is absent before boot and turned on by the observer setup.
		expect(document.documentElement.classList.contains('js-scroll-reveal')).toBe(false);
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
		createObserverStub();
		createMatchMediaStub(false);
		stubRevealTops(1200);

		await bootLandingScript(trackedFocusinListeners);

		expect(document.documentElement.classList.contains('js-scroll-reveal')).toBe(true);
	});

	it('observes only opted-in targets below the fold and leaves other elements alone', async () => {
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const { observed, unobserved } = createObserverStub();
		createMatchMediaStub(false);
		stubRevealTops(1200);

		await bootLandingScript(trackedFocusinListeners);

		const optInTargets = Array.from(document.querySelectorAll('.scroll-reveal'));
		const observedReveals = Array.from(observed).filter((el) => el.classList.contains('scroll-reveal'));
		expect(observedReveals).toHaveLength(optInTargets.length);
		expect(optInTargets.every((el) => observed.has(el))).toBe(true);

		const howItWorksCards = Array.from(document.querySelectorAll('#how-it-works .modern-card'));
		expect(howItWorksCards.map((c) => c.classList.contains('is-visible'))).toEqual([false, false, false]);
		expect(howItWorksCards.map((c) => unobserved.has(c))).toEqual([false, false, false]);
		expect(howItWorksCards.map((c) => c.className.match(/scroll-reveal-delay-\d/)?.[0] ?? null)).toEqual([
			null,
			'scroll-reveal-delay-1',
			'scroll-reveal-delay-2',
		]);

		// Non-opt-in elements are never observed, even below the fold.
		const mailSlider = document.querySelector('#mail-clients .mail-slider');
		expect(observed.has(mailSlider)).toBe(false);
		expect(mailSlider.classList.contains('is-visible')).toBe(false);
		expect(observed.has(document.querySelector('header h1'))).toBe(false);
	});

	it('reveals only an intersecting target and settles it after the opacity transition', async () => {
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const { observed, unobserved, trigger } = createObserverStub();
		createMatchMediaStub(false);
		stubRevealTops(1200);

		await bootLandingScript(trackedFocusinListeners);

		const howItWorksCards = Array.from(document.querySelectorAll('#how-it-works .modern-card'));
		const featureCards = Array.from(document.querySelectorAll('#features .modern-card'));
		expect(featureCards.every((c) => observed.has(c) && !unobserved.has(c))).toBe(true);

		trigger([{ target: howItWorksCards[1], isIntersecting: false }]);
		expect(howItWorksCards[1].classList.contains('is-visible')).toBe(false);
		expect(unobserved.has(howItWorksCards[1])).toBe(false);

		trigger([{ target: howItWorksCards[0], isIntersecting: true }]);
		expect(howItWorksCards[0].classList.contains('is-visible')).toBe(true);
		expect(unobserved.has(howItWorksCards[0])).toBe(true);
		expect(howItWorksCards[1].classList.contains('is-visible')).toBe(false);
		expect(howItWorksCards[2].classList.contains('is-visible')).toBe(false);
		expect(featureCards[0].classList.contains('is-visible')).toBe(false);

		const transitionEvent = new Event('transitionend');
		Object.defineProperty(transitionEvent, 'propertyName', { value: 'opacity' });
		howItWorksCards[0].dispatchEvent(transitionEvent);
		expect(howItWorksCards[0].classList.contains('is-settled')).toBe(true);
	});

	it('shows above-the-fold opt-in targets immediately without observing them', async () => {
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const { observed } = createObserverStub();
		createMatchMediaStub(false);
		stubRevealTops(120);

		await bootLandingScript(trackedFocusinListeners);

		expect(Array.from(observed).filter((el) => el.classList.contains('scroll-reveal'))).toHaveLength(0);
		expect(document.querySelectorAll('.scroll-reveal:not(.is-visible)')).toHaveLength(0);
		expect(document.querySelectorAll('.scroll-reveal:not(.is-settled)')).toHaveLength(0);
	});

	it('reveals a hidden target on keyboard focusin and on hashchange jumps', async () => {
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const { observed, unobserved } = createObserverStub();
		createMatchMediaStub(false);
		const tops = stubRevealTops(1200);

		await bootLandingScript(trackedFocusinListeners);

		const downloadCard = document.querySelector('#download .modern-card');
		const downloadButton = document.getElementById('download-button');
		const extensionCards = Array.from(document.querySelectorAll('#extensions a.modern-card'));

		expect(observed.has(downloadCard)).toBe(true);
		expect(extensionCards.every((c) => observed.has(c))).toBe(true);
		expect(downloadCard.classList.contains('is-visible')).toBe(false);

		downloadButton.dispatchEvent(new Event('focusin', { bubbles: true }));
		expect(downloadCard.classList.contains('is-visible')).toBe(true);
		expect(unobserved.has(downloadCard)).toBe(true);
		expect(extensionCards.every((c) => !c.classList.contains('is-visible') && !unobserved.has(c))).toBe(true);

		// A hash jump scrolls extension cards past the viewport top.
		tops.moveTop(extensionCards[0], 200);
		window.dispatchEvent(new Event('hashchange'));
		expect(extensionCards[0].classList.contains('is-visible')).toBe(true);
		expect(unobserved.has(extensionCards[0])).toBe(true);
		expect(extensionCards[1].classList.contains('is-visible')).toBe(false);
		expect(extensionCards[2].classList.contains('is-visible')).toBe(false);
	});

	it('keeps all opted-in elements visible and disables the typewriter under reduced motion', async () => {
		vi.useFakeTimers();
		createMatchMediaStub(true);

		await bootLandingScript(trackedFocusinListeners);

		expect(document.querySelectorAll('.scroll-reveal:not(.is-visible)')).toHaveLength(0);
		expect(document.querySelectorAll('.scroll-reveal:not(.is-settled)')).toHaveLength(0);
		// Reduced motion never needs the hidden pre-reveal state.
		expect(document.documentElement.classList.contains('js-scroll-reveal')).toBe(false);

		const badge = document.getElementById('hero-typing-badge');
		expect(badge.textContent).toBe('seconds.');
		expect(vi.getTimerCount()).toBe(0);

		await vi.advanceTimersByTimeAsync(5000);
		expect(badge.textContent).toBe('seconds.');
	});

	it('reveals hidden elements and cancels the active typewriter timer when reduced motion turns on', async () => {
		vi.useFakeTimers();
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const { observed } = createObserverStub();
		const changeHandlers = createMatchMediaStub(false);
		stubRevealTops(1200);

		await bootLandingScript(trackedFocusinListeners);

		const howItWorksCards = Array.from(document.querySelectorAll('#how-it-works .modern-card'));
		const badge = document.getElementById('hero-typing-badge');
		expect(howItWorksCards.every((c) => observed.has(c))).toBe(true);
		expect(
			howItWorksCards.every((c) => c.classList.contains('scroll-reveal') && !c.classList.contains('is-visible')),
		).toBe(true);

		await vi.advanceTimersByTimeAsync(1160);
		expect(badge.textContent).toBe('secon');
		expect(vi.getTimerCount()).toBeGreaterThan(0);

		for (const handler of changeHandlers) {
			handler({ matches: true });
		}

		expect(document.querySelectorAll('.scroll-reveal:not(.is-visible)')).toHaveLength(0);
		expect(howItWorksCards.every((c) => c.classList.contains('is-visible') && c.classList.contains('is-settled'))).toBe(
			true,
		);
		expect(howItWorksCards[1].classList.contains('scroll-reveal-delay-1')).toBe(false);
		expect(badge.textContent).toBe('seconds.');
		expect(vi.getTimerCount()).toBe(0);

		await vi.advanceTimersByTimeAsync(5000);
		expect(badge.textContent).toBe('seconds.');
	});
});
