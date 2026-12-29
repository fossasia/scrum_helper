import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import GitLabHelper from '../src/scripts/gitlabHelper.js';

function pageOf(count, startId) {
	return Array.from({ length: count }, (_, i) => ({ id: startId + i }));
}

function jsonResponse(items, { nextPage = null, ok = true, status = 200 } = {}) {
	return {
		ok,
		status,
		statusText: ok ? 'OK' : 'Server Error',
		json: () => Promise.resolve(items),
		headers: {
			get: (name) => (name.toLowerCase() === 'x-next-page' ? nextPage : null),
		},
	};
}

describe('GitLab report pagination', () => {
	let helper;
	let originalFetch;

	beforeEach(() => {
		helper = new GitLabHelper();
		originalFetch = global.fetch;
		browser.storage.local.get.mockResolvedValue({
			showCommits: false,
			useRepoFilter: false,
			useGitlabRepoFilter: false,
		});
	});

	afterEach(() => {
		global.fetch = originalFetch;
		vi.restoreAllMocks();
	});

	it('fetches every page of group projects, merge requests and issues', async () => {
		const requestedUrls = [];
		global.fetch = vi.fn().mockImplementation((url) => {
			requestedUrls.push(url);
			const page = new URL(url).searchParams.get('page');
			if (url.includes('/groups/mygroup/projects')) {
				return Promise.resolve(
					page === '2'
						? jsonResponse(pageOf(1, 1000), { nextPage: '' })
						: jsonResponse(pageOf(100, 1), { nextPage: '2' }),
				);
			}
			if (url.includes('/groups/mygroup/merge_requests')) {
				return Promise.resolve(
					page === '2'
						? jsonResponse(pageOf(2, 2000), { nextPage: '' })
						: jsonResponse(pageOf(100, 1), { nextPage: '2' }),
				);
			}
			if (url.includes('/groups/mygroup/issues')) {
				return Promise.resolve(
					page === '2'
						? jsonResponse(pageOf(3, 3000), { nextPage: '' })
						: jsonResponse(pageOf(100, 1), { nextPage: '2' }),
				);
			}
			if (url.endsWith('/groups/mygroup')) {
				return Promise.resolve(jsonResponse({ id: 7 }));
			}
			if (url.includes('/users?username=')) {
				return Promise.resolve(jsonResponse([{ id: 1, username: 'testuser' }]));
			}
			return Promise.resolve(jsonResponse([]));
		});

		const result = await helper.fetchGitLabData('testuser', '2026-10-01', '2026-10-05', null, 'mygroup');

		expect(result.projects).toHaveLength(101);
		expect(result.mergeRequests).toHaveLength(102);
		expect(result.issues).toHaveLength(103);
		expect(requestedUrls.some((url) => url.includes('/merge_requests') && url.includes('page=2'))).toBe(true);
		expect(requestedUrls.some((url) => url.includes('/issues') && url.includes('page=2'))).toBe(true);
	});

	it('fetches every page of per-project merge requests and issues', async () => {
		global.fetch = vi.fn().mockImplementation((url) => {
			const page = new URL(url).searchParams.get('page');
			if (url.includes('/users?username=')) {
				return Promise.resolve(jsonResponse([{ id: 1, username: 'testuser' }]));
			}
			if (url.includes('/projects?membership=true')) {
				return Promise.resolve(
					jsonResponse([{ id: 42, name: 'demo', path_with_namespace: 'demo/demo' }], { nextPage: '' }),
				);
			}
			if (url.includes('/contributed_projects')) {
				return Promise.resolve(jsonResponse([], { nextPage: '' }));
			}
			if (url.includes('/projects/42/merge_requests')) {
				return Promise.resolve(
					page === '2'
						? jsonResponse(pageOf(1, 2000), { nextPage: '' })
						: jsonResponse(pageOf(100, 1), { nextPage: '2' }),
				);
			}
			if (url.includes('/projects/42/issues')) {
				return Promise.resolve(
					page === '2'
						? jsonResponse(pageOf(2, 3000), { nextPage: '' })
						: jsonResponse(pageOf(100, 1), { nextPage: '2' }),
				);
			}
			return Promise.resolve(jsonResponse([], { nextPage: '' }));
		});

		const result = await helper.fetchGitLabData('testuser', '2026-10-01', '2026-10-05');

		expect(result.mergeRequests).toHaveLength(101);
		expect(result.issues).toHaveLength(102);
	});

	it('does not request a second page when GitLab reports no next page', async () => {
		const requestedUrls = [];
		global.fetch = vi.fn().mockImplementation((url) => {
			requestedUrls.push(url);
			if (url.includes('/groups/mygroup/projects')) {
				return Promise.resolve(jsonResponse(pageOf(100, 1), { nextPage: '' }));
			}
			if (url.endsWith('/groups/mygroup')) {
				return Promise.resolve(jsonResponse({ id: 7 }));
			}
			if (url.includes('/users?username=')) {
				return Promise.resolve(jsonResponse([{ id: 1, username: 'testuser' }]));
			}
			return Promise.resolve(jsonResponse([], { nextPage: '' }));
		});

		const result = await helper.fetchGitLabData('testuser', '2026-10-01', '2026-10-05', null, 'mygroup');

		expect(result.projects).toHaveLength(100);
		expect(requestedUrls.some((url) => url.includes('page=2'))).toBe(false);
	});

	it('skips a list whose later page fails instead of caching a partial list', async () => {
		global.fetch = vi.fn().mockImplementation((url) => {
			const page = new URL(url).searchParams.get('page');
			if (url.includes('/groups/mygroup/merge_requests')) {
				return Promise.resolve(
					page === '2'
						? jsonResponse([], { ok: false, status: 500 })
						: jsonResponse(pageOf(100, 1), { nextPage: '2' }),
				);
			}
			if (url.endsWith('/groups/mygroup')) {
				return Promise.resolve(jsonResponse({ id: 7 }));
			}
			if (url.includes('/users?username=')) {
				return Promise.resolve(jsonResponse([{ id: 1, username: 'testuser' }]));
			}
			return Promise.resolve(jsonResponse([], { nextPage: '' }));
		});

		const result = await helper.fetchGitLabData('testuser', '2026-10-01', '2026-10-05', null, 'mygroup');

		expect(result.mergeRequests).toEqual([]);
	});
});
