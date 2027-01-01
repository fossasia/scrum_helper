import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/scripts/scrumHelper.js';
import '../src/scripts/githubHelper.js';

describe('GitHub repository filter cache', () => {
	let storage;
	let repoStatus;

	beforeEach(() => {
		storage = { githubUsername: 'octocat', githubToken: 'test-token' };
		browser.storage.local.get.mockResolvedValue(storage);
		browser.storage.local.set.mockImplementation(async (values) => Object.assign(storage, values));
		repoStatus = document.createElement('span');
		let repos = [];
		vi.stubGlobal('githubRepoFilterContext', {
			repoStatus,
			useRepoFilter: { checked: true },
			hideDropdown: vi.fn(),
			filterAndDisplayRepos: vi.fn(),
			repoSearch: document.createElement('input'),
			setAvailableRepos: (items) => {
				repos = items;
			},
			getAvailableRepos: () => repos,
		});
		vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		browser.storage.local.get.mockReset().mockResolvedValue({});
		browser.storage.local.set.mockReset().mockResolvedValue({});
	});

	it.each(['performRepoFetch', 'triggerRepoFetchIfEnabled'])(
		'%s clears old options when a new organization fails to load',
		async (method) => {
			const picker = window.githubRepoFilterContext;
			const load = window.githubHelper[method];
			storage.orgName = 'alpha';
			const lookup = vi.spyOn(window, 'fetchUserRepositories')
				.mockResolvedValueOnce([{ fullName: 'alpha/example' }])
				.mockRejectedValueOnce(new Error('offline'))
				.mockResolvedValueOnce([{ fullName: 'beta/example' }]);

			await load();
			expect(picker.getAvailableRepos()).toEqual([{ fullName: 'alpha/example' }]);
			picker.hideDropdown.mockClear();
			storage.orgName = 'beta';
			await load();
			expect(picker.getAvailableRepos()).toEqual([]);
			expect(picker.hideDropdown).toHaveBeenCalled();

			await load();
			expect(picker.getAvailableRepos()).toEqual([{ fullName: 'beta/example' }]);
			expect(lookup).toHaveBeenCalledTimes(3);
		},
	);

	it.each(['performRepoFetch', 'triggerRepoFetchIfEnabled'])(
		'%s clears same-scope options before a failed refresh and retries',
		async (method) => {
			const picker = window.githubRepoFilterContext;
			const lookup = vi.spyOn(window, 'fetchUserRepositories').mockResolvedValue([{ fullName: 'octocat/demo' }]);
			await window.githubHelper.performRepoFetch();
			picker.hideDropdown.mockClear();

			await window.githubHelper.performRepoFetch();
			expect(lookup).toHaveBeenCalledTimes(1);
			expect(picker.hideDropdown).not.toHaveBeenCalled();
			expect(picker.getAvailableRepos()).toHaveLength(1);

			storage.repoCache.timestamp = 0;
			let optionsDuringFetch;
			lookup.mockImplementationOnce(async () => {
				optionsDuringFetch = picker.getAvailableRepos();
				throw new Error('offline');
			});
			await window.githubHelper[method]();
			expect(optionsDuringFetch).toEqual([]);
			expect(picker.hideDropdown).toHaveBeenCalled();
			expect(repoStatus.textContent).toContain('offline');
			expect(picker.getAvailableRepos()).toEqual([]);

			await window.githubHelper.performRepoFetch();
			expect(lookup).toHaveBeenCalledTimes(3);
			expect(picker.getAvailableRepos()).toHaveLength(1);
		},
	);

	it('does not restore the previous date range after a failed automatic refresh', async () => {
		storage.startingDate = '2026-12-01';
		storage.endingDate = '2026-12-02';
		const lookup = vi
			.spyOn(window, 'fetchUserRepositories')
			.mockResolvedValueOnce([{ fullName: 'octocat/old' }])
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValueOnce([{ fullName: 'octocat/new' }]);
		await window.githubHelper.performRepoFetch();
		storage.endingDate = '2026-12-03';
		await window.githubHelper.triggerRepoFetchIfEnabled();
		await window.githubHelper.performRepoFetch();
		expect(lookup).toHaveBeenCalledTimes(3);
		expect(window.githubRepoFilterContext.getAvailableRepos()).toEqual([{ fullName: 'octocat/new' }]);
	});

	function mockRepositoryQuery(data, errors) {
		const items = ['demo', 'missing'].map((name) => ({
			repository_url: `https://api.github.com/repos/octocat/${name}`,
		}));
		fetch
			.mockResolvedValueOnce(Response.json({ items }))
			.mockResolvedValueOnce(Response.json({ items: [] }))
			.mockResolvedValueOnce(Response.json({ data, errors }));
	}

	const readable = { name: 'demo', nameWithOwner: 'octocat/demo' };
	const missing = { type: 'NOT_FOUND', path: ['repo1'] };

	it('keeps a readable repository when another alias is missing', async () => {
		mockRepositoryQuery({ repo0: readable, repo1: null }, [missing]);
		await window.githubHelper.performRepoFetch();
		expect(window.githubRepoFilterContext.getAvailableRepos()).toMatchObject([{ fullName: 'octocat/demo' }]);
		expect(repoStatus.textContent).toBe('repoLoaded');
	});

	it.each([
		['no readable repositories', null, [missing, { type: 'NOT_FOUND', path: ['repo0'] }]],
		['an unexplained null repository', readable, []],
		['a request-wide error', readable, [{ type: 'NOT_FOUND' }]],
		['an unrelated error', readable, [missing, { type: 'RATE_LIMITED' }]],
		['a mismatched alias', readable, [{ type: 'NOT_FOUND', path: ['repo0'] }]],
	])('leaves the cache empty for %s', async (_reason, repo0, errors) => {
		mockRepositoryQuery({ repo0, repo1: null }, errors);
		await window.githubHelper.performRepoFetch();
		expect(repoStatus.textContent).toContain('repoLoadFailed');
		expect(storage.repoCache).toBeUndefined();
	});

	it('does not refresh or evict the picker again after organization validation', async () => {
		storage.orgName = 'octocat';
		const lookup = vi.spyOn(window, 'fetchUserRepositories').mockResolvedValue([{ fullName: 'octocat/demo' }]);
		await window.githubHelper.triggerRepoFetchIfEnabled();
		const cached = storage.repoCache;
		browser.storage.local.remove.mockImplementationOnce(async (keys) => {
			for (const key of [keys].flat()) delete storage[key];
		});

		await window.githubHelper.validateOrgOnBlur(storage.orgName);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(lookup).toHaveBeenCalledTimes(1);
		expect(storage.repoCache).toBe(cached);
	});

	it.each([false, true])(
		'reuses the filtered report cache in the picker (yesterday: %s)',
		async (yesterdayContribution) => {
			vi.useFakeTimers();
			Object.assign(storage, {
				platform: 'github',
				useRepoFilter: true,
				selectedRepos: ['octocat/demo'],
				startingDate: '2026-12-01',
				endingDate: '2026-12-02',
				yesterdayContribution,
			});
			browser.storage.local.get.mockImplementation(async (keys, callback) => {
				const values = Object.fromEntries([keys].flat().map((key) => [key, storage[key]]));
				callback?.(values);
				return values;
			});
			browser.storage.local.set.mockImplementation(async (values, callback) => {
				Object.assign(storage, values);
				callback?.();
			});
			const repos = [{ name: 'demo', fullName: 'octocat/demo' }];
			vi.spyOn(window.githubHelper, 'fetchUserRepositories').mockResolvedValue(repos);
			const pickerFetch = vi.spyOn(window, 'fetchUserRepositories').mockRejectedValue(new Error('offline'));

			window.generateScrumReport();
			await vi.advanceTimersByTimeAsync(500);
			await vi.waitFor(() => expect(storage.repoCache?.data).toEqual(repos));
			await window.githubHelper.performRepoFetch();
			expect(pickerFetch).not.toHaveBeenCalled();
			expect(window.githubRepoFilterContext.getAvailableRepos()).toEqual(repos);
		},
	);

	it('retries after a failed search but caches a successful empty result', async () => {
		fetch.mockResolvedValueOnce(Response.json({ items: [] }, { status: 503 }));
		await window.githubHelper.performRepoFetch();
		expect(storage.repoCache).toBeUndefined();
		expect(repoStatus.textContent).toContain('repoLoadFailed');

		await window.githubHelper.performRepoFetch();
		expect(fetch).toHaveBeenCalledTimes(4);
		expect(storage.repoCache.data).toEqual([]);

		await window.githubHelper.performRepoFetch();
		expect(fetch).toHaveBeenCalledTimes(4);
	});

	it('does not cache a network failure as an empty list', async () => {
		fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		await window.githubHelper.performRepoFetch();
		expect(storage.repoCache).toBeUndefined();
	});

	it('does not cache a search response missing its items', async () => {
		fetch.mockResolvedValueOnce(Response.json({}));
		await window.githubHelper.performRepoFetch();
		expect(storage.repoCache).toBeUndefined();
	});

	it.each(['author', 'commenter'])('does not cache an incomplete %s search', async (scope) => {
		fetch.mockImplementation(async (url) =>
			Response.json({ items: [], incomplete_results: url.includes(`q=${scope}:`) }),
		);
		await window.githubHelper.performRepoFetch();
		expect(repoStatus.textContent).toContain('repoLoadFailed');
		expect(storage.repoCache).toBeUndefined();
	});

	it('does not cache a failed GraphQL repository lookup', async () => {
		const item = { repository_url: 'https://api.github.com/repos/octocat/example' };
		fetch
			.mockResolvedValueOnce(Response.json({ items: [item] }))
			.mockResolvedValueOnce(Response.json({ items: [] }))
			.mockResolvedValueOnce(Response.json({ errors: [{ message: 'Query failed' }] }));
		await window.githubHelper.performRepoFetch();
		expect(fetch).toHaveBeenCalledTimes(3);
		expect(storage.repoCache).toBeUndefined();
	});

	it.each(['author', 'commenter'])('prioritizes HTTP 401 from the %s search when the other rejects', async (scope) => {
		fetch.mockImplementation(async (url) => {
			if (url.includes(`q=${scope}:`)) return new Response(null, { status: 401 });
			throw new TypeError('Failed to fetch');
		});
		await window.githubHelper.performRepoFetch();
		expect(repoStatus.textContent).toBe('invalidTokenError');
		expect(storage.repoCache).toBeUndefined();
	});

	it('keeps the invalid token warning for a 401', async () => {
		fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));
		await window.githubHelper.performRepoFetch();
		expect(repoStatus.textContent).toBe('invalidTokenError');
		expect(storage.repoCache).toBeUndefined();
	});
});
