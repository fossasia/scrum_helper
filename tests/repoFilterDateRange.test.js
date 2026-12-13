import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/scripts/scrumHelper.js';
import '../src/scripts/githubHelper.js';
import '../src/scripts/gitlabHelper.js';

// 1:00 AM on 26 Nov in India is still 25 Nov in UTC, so UTC dates land a day early here
const EARLY_MORNING_IST = new Date('2026-11-26T01:00:00+05:30');

function mockStorage(data) {
	// GitHub awaits the promise, GitLab passes a callback
	browser.storage.local.get.mockImplementation((_keys, callback) => {
		if (callback) callback(data);
		return Promise.resolve(data);
	});
}

describe('repo filter date range', () => {
	const originalTz = process.env.TZ;
	let originalFetch;

	beforeAll(() => {
		process.env.TZ = 'Asia/Kolkata';
	});

	afterAll(() => {
		if (originalTz !== undefined) {
			process.env.TZ = originalTz;
		} else {
			delete process.env.TZ;
		}
	});

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(EARLY_MORNING_IST);
		originalFetch = global.fetch;
	});

	afterEach(() => {
		vi.useRealTimers();
		global.fetch = originalFetch;
		browser.storage.local.get.mockReset();
		browser.storage.local.get.mockResolvedValue({});
	});

	describe('GitHub', () => {
		function searchUrls() {
			return global.fetch.mock.calls.map(([url]) => decodeURIComponent(url));
		}

		beforeEach(() => {
			global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ items: [] }) });
		});

		it('searches yesterday and today in local dates', async () => {
			mockStorage({ yesterdayContribution: true });
			await window.fetchUserRepositories('octocat', '', '');

			const [issuesUrl, commentsUrl] = searchUrls();
			expect(issuesUrl).toContain('created:2026-11-25..2026-11-26');
			expect(commentsUrl).toContain('updated:2026-11-25..2026-11-26');
		});

		it('searches yesterday and today in local dates west of UTC too', async () => {
			// 5:00 PM on 25 Nov in California is already 26 Nov in UTC
			process.env.TZ = 'America/Los_Angeles';
			try {
				vi.setSystemTime(new Date('2026-11-25T17:00:00-08:00'));
				mockStorage({ yesterdayContribution: true });
				await window.fetchUserRepositories('octocat', '', '');

				expect(searchUrls()[0]).toContain('created:2026-11-24..2026-11-25');
			} finally {
				process.env.TZ = 'Asia/Kolkata';
			}
		});

		it('goes back one calendar day after a spring forward night', async () => {
			// 12:30 AM on 9 Mar in California, right after the 23 hour day on 8 Mar
			process.env.TZ = 'America/Los_Angeles';
			try {
				vi.setSystemTime(new Date('2026-03-09T00:30:00-07:00'));
				mockStorage({ yesterdayContribution: true });
				await window.fetchUserRepositories('octocat', '', '');

				expect(searchUrls()[0]).toContain('created:2026-03-08..2026-03-09');
			} finally {
				process.env.TZ = 'Asia/Kolkata';
			}
		});

		it('uses the local last 7 days when no range is saved', async () => {
			mockStorage({});
			await window.fetchUserRepositories('octocat', '', '');

			expect(searchUrls()[0]).toContain('created:2026-11-19..2026-11-26');
		});

		it('keeps a saved custom range as it is', async () => {
			mockStorage({ startingDate: '2026-11-01', endingDate: '2026-11-15' });
			await window.fetchUserRepositories('octocat', '', '');

			expect(searchUrls()[0]).toContain('created:2026-11-01..2026-11-15');
		});
	});

	describe('GitLab', () => {
		function eventsUrl() {
			return global.fetch.mock.calls.map(([url]) => url).find((url) => url.includes('/events?'));
		}

		beforeEach(() => {
			global.fetch = vi.fn().mockImplementation(async (url) => {
				if (url.includes('/users?username=')) {
					return { ok: true, status: 200, json: async () => [{ id: 42 }] };
				}
				return { ok: true, status: 200, json: async () => [] };
			});
		});

		it('asks for events from yesterday through today in local dates', async () => {
			mockStorage({ yesterdayContribution: true });
			await window.PlatformRegistry.get('gitlab').fetchUserRepositories('octocat', '', '');

			// after and before are exclusive, so they sit one day outside the range
			expect(eventsUrl()).toContain('after=2026-11-24&before=2026-11-27');
		});

		it('goes back one calendar day after a spring forward night', async () => {
			process.env.TZ = 'America/Los_Angeles';
			try {
				vi.setSystemTime(new Date('2026-03-09T00:30:00-07:00'));
				mockStorage({ yesterdayContribution: true });
				await window.PlatformRegistry.get('gitlab').fetchUserRepositories('octocat', '', '');

				expect(eventsUrl()).toContain('after=2026-03-07&before=2026-03-10');
			} finally {
				process.env.TZ = 'Asia/Kolkata';
			}
		});

		it('uses the local last 7 days when no range is saved', async () => {
			mockStorage({});
			await window.PlatformRegistry.get('gitlab').fetchUserRepositories('octocat', '', '');

			expect(eventsUrl()).toContain('after=2026-11-18&before=2026-11-27');
		});
	});
});
