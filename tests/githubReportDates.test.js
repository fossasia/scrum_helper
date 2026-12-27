import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/scripts/githubHelper.js';
import '../src/scripts/domSanitizer.js';

describe('GitHub report calendar dates', () => {
	afterEach(() => {
		document.getElementById('scrumReport')?.remove();
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		browser.storage.local.get.mockReset().mockResolvedValue({});
		browser.storage.local.set.mockReset().mockResolvedValue({});
	});

	function issue(number, title, date) {
		return {
			number,
			title,
			state: 'open',
			repository_url: 'https://api.github.com/repos/octocat/demo',
			html_url: `https://github.com/octocat/demo/issues/${number}`,
			created_at: date,
			updated_at: date,
		};
	}

	async function generateReport(now, selectedTimeframe, items = []) {
		vi.stubEnv('TZ', 'America/Los_Angeles');
		vi.resetModules();
		await import('../src/scripts/scrumHelper.js');
		vi.useFakeTimers();
		vi.setSystemTime(new Date(now));
		const settings = { platform: 'github', githubUsername: 'octocat', selectedTimeframe, showCommits: true };
		browser.storage.local.get.mockImplementation(async (_keys, callback) => {
			callback?.(settings);
			return settings;
		});
		browser.storage.local.set.mockImplementation(async (_items, callback) => callback?.());
		const requests = vi.fn(async (url) => ({
			ok: true,
			status: 200,
			headers: new Headers(),
			json: async () => ({ items: new URL(url).searchParams.get('q')?.startsWith('author:') ? items : [] }),
		}));
		vi.stubGlobal('fetch', requests);

		window.generateScrumReport();
		await vi.runOnlyPendingTimersAsync();
		return requests;
	}

	it.each([
		['2026-03-09T00:30:00', 'yesterdayContribution', '2026-03-08..2026-03-08'],
		['2026-03-09T00:30:00', 'weeklyContribution', '2026-03-02..2026-03-09'],
		['2026-11-01T23:30:00', 'yesterdayContribution', '2026-10-31..2026-10-31'],
		['2026-11-01T23:30:00', 'weeklyContribution', '2026-10-25..2026-11-01'],
	])('uses local dates at %s for %s', async (now, selectedTimeframe, range) => {
		const requests = await generateReport(now, selectedTimeframe);
		const queries = requests.mock.calls.map(([url]) => new URL(url).searchParams.get('q')).filter(Boolean);
		expect(queries).toEqual([`author:octocat updated:${range}`, `reviewed-by:octocat updated:${range}`]);
	});

	it('includes only issues from the selected spring-forward day in the popup', async () => {
		const report = document.createElement('div');
		report.id = 'scrumReport';
		document.body.append(report);

		await generateReport('2026-03-09T00:30:00', 'yesterdayContribution', [
			issue(1, 'Before transition', '2026-03-07T12:00:00Z'),
			issue(2, 'Transition day', '2026-03-08T12:00:00Z'),
		]);

		expect(report.textContent).toContain('Transition day');
		expect(report.textContent).not.toContain('Before transition');
	});

	it('passes the selected fall-back week to the commit fetcher', async () => {
		const fetchCommits = vi.fn().mockResolvedValue({});
		vi.stubGlobal('githubFetchCommits', fetchCommits);
		const pr = {
			...issue(3, 'Weekly change', '2026-10-25T12:00:00Z'),
			pull_request: {},
			html_url: 'https://github.com/octocat/demo/pull/3',
		};

		await generateReport('2026-11-01T23:30:00', 'weeklyContribution', [pr]);

		expect(fetchCommits).toHaveBeenCalledWith([pr], undefined, '2026-10-25', '2026-11-01');
	});
});
