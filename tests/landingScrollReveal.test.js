import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const landingHtml = readFileSync(resolve('docs/index.html'), 'utf8');

function mountLandingPage() {
	const bodyMatch = landingHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
	document.body.innerHTML = bodyMatch ? bodyMatch[1] : landingHtml;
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

	it('marks below-the-fold sections and cards with scroll-reveal and reveals on intersection without inline styles', async () => {
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const observed = [];
		const unobserved = [];
		let observerCallback = null;

		class MockIntersectionObserver {
			constructor(callback) {
				observerCallback = callback;
			}
			observe(el) {
				observed.push(el);
			}
			unobserve(el) {
				unobserved.push(el);
			}
			disconnect() {}
		}

		vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
		vi.stubGlobal(
			'matchMedia',
			vi.fn(() => ({
				matches: false,
				addEventListener: vi.fn(),
			})),
		);

		const sections = Array.from(document.querySelectorAll('section'));
		for (const [index, section] of sections.entries()) {
			const top = index === 0 ? 400 : 1000 + index * 400;
			vi.spyOn(section, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 300 });
			for (const el of section.querySelectorAll('.text-center, .modern-card, .grid > *, :scope > div')) {
				vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 120 });
			}
		}
		const footerContainer = document.querySelector('footer > div');
		vi.spyOn(footerContainer, 'getBoundingClientRect').mockReturnValue({ top: 3600, bottom: 3800 });

		await bootLandingScript(trackedFocusinListeners);

		// Above-the-fold first section stays immediately visible without scroll-reveal
		const firstSectionContainer = sections[0].querySelector(':scope > div');
		expect(firstSectionContainer.classList.contains('scroll-reveal')).toBe(false);

		// Below-the-fold cards receive scroll-reveal and stagger delays without inline styles
		const howItWorksCards = document.querySelectorAll('#how-it-works .modern-card');
		expect(howItWorksCards[0].classList.contains('scroll-reveal')).toBe(true);
		expect(howItWorksCards[0].classList.contains('scroll-reveal-delay-1')).toBe(false);
		expect(howItWorksCards[1].classList.contains('scroll-reveal-delay-1')).toBe(true);
		expect(howItWorksCards[2].classList.contains('scroll-reveal-delay-2')).toBe(true);
		expect(howItWorksCards[0].getAttribute('style')).toBeNull();

		expect(observed.length).toBeGreaterThan(0);

		// Trigger intersection for the first card
		observerCallback([{ target: howItWorksCards[0], isIntersecting: true }]);
		expect(howItWorksCards[0].classList.contains('is-visible')).toBe(true);
		expect(unobserved).toContain(howItWorksCards[0]);

		// Simulate opacity transitionend to settle
		const transitionEvent = new Event('transitionend');
		Object.defineProperty(transitionEvent, 'propertyName', { value: 'opacity' });
		howItWorksCards[0].dispatchEvent(transitionEvent);
		expect(howItWorksCards[0].classList.contains('is-settled')).toBe(true);
	});

	it('skips scroll-reveal and IntersectionObserver when prefers-reduced-motion is reduce', async () => {
		const observerSpy = vi.fn();
		vi.stubGlobal('IntersectionObserver', observerSpy);
		vi.stubGlobal(
			'matchMedia',
			vi.fn((query) => ({
				matches: query === '(prefers-reduced-motion: reduce)',
				addEventListener: vi.fn(),
			})),
		);

		await bootLandingScript(trackedFocusinListeners);

		expect(observerSpy).not.toHaveBeenCalled();
		const howItWorksCards = document.querySelectorAll('#how-it-works .modern-card');
		for (const card of howItWorksCards) {
			expect(card.classList.contains('scroll-reveal')).toBe(false);
		}
	});

	it('disconnects observer and reveals all elements if prefers-reduced-motion turns on dynamically', async () => {
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const disconnectSpy = vi.fn();
		class MockIntersectionObserver {
			observe() {}
			unobserve() {}
			disconnect() {
				disconnectSpy();
			}
		}

		const changeHandlers = [];
		vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
		vi.stubGlobal(
			'matchMedia',
			vi.fn(() => ({
				matches: false,
				addEventListener: vi.fn((event, handler) => {
					if (event === 'change') changeHandlers.push(handler);
				}),
			})),
		);

		for (const el of document.querySelectorAll('section .text-center, section .grid > *, footer > div')) {
			vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top: 1200, bottom: 1400 });
		}

		await bootLandingScript(trackedFocusinListeners);

		const howItWorksCards = document.querySelectorAll('#how-it-works .modern-card');
		expect(howItWorksCards[0].classList.contains('scroll-reveal')).toBe(true);
		expect(howItWorksCards[0].classList.contains('is-visible')).toBe(false);

		for (const handler of changeHandlers) {
			handler({ matches: true });
		}

		expect(disconnectSpy).toHaveBeenCalledTimes(1);
		expect(howItWorksCards[0].classList.contains('is-visible')).toBe(true);
		expect(howItWorksCards[0].classList.contains('is-settled')).toBe(true);
		expect(howItWorksCards[1].classList.contains('scroll-reveal-delay-1')).toBe(false);
	});

	it('reveals a hidden scroll-reveal container immediately when a keyboard user focuses a descendant or card', async () => {
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		const unobserved = [];
		class MockIntersectionObserver {
			observe() {}
			unobserve(el) {
				unobserved.push(el);
			}
			disconnect() {}
		}

		vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
		vi.stubGlobal(
			'matchMedia',
			vi.fn(() => ({
				matches: false,
				addEventListener: vi.fn(),
			})),
		);

		for (const el of document.querySelectorAll(
			'section .text-center, section .grid > *, section .modern-card, section > div, footer > div',
		)) {
			vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top: 1200, bottom: 1400 });
		}

		await bootLandingScript(trackedFocusinListeners);

		const downloadCard = document.querySelector('#download .modern-card');
		const downloadButton = document.getElementById('download-button');
		expect(downloadCard.classList.contains('scroll-reveal')).toBe(true);
		expect(downloadCard.classList.contains('is-visible')).toBe(false);

		downloadButton.dispatchEvent(new Event('focusin', { bubbles: true }));

		expect(downloadCard.classList.contains('is-visible')).toBe(true);
		expect(unobserved).toContain(downloadCard);

		const extensionCard = document.querySelector('#extensions a.modern-card');
		expect(extensionCard.classList.contains('scroll-reveal')).toBe(true);
		expect(extensionCard.classList.contains('is-visible')).toBe(false);

		extensionCard.dispatchEvent(new Event('focusin', { bubbles: true }));

		expect(extensionCard.classList.contains('is-visible')).toBe(true);
		expect(unobserved).toContain(extensionCard);
	});

	it('cancels the active typewriter timer and restores full badge text when reduced motion turns on mid-animation', async () => {
		vi.useFakeTimers();
		Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

		class MockIntersectionObserver {
			observe() {}
			unobserve() {}
			disconnect() {}
		}

		const changeHandlers = [];
		vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
		vi.stubGlobal(
			'matchMedia',
			vi.fn(() => ({
				matches: false,
				addEventListener: vi.fn((event, handler) => {
					if (event === 'change') changeHandlers.push(handler);
				}),
			})),
		);

		await bootLandingScript(trackedFocusinListeners);

		const badge = document.getElementById('hero-typing-badge');
		expect(badge.textContent).toBe('seconds.');

		// Start typewriter after 1000ms and advance 160ms (2 more deletions)
		await vi.advanceTimersByTimeAsync(1000);
		expect(badge.textContent).toBe('seconds');
		await vi.advanceTimersByTimeAsync(160);
		expect(badge.textContent).toBe('secon');

		const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
		expect(vi.getTimerCount()).toBeGreaterThan(0);

		for (const handler of changeHandlers) {
			handler({ matches: true });
		}

		expect(clearTimeoutSpy).toHaveBeenCalled();
		expect(badge.textContent).toBe('seconds.');

		// Confirm animation does not resume if timers continue advancing
		await vi.advanceTimersByTimeAsync(5000);
		expect(badge.textContent).toBe('seconds.');
	});
});
