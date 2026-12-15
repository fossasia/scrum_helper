import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('GitHub report date ranges', () => {
	beforeEach(async () => {
		vi.resetModules();
		vi.stubEnv('TZ', 'America/Los_Angeles');
		vi.useFakeTimers();
		vi.stubGlobal('githubFetchUser', vi.fn(async () => Response.json({ login: 'alice' })));
		const pr = { number: 1, state: 'open', pull_request: {}, html_url: 'https://github.com/team/repo/pull/1' };
		vi.stubGlobal('githubFetchIssues', vi.fn(async () => Response.json({ items: [pr] })));
		vi.stubGlobal('githubFetchCommits', vi.fn(async () => ({})));
		vi.stubGlobal('githubFetchReviews', vi.fn(async () => Response.json({ items: [] })));
		await import('../src/scripts/scrumHelper.js');
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it.each([
		['yesterdayContribution', '2026-03-09T00:30:00-07:00', '2026-03-08', '2026-03-08'],
		['weeklyContribution', '2026-03-09T00:30:00-07:00', '2026-03-02', '2026-03-09'],
		['yesterdayContribution', '2026-11-01T23:30:00-08:00', '2026-10-31', '2026-10-31'],
		['custom', '2026-03-09T00:30:00-07:00', '2026-02-27', '2026-03-04'],
	])('uses calendar dates for %s at %s', async (selectedTimeframe, now, start, end) => {
		vi.setSystemTime(new Date(now));
		const settings = {
			platform: 'github',
			githubUsername: 'alice',
			selectedTimeframe,
			startingDate: '2026-02-27',
			endingDate: '2026-03-04',
			showCommits: true,
			includeNextPlans: false,
		};
		const local = {
			...chrome.storage.local,
			get: vi.fn(async (_keys, callback) => {
				callback?.(settings);
				return settings;
			}),
			set: vi.fn(async (_items, callback) => callback?.()),
		};
		vi.stubGlobal('chrome', { ...chrome, storage: { ...chrome.storage, local } });

		window.generateScrumReport();
		await vi.advanceTimersByTimeAsync(600);

		for (const request of [githubFetchIssues, githubFetchReviews, githubFetchCommits]) {
			expect(request).toHaveBeenCalledOnce();
			expect(request.mock.calls[0].slice(2, 4)).toEqual([start, end]);
		}
		expect(local.set).toHaveBeenCalledWith(
			{ githubCache: expect.objectContaining({ cacheKey: expect.stringContaining(`alice-${start}-${end}-`) }) },
			expect.any(Function),
		);
	});
});
