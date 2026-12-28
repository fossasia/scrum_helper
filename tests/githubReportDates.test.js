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

	async function generateReport(now, selectedTimeframe, { items = [], commits = [], reviewed = [] } = {}) {
		vi.stubEnv('TZ', 'America/Los_Angeles');
		vi.resetModules();
		await import('../src/scripts/scrumHelper.js');
		vi.useFakeTimers();
		vi.setSystemTime(new Date(now));
		const settings = { platform: 'github', githubUsername: 'octocat', selectedTimeframe, showCommits: true };
		if (reviewed.length) settings.githubToken = 'test-token';
		if (!selectedTimeframe) {
			Object.assign(settings, { yesterdayContribution: false, startingDate: '2026-03-07', endingDate: '2026-03-08' });
		}
		browser.storage.local.get.mockImplementation(async (_keys, callback) => {
			callback?.(settings);
			return settings;
		});
		browser.storage.local.set.mockImplementation(async (_items, callback) => callback?.());
		const requests = vi.fn(async (url) => {
			if (url === 'https://api.github.com/graphql') {
				const nodes = commits.map((commit) => ({ commit }));
				return Response.json({ data: { pr0: { pullRequest: { commits: { nodes } } } } });
			}
			const query = new URL(url).searchParams.get('q');
			if (query?.startsWith('reviewed-by:')) return Response.json({ items: reviewed });
			return Response.json({ items: query?.startsWith('author:') ? items : [] });
		});
		vi.stubGlobal('fetch', requests);

		const report = document.createElement('div');
		report.id = 'scrumReport';
		document.body.append(report);
		window.generateScrumReport();
		await vi.advanceTimersByTimeAsync(500);
		await vi.waitFor(() => expect(report.textContent).not.toBe(''), { interval: 100, timeout: 3000 });
		return { requests, report };
	}

	it.each([
		['2026-03-09T00:30:00', 'yesterdayContribution', '2026-03-08T08:00:00Z..2026-03-09T06:59:59Z'],
		['2026-03-09T00:30:00', 'weeklyContribution', '2026-03-02T08:00:00Z..2026-03-10T06:59:59Z'],
		['2026-11-01T23:30:00', 'yesterdayContribution', '2026-10-31T07:00:00Z..2026-11-01T06:59:59Z'],
		['2026-11-01T23:30:00', 'weeklyContribution', '2026-10-25T07:00:00Z..2026-11-02T07:59:59Z'],
	])('uses local dates at %s for %s', async (now, selectedTimeframe, range) => {
		const { requests } = await generateReport(now, selectedTimeframe);
		const queries = requests.mock.calls.map(([url]) => new URL(url).searchParams.get('q')).filter(Boolean);
		expect(queries).toEqual([`author:octocat updated:${range}`, `reviewed-by:octocat updated:${range}`]);
	});

	it('keeps the date-only query for a custom range', async () => {
		const { requests } = await generateReport('2026-03-09T00:30:00', null);
		const queries = requests.mock.calls.map(([url]) => new URL(url).searchParams.get('q')).filter(Boolean);
		expect(queries).toEqual([
			'author:octocat updated:2026-03-07..2026-03-08',
			'reviewed-by:octocat updated:2026-03-07..2026-03-08',
		]);
	});

	it('includes only issues from the selected spring-forward day in the popup', async () => {
		const { report } = await generateReport('2026-03-09T00:30:00', 'yesterdayContribution', {
			items: [
				issue(1, 'Previous evening', '2026-03-08T03:00:00Z'),
				issue(2, 'Transition day', '2026-03-08T12:00:00Z'),
				issue(3, 'Late evening', '2026-03-09T06:30:00Z'),
				issue(4, 'Next midnight', '2026-03-09T07:00:00Z'),
			],
		});

		expect(report.textContent).toContain('Transition day');
		expect(report.textContent).toContain('Late evening');
		expect(report.textContent).not.toContain('Previous evening');
		expect(report.textContent).not.toContain('Next midnight');
	});

	it('filters submitted reviews at local midnight after the spring-forward day', async () => {
		const reviewed = ['Evening review', 'Midnight review'].map((title, index) => ({
			...issue(index + 1, title, '2026-03-08T18:00:00Z'),
			pull_request: {},
			user: { login: 'other' },
			html_url: `https://github.com/octocat/demo/pull/${index + 1}`,
		}));
		const reviews = vi.fn(async (_owner, _repo, number) => [
			{ user: { login: 'octocat' }, submitted_at: number === 1 ? '2026-03-09T06:30:00Z' : '2026-03-09T07:00:00Z' },
		]);
		vi.stubGlobal('githubFetchPrReviews', reviews);

		const { report } = await generateReport('2026-03-09T00:30:00', 'yesterdayContribution', { reviewed });
		expect(reviews).toHaveBeenCalledTimes(2);
		expect(report.textContent).toContain('Evening review');
		expect(report.textContent).not.toContain('Midnight review');
	});

	it('passes the selected fall-back week to the commit fetcher', async () => {
		const fetchCommits = vi.fn(window.githubFetchCommits);
		vi.stubGlobal('githubFetchCommits', fetchCommits);
		const pr = {
			...issue(3, 'Weekly change', '2026-10-25T12:00:00Z'),
			pull_request: {},
			html_url: 'https://github.com/octocat/demo/pull/3',
		};

		const { report } = await generateReport('2026-11-01T23:30:00', 'weeklyContribution', {
			items: [pr],
			commits: [
				{ messageHeadline: 'Late Sunday', committedDate: '2026-11-02T07:30:00Z' },
				{ messageHeadline: 'Monday morning', committedDate: '2026-11-02T08:00:00Z' },
			],
		});

		expect(report.textContent).toContain('Late Sunday');
		expect(report.textContent).not.toContain('Monday morning');

		expect(fetchCommits).toHaveBeenCalledWith(
			[expect.objectContaining(pr)],
			undefined,
			'2026-10-25T07:00:00Z',
			'2026-11-02T07:59:59Z',
		);
	});
});
