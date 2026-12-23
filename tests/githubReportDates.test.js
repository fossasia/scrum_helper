import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/scripts/githubHelper.js';

describe('GitHub report calendar dates', () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		browser.storage.local.get.mockReset().mockResolvedValue({});
	});

	it.each([
		['2026-03-09T00:30:00', 'yesterdayContribution', '2026-03-08..2026-03-08'],
		['2026-03-09T00:30:00', 'weeklyContribution', '2026-03-02..2026-03-09'],
		['2026-11-01T23:30:00', 'yesterdayContribution', '2026-10-31..2026-10-31'],
	])('uses local dates at %s for %s', async (now, selectedTimeframe, range) => {
		vi.stubEnv('TZ', 'America/Los_Angeles');
		vi.resetModules();
		await import('../src/scripts/scrumHelper.js');
		vi.useFakeTimers();
		vi.setSystemTime(new Date(now));
		const settings = { platform: 'github', githubUsername: 'octocat', selectedTimeframe };
		browser.storage.local.get.mockImplementation(async (_keys, callback) => {
			callback?.(settings);
			return settings;
		});
		const requests = vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ items: [] }) }));
		vi.stubGlobal('fetch', requests);

		window.generateScrumReport();
		await vi.runOnlyPendingTimersAsync();
		const queries = requests.mock.calls.map(([url]) => new URL(url).searchParams.get('q')).filter(Boolean);
		expect(queries).toEqual([`author:octocat updated:${range}`, `reviewed-by:octocat updated:${range}`]);
	});
});
