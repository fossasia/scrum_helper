import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/scripts/nextPlansHelper.js';

const localesDir = path.resolve(__dirname, '../src/_locales');
const locales = readdirSync(localesDir);

function loadMessages(locale) {
	return JSON.parse(readFileSync(path.join(localesDir, locale, 'messages.json'), 'utf8'));
}

function useLocale(locale) {
	const messages = loadMessages(locale);
	vi.spyOn(chrome.i18n, 'getMessage').mockImplementation((key, substitutions = []) =>
		(messages[key]?.message ?? '').replace(/\$(\d)/g, (_, index) => substitutions[index - 1] ?? ''),
	);
}

async function renderScope(settings) {
	vi.spyOn(browser.storage.local, 'get').mockResolvedValue({
		githubUsername: 'alice',
		githubToken: 'github-test',
		gitlabUsername: 'alice',
		gitlabToken: 'gitlab-test',
		...settings,
	});
	await window.loadAssignedIssues();
	return document.querySelector('.scope-info').textContent;
}

const githubFilter = {
	selectedPlatforms: ['github'],
	useRepoFilter: true,
	selectedRepos: ['team/one', 'team/two'],
};

describe('Next Plans scope text', () => {
	let previousRegistry;

	beforeEach(() => {
		localStorage.clear();
		document.body.innerHTML =
			'<input id="includeNextPlans" type="checkbox" checked><div id="assignedIssuesSelector"></div>';
		previousRegistry = window.PlatformRegistry;
		window.PlatformRegistry = { get: () => ({ fetchAssignedIssues: async () => [] }) };
	});

	afterEach(() => {
		window.PlatformRegistry = previousRegistry;
		vi.restoreAllMocks();
		localStorage.clear();
		document.body.innerHTML = '';
	});

	it('keeps the existing English text', async () => {
		useLocale('en');

		expect(await renderScope({ selectedPlatforms: ['github'] })).toBe('Showing issues from: All repositories');
		expect(await renderScope(githubFilter)).toBe('Showing issues from: 2 GitHub repositories');
		expect(await renderScope({ ...githubFilter, selectedPlatforms: ['github', 'codeberg'] })).toBe(
			'Showing issues from: 2 GitHub, all Codeberg repositories',
		);
	});

	it.each(locales.filter((locale) => locale !== 'en'))('translates the scope text in %s', async (locale) => {
		useLocale(locale);

		const all = await renderScope({ selectedPlatforms: ['github'] });
		expect(all).toBe(loadMessages(locale).showingIssuesFromAll.message);
		expect(all).not.toContain('Showing issues from');

		const filtered = await renderScope(githubFilter);
		expect(filtered).toBe(loadMessages(locale).showingIssuesFromSelected.message.replace('$1', '2 GitHub'));
		expect(filtered).toContain('2 GitHub');
		expect(filtered).not.toContain('Showing issues from');
	});
});
