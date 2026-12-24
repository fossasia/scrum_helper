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
			repoSearch: document.createElement('input'),
			setAvailableRepos: (items) => {
				repos = items;
			},
			getAvailableRepos: () => repos,
		});
		vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })));
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		browser.storage.local.get.mockReset().mockResolvedValue({});
		browser.storage.local.set.mockReset().mockResolvedValue({});
	});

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
