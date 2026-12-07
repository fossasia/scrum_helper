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
	await new Promise((resolveTick) => setTimeout(resolveTick, 0));
}

describe('Landing page scroll-reveal and reduced motion', () => {
	beforeEach(() => {
		mountLandingPage();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(JSON.stringify({ assets: [] }), { status: 200 })),
		);
	});

	afterEach(() => {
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

		await bootLandingScript();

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

		await bootLandingScript();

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

		let changeHandler = null;
		vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
		vi.stubGlobal(
			'matchMedia',
			vi.fn(() => ({
				matches: false,
				addEventListener: vi.fn((event, handler) => {
					if (event === 'change') changeHandler = handler;
				}),
			})),
		);

		for (const el of document.querySelectorAll('section .text-center, section .grid > *, footer > div')) {
			vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top: 1200, bottom: 1400 });
		}

		await bootLandingScript();

		const howItWorksCards = document.querySelectorAll('#how-it-works .modern-card');
		expect(howItWorksCards[0].classList.contains('scroll-reveal')).toBe(true);
		expect(howItWorksCards[0].classList.contains('is-visible')).toBe(false);

		changeHandler?.({ matches: true });

		expect(disconnectSpy).toHaveBeenCalledTimes(1);
		expect(howItWorksCards[0].classList.contains('is-visible')).toBe(true);
		expect(howItWorksCards[0].classList.contains('is-settled')).toBe(true);
		expect(howItWorksCards[1].classList.contains('scroll-reveal-delay-1')).toBe(false);
	});
});
