import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const landingHtml = readFileSync(resolve('docs/index.html'), 'utf8');

function mountLandingPage() {
	const bodyMatch = landingHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
	document.body.innerHTML = bodyMatch ? bodyMatch[1] : landingHtml;
}

function mockPositions(getTopForSection) {
	const sections = Array.from(document.querySelectorAll('section'));
	for (const [index, section] of sections.entries()) {
		const top = getTopForSection(index, section);
		vi.spyOn(section, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 300 });
		for (const el of section.querySelectorAll('.text-center, .modern-card, .grid > *, :scope > div, :scope > div > .flex')) {
			vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 120 });
		}
	}
	const footerContainer = document.querySelector('footer > div');
	if (footerContainer) {
		vi.spyOn(footerContainer, 'getBoundingClientRect').mockReturnValue({ top: 3600, bottom: 3800 });
	}
	return sections;
}

function createObserverStub() {
	const observed = new Set();
	const unobserved = new Set();
	let callback = null;

	class MockIntersectionObserver {
		constructor(cb) {
			callback = cb;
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
			callback?.(entries);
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

	it('hides below-the-fold cards with sequential grid staggers and reveals only intersecting targets', async () => {
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const { observed, unobserved, trigger } = createObserverStub();
		createMatchMediaStub(false);
		const sections = mockPositions((index) => (index === 0 ? 400 : 1000 + index * 400));

		await bootLandingScript(trackedFocusinListeners);

		// Above-the-fold first section stays immediately visible and is not observed
		const aboveFoldHeading = sections[0].querySelector(':scope > div > .text-center');
		const aboveFoldBadgeRow = sections[0].querySelector(':scope > div > .flex');
		expect(aboveFoldHeading.classList.contains('scroll-reveal')).toBe(false);
		expect(aboveFoldBadgeRow.classList.contains('scroll-reveal')).toBe(false);
		expect(observed.has(aboveFoldHeading)).toBe(false);
		expect(observed.has(aboveFoldBadgeRow)).toBe(false);

		// Below-the-fold grid cards start hidden, are passed to observe(), and get sequential DOM-order stagger classes
		const howItWorksCards = Array.from(document.querySelectorAll('#how-it-works .modern-card'));
		expect(howItWorksCards.map((c) => observed.has(c))).toEqual([true, true, true]);
		expect(howItWorksCards.map((c) => unobserved.has(c))).toEqual([false, false, false]);
		expect(howItWorksCards.map((c) => c.classList.contains('scroll-reveal'))).toEqual([true, true, true]);
		expect(howItWorksCards.map((c) => c.classList.contains('is-visible'))).toEqual([false, false, false]);
		expect(howItWorksCards.map((c) => c.className.match(/scroll-reveal-delay-\d/)?.[0] ?? null)).toEqual([
			null,
			'scroll-reveal-delay-1',
			'scroll-reveal-delay-2',
		]);

		const featureCards = Array.from(document.querySelectorAll('#features .modern-card'));
		expect(featureCards.every((c) => observed.has(c) && !unobserved.has(c))).toBe(true);
		expect(featureCards.map((c) => c.className.match(/scroll-reveal-delay-\d/)?.[0] ?? null)).toEqual([
			null,
			'scroll-reveal-delay-1',
			'scroll-reveal-delay-2',
			null,
			'scroll-reveal-delay-1',
			'scroll-reveal-delay-2',
		]);
		expect(howItWorksCards[0].getAttribute('style')).toBeNull();

		// Non-intersecting callback leaves target hidden and still observed
		trigger([{ target: howItWorksCards[1], isIntersecting: false }]);
		expect(howItWorksCards[1].classList.contains('is-visible')).toBe(false);
		expect(unobserved.has(howItWorksCards[1])).toBe(false);

		// Intersecting callback reveals and unobserves only the matching target while off-screen targets stay hidden
		trigger([{ target: howItWorksCards[0], isIntersecting: true }]);
		expect(howItWorksCards[0].classList.contains('is-visible')).toBe(true);
		expect(unobserved.has(howItWorksCards[0])).toBe(true);
		expect(howItWorksCards[1].classList.contains('is-visible')).toBe(false);
		expect(howItWorksCards[2].classList.contains('is-visible')).toBe(false);
		expect(featureCards[0].classList.contains('is-visible')).toBe(false);
		expect(unobserved.has(howItWorksCards[1])).toBe(false);
		expect(unobserved.has(featureCards[0])).toBe(false);

		// Opacity transitionend settles the revealed card
		const transitionEvent = new Event('transitionend');
		Object.defineProperty(transitionEvent, 'propertyName', { value: 'opacity' });
		howItWorksCards[0].dispatchEvent(transitionEvent);
		expect(howItWorksCards[0].classList.contains('is-settled')).toBe(true);
	});

	it('reveals both the integrations bar heading and badge row cleanly when below the fold', async () => {
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const { observed, unobserved, trigger } = createObserverStub();
		createMatchMediaStub(false);
		const sections = mockPositions((index) => 1000 + index * 400);

		await bootLandingScript(trackedFocusinListeners);

		const integrationsHeading = sections[0].querySelector(':scope > div > .text-center');
		const integrationsBadgeRow = sections[0].querySelector(':scope > div > .flex');

		expect(observed.has(integrationsHeading)).toBe(true);
		expect(observed.has(integrationsBadgeRow)).toBe(true);
		expect(unobserved.has(integrationsHeading)).toBe(false);
		expect(unobserved.has(integrationsBadgeRow)).toBe(false);

		expect(integrationsHeading.classList.contains('scroll-reveal')).toBe(true);
		expect(integrationsHeading.classList.contains('is-visible')).toBe(false);
		expect(integrationsBadgeRow.classList.contains('scroll-reveal')).toBe(true);
		expect(integrationsBadgeRow.classList.contains('scroll-reveal-delay-1')).toBe(true);
		expect(integrationsBadgeRow.classList.contains('is-visible')).toBe(false);

		trigger([{ target: integrationsHeading, isIntersecting: true }]);
		expect(integrationsHeading.classList.contains('is-visible')).toBe(true);
		expect(unobserved.has(integrationsHeading)).toBe(true);
		expect(integrationsBadgeRow.classList.contains('is-visible')).toBe(false);
		expect(unobserved.has(integrationsBadgeRow)).toBe(false);

		trigger([{ target: integrationsBadgeRow, isIntersecting: true }]);
		expect(integrationsBadgeRow.classList.contains('is-visible')).toBe(true);
		expect(unobserved.has(integrationsBadgeRow)).toBe(true);
	});

	it('reveals a hidden scroll-reveal card immediately on keyboard focusin while leaving siblings hidden', async () => {
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const { observed, unobserved } = createObserverStub();
		createMatchMediaStub(false);
		mockPositions((index) => 1000 + index * 400);

		await bootLandingScript(trackedFocusinListeners);

		const downloadCard = document.querySelector('#download .modern-card');
		const downloadButton = document.getElementById('download-button');
		const extensionCards = Array.from(document.querySelectorAll('#extensions a.modern-card'));

		expect(observed.has(downloadCard)).toBe(true);
		expect(extensionCards.every((c) => observed.has(c))).toBe(true);
		expect(downloadCard.classList.contains('scroll-reveal')).toBe(true);
		expect(downloadCard.classList.contains('is-visible')).toBe(false);

		downloadButton.dispatchEvent(new Event('focusin', { bubbles: true }));
		expect(downloadCard.classList.contains('is-visible')).toBe(true);
		expect(unobserved.has(downloadCard)).toBe(true);
		expect(extensionCards.every((c) => !c.classList.contains('is-visible') && !unobserved.has(c))).toBe(true);

		extensionCards[0].dispatchEvent(new Event('focusin', { bubbles: true }));
		expect(extensionCards[0].classList.contains('is-visible')).toBe(true);
		expect(unobserved.has(extensionCards[0])).toBe(true);
		expect(extensionCards[1].classList.contains('is-visible')).toBe(false);
		expect(extensionCards[2].classList.contains('is-visible')).toBe(false);
		expect(unobserved.has(extensionCards[1])).toBe(false);
		expect(unobserved.has(extensionCards[2])).toBe(false);
	});

	it('keeps all elements visible and disables the typewriter when prefers-reduced-motion is reduce', async () => {
		vi.useFakeTimers();
		createMatchMediaStub(true);

		const preMarked = document.querySelector('#how-it-works .modern-card');
		preMarked.classList.add('scroll-reveal');

		await bootLandingScript(trackedFocusinListeners);

		expect(document.querySelectorAll('.scroll-reveal:not(.is-visible)')).toHaveLength(0);
		expect(preMarked.classList.contains('is-visible')).toBe(true);
		expect(preMarked.classList.contains('is-settled')).toBe(true);

		const badge = document.getElementById('hero-typing-badge');
		expect(badge.textContent).toBe('seconds.');
		expect(vi.getTimerCount()).toBe(0);

		await vi.advanceTimersByTimeAsync(5000);
		expect(badge.textContent).toBe('seconds.');
	});

	it('reveals hidden elements and cancels the active typewriter timer when reduced motion turns on dynamically', async () => {
		vi.useFakeTimers();
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const { observed } = createObserverStub();
		const changeHandlers = createMatchMediaStub(false);
		mockPositions((index) => 1000 + index * 400);

		await bootLandingScript(trackedFocusinListeners);

		const howItWorksCards = Array.from(document.querySelectorAll('#how-it-works .modern-card'));
		const badge = document.getElementById('hero-typing-badge');
		expect(howItWorksCards.every((c) => observed.has(c))).toBe(true);
		expect(howItWorksCards.every((c) => c.classList.contains('scroll-reveal') && !c.classList.contains('is-visible'))).toBe(
			true,
		);

		// Advance into active typewriter deletion mid-word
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
