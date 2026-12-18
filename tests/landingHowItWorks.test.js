import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = readFileSync(resolve('docs/index.html'), 'utf8');
const css = readFileSync(resolve('docs/style.css'), 'utf8');
const htmlWithoutExternalStylesheets = html.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, '');
const doc = new DOMParser().parseFromString(htmlWithoutExternalStylesheets, 'text/html');

describe('Landing page Part C: How It Works timeline', () => {
	it('renders an ordered timeline list with role="list", semantic theme classes, and no modern-card boxes', () => {
		const section = doc.getElementById('how-it-works');
		expect(section).not.toBeNull();
		expect(section.classList.contains('landing-surface')).toBe(true);
		expect(section.querySelectorAll('.modern-card').length).toBe(0);

		const eyebrow = section.querySelector(':scope > div > .text-center > span');
		const heading = section.querySelector(':scope > div > .text-center > h2');
		const subtitle = section.querySelector(':scope > div > .text-center > p');
		expect(eyebrow?.classList.contains('landing-brand-text')).toBe(true);
		expect(heading?.classList.contains('landing-heading')).toBe(true);
		expect(subtitle?.classList.contains('landing-text-muted')).toBe(true);

		const list = section.querySelector('ol.workflow-timeline');
		expect(list).not.toBeNull();
		expect(list.getAttribute('role')).toBe('list');
		expect(list.querySelectorAll(':scope > li.workflow-step').length).toBe(4);
	});

	it('preserves all four workflow steps, milestones, semantic token classes, and reviewed descriptions', () => {
		const steps = Array.from(doc.querySelectorAll('#how-it-works ol.workflow-timeline > li.workflow-step'));
		const expectedSteps = [
			{
				milestone: '01',
				title: 'Install Scrum Helper',
				description: 'Add the browser extension or download the desktop app.',
			},
			{
				milestone: '02',
				title: 'Connect Accounts',
				description: 'Select your platforms, enter your usernames, and add access tokens in Settings if required.',
			},
			{
				milestone: '03',
				title: 'Choose a Timeframe',
				description: 'Select a daily, weekly or custom reporting period.',
			},
			{
				milestone: '04',
				title: 'Generate & Share',
				description: 'Review, customize and share your Scrum report.',
			},
		];

		expect(steps.length).toBe(expectedSteps.length);
		steps.forEach((step, index) => {
			const expected = expectedSteps[index];
			const milestoneEl = step.querySelector('.workflow-node');
			const titleEl = step.querySelector('h3.workflow-step-title');
			const iconEl = step.querySelector('.workflow-step-icon');
			const descEl = step.querySelector('p.workflow-step-desc');

			expect(milestoneEl?.textContent?.trim()).toBe(expected.milestone);
			expect(titleEl?.textContent?.trim()).toBe(expected.title);
			expect(titleEl?.classList.contains('landing-heading')).toBe(true);
			expect(iconEl?.classList.contains('landing-brand-text')).toBe(true);
			expect(descEl?.textContent?.trim()).toBe(expected.description);
			expect(descEl?.classList.contains('landing-text-muted')).toBe(true);
		});
	});

	it('defines token-based vertical mobile and horizontal desktop timeline rules in docs/style.css', () => {
		expect(css).toContain('.workflow-timeline');
		expect(css).toContain('var(--color-primary-soft)');
		expect(css).toContain('var(--color-primary-border)');
		expect(css).toContain('var(--color-primary-tint-text)');
		expect(css).toContain('grid-template-columns: repeat(4, minmax(0, 1fr))');
		expect(css).not.toContain('!important');
	});
});
