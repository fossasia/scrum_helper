import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import DOMPurify from '../src/libs/purify.min.js';
import '../src/scripts/main.js';

function createInMemoryStorage(initial = {}) {
	const store = { ...initial };
	const readKeys = (keys) => {
		if (!keys) return { ...store };
		if (typeof keys === 'string') {
			return keys in store ? { [keys]: store[keys] } : {};
		}
		if (Array.isArray(keys)) {
			const out = {};
			for (const k of keys) {
				if (k in store) out[k] = store[k];
			}
			return out;
		}
		const out = {};
		for (const k of Object.keys(keys)) {
			out[k] = k in store ? store[k] : keys[k];
		}
		return out;
	};

	return {
		store,
		get: vi.fn((keys, cb) => {
			const res = readKeys(keys);
			if (typeof cb === 'function') cb(res);
			return Promise.resolve(res);
		}),
		set: vi.fn((items, cb) => {
			Object.assign(store, items);
			if (typeof cb === 'function') cb();
			return Promise.resolve();
		}),
		remove: vi.fn((keys, cb) => {
			const list = Array.isArray(keys) ? keys : [keys];
			for (const k of list) {
				delete store[k];
			}
			if (typeof cb === 'function') cb();
			return Promise.resolve();
		}),
	};
}

describe('reportIdentityUtils persistence helpers', () => {
	it('persists popup report state when the report is complete', () => {
		const storage = createInMemoryStorage();
		const payload = {
			lastScrumReportHtml: '<div>Complete report</div>',
			githubLastScrumReportHtml: '<div>Complete report</div>',
			lastScrumReportIdentity: { platforms: ['github'] },
		};

		const saved = window.reportIdentityUtils.persistPopupReportState({
			isIncomplete: false,
			payload,
			storageArea: storage,
		});

		expect(saved).toBe(true);
		expect(storage.set).toHaveBeenCalledWith(payload);
		expect(storage.store.lastScrumReportHtml).toBe('<div>Complete report</div>');
	});

	it('skips saving and clears stale persisted keys when the report is incomplete', async () => {
		const storage = createInMemoryStorage({
			lastScrumReportHtml: '<div>Previous report</div>',
			lastScrumReportPlatform: 'github',
			lastScrumReportCacheKey: 'old-key',
			lastScrumReportUsername: 'alice',
			lastScrumReportIdentity: { platforms: ['github'] },
			githubLastScrumReportHtml: '<div>Previous report</div>',
			gitlabLastScrumReportHtml: '<div>Old gitlab report</div>',
			codebergLastScrumReportHtml: '<div>Old codeberg report</div>',
			githubToken: 'keep-me',
		});

		const saved = window.reportIdentityUtils.persistPopupReportState({
			isIncomplete: true,
			payload: { lastScrumReportHtml: '<div>Partial report</div>' },
			storageArea: storage,
		});

		expect(saved).toBe(false);
		expect(storage.set).not.toHaveBeenCalled();
		expect(storage.remove).toHaveBeenCalledWith(window.reportIdentityUtils.persistedReportStorageKeys);
		for (const key of window.reportIdentityUtils.persistedReportStorageKeys) {
			expect(key in storage.store).toBe(false);
		}
		expect(storage.store.githubToken).toBe('keep-me');
	});

	it('clearPersistedReportState tolerates missing storage cleanly', async () => {
		await expect(window.reportIdentityUtils.clearPersistedReportState({})).resolves.toBeUndefined();
	});
});

describe('scrumHelper report persistence on incomplete fetches', () => {
	let fetchImpl;
	let storage;

	beforeAll(async () => {
		document.body.innerHTML = `
			<div id="scrumReport"></div>
			<input id="platformUsername" />
			<span id="usernameError"></span>
			<button id="generateReport"><i class="fa fa-refresh"></i><span>Generate</span></button>
		`;
		globalThis.DOMPurify = DOMPurify;
		globalThis.fetch = vi.fn((...args) => fetchImpl(...args));
		window.fetch = globalThis.fetch;
		await import('../src/scripts/domSanitizer.js');
		await import('../src/scripts/rateLimitUtils.js');
		await import('../src/scripts/githubHelper.js');
		await import('../src/scripts/gitlabHelper.js');
		const { default: CodebergHelper } = await import('../src/scripts/codebergHelper.js');
		window.CodebergHelper = CodebergHelper;
		await import('../src/scripts/scrumHelper.js');
	});

	beforeEach(() => {
		storage = createInMemoryStorage({
			platform: 'github',
			selectedPlatforms: ['github'],
			githubUsername: 'alice',
			githubToken: 'ghp_test',
			onlyIssues: true,
			onlyPRs: true,
			onlyRevPRs: false,
			onlyMergedPRs: false,
			includeNextPlans: false,
			showCommits: false,
			yesterdayContribution: true,
		});
		browser.storage.local.get = storage.get;
		browser.storage.local.set = storage.set;
		browser.storage.local.remove = storage.remove;
		window.githubRateLimitExceeded = false;
		window.githubRateLimitFailed = false;
		window.rateLimitResetByPlatform = {};
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	async function waitForReportIdle() {
		const btn = document.getElementById('generateReport');
		for (let i = 0; i < 60; i++) {
			await new Promise((r) => setTimeout(r, 25));
			if (btn && !btn.disabled && i >= 22) {
				break;
			}
		}
	}

	it('persists report HTML and cache for a complete GitHub report', async () => {
		const yesterdayNoonIso = `${window.scrumDateRangeUtils.getLocalYesterdayString()}T12:00:00Z`;
		fetchImpl = async (url) => {
			if (url.includes('/users/alice')) {
				return new Response(JSON.stringify({ login: 'alice', name: 'Alice' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/search/issues')) {
				return new Response(
					JSON.stringify({
						items: [
							{
								number: 10,
								title: 'Fix login bug',
								html_url: 'https://github.com/org/repo/issues/10',
								repository_url: 'https://api.github.com/repos/org/repo',
								state: 'open',
								created_at: yesterdayNoonIso,
								updated_at: yesterdayNoonIso,
							},
						],
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } },
				);
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(storage.store.githubCache?.data).toBeTruthy();
		expect(storage.store.lastScrumReportHtml).toContain('#10');
		expect(storage.store.githubLastScrumReportHtml).toContain('#10');
	});

	it('does not persist report HTML or cache when GitHub search hits rate limit on partial data', async () => {
		const yesterdayNoonIso = `${window.scrumDateRangeUtils.getLocalYesterdayString()}T12:00:00Z`;
		storage.store.lastScrumReportHtml = '<div>Previous complete report</div>';
		storage.store.githubLastScrumReportHtml = '<div>Previous complete report</div>';
		storage.store.lastScrumReportIdentity = { platforms: ['github'], usernames: { github: 'alice' } };

		fetchImpl = async (url) => {
			if (url.includes('/users/alice')) {
				return new Response(JSON.stringify({ login: 'alice', name: 'Alice' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('author%3Aalice')) {
				return new Response(
					JSON.stringify({
						items: [
							{
								number: 11,
								title: 'Partial issue',
								html_url: 'https://github.com/org/repo/issues/11',
								repository_url: 'https://api.github.com/repos/org/repo',
								state: 'open',
								created_at: yesterdayNoonIso,
								updated_at: yesterdayNoonIso,
							},
						],
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } },
				);
			}
			if (url.includes('reviewed-by%3Aalice')) {
				return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), {
					status: 429,
					headers: {
						'Content-Type': 'application/json',
						'x-ratelimit-remaining': '0',
						'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600),
					},
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(document.getElementById('scrumReport').innerHTML).toContain('#11');
		expect(storage.store.githubCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
		expect(storage.store.githubLastScrumReportHtml).toBeUndefined();
		expect(storage.store.lastScrumReportIdentity).toBeUndefined();
	});

	it('does not persist report HTML or cache when commit enrichment fails', async () => {
		const yesterdayNoonIso = `${window.scrumDateRangeUtils.getLocalYesterdayString()}T12:00:00Z`;
		storage.store.showCommits = true;
		storage.store.lastScrumReportHtml = '<div>Previous report</div>';

		fetchImpl = async (url) => {
			if (url.includes('/users/alice')) {
				return new Response(JSON.stringify({ login: 'alice', name: 'Alice' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('author%3Aalice')) {
				return new Response(
					JSON.stringify({
						items: [
							{
								number: 12,
								title: 'Open PR missing commits',
								html_url: 'https://github.com/org/repo/pull/12',
								repository_url: 'https://api.github.com/repos/org/repo',
								state: 'open',
								pull_request: { url: 'https://api.github.com/repos/org/repo/pulls/12' },
								created_at: yesterdayNoonIso,
								updated_at: yesterdayNoonIso,
							},
						],
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } },
				);
			}
			if (url.includes('reviewed-by%3Aalice')) {
				return new Response(JSON.stringify({ items: [] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/graphql')) {
				return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), {
					status: 429,
					headers: {
						'Content-Type': 'application/json',
						'x-ratelimit-remaining': '0',
						'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600),
					},
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(storage.store.githubCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
		expect(storage.store.githubLastScrumReportHtml).toBeUndefined();
	});

	it('does not persist report HTML when a multi-platform fetch partially fails', async () => {
		storage.store.selectedPlatforms = ['github', 'gitlab'];
		storage.store.gitlabUsername = 'alice-gl';
		storage.store.lastScrumReportHtml = '<div>Previous multi-platform report</div>';

		fetchImpl = async (url) => {
			if (url.includes('api.github.com/users/alice')) {
				return new Response(JSON.stringify({ login: 'alice', name: 'Alice' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('api.github.com/search/issues')) {
				return new Response(JSON.stringify({ items: [] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('gitlab.com/api/v4/users')) {
				return new Response(JSON.stringify({ message: 'Too Many Requests' }), {
					status: 429,
					headers: { 'Content-Type': 'application/json', 'RateLimit-Reset': '1735689600' },
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(storage.store.lastScrumReportHtml).toBeUndefined();
		expect(storage.store.githubLastScrumReportHtml).toBeUndefined();
		expect(storage.store.lastScrumReportIdentity).toBeUndefined();
	});

	it('clears stale persisted report HTML when all platforms fail', async () => {
		storage.store.lastScrumReportHtml = '<div>Stale cached report</div>';
		storage.store.githubLastScrumReportHtml = '<div>Stale cached report</div>';

		fetchImpl = async (url) => {
			if (url.includes('/users/alice')) {
				return new Response(JSON.stringify({ message: 'Internal Server Error' }), {
					status: 500,
					statusText: 'Internal Server Error',
					headers: { 'Content-Type': 'application/json' },
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(storage.store.lastScrumReportHtml).toBeUndefined();
		expect(storage.store.githubLastScrumReportHtml).toBeUndefined();
	});

	it('does not persist report HTML or cache when GitHub GraphQL returns HTTP 200 with errors', async () => {
		const yesterdayNoonIso = `${window.scrumDateRangeUtils.getLocalYesterdayString()}T12:00:00Z`;
		storage.store.showCommits = true;
		storage.store.lastScrumReportHtml = '<div>Previous report</div>';

		fetchImpl = async (url) => {
			if (url.includes('/users/alice')) {
				return new Response(JSON.stringify({ login: 'alice', name: 'Alice' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('author%3Aalice')) {
				return new Response(
					JSON.stringify({
						items: [
							{
								number: 14,
								title: 'Open PR with GraphQL error',
								html_url: 'https://github.com/org/repo/pull/14',
								repository_url: 'https://api.github.com/repos/org/repo',
								state: 'open',
								pull_request: { url: 'https://api.github.com/repos/org/repo/pulls/14' },
								created_at: yesterdayNoonIso,
								updated_at: yesterdayNoonIso,
							},
						],
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } },
				);
			}
			if (url.includes('reviewed-by%3Aalice')) {
				return new Response(JSON.stringify({ items: [] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/graphql')) {
				return new Response(
					JSON.stringify({ errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }),
					{ status: 200, headers: { 'Content-Type': 'application/json' } },
				);
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(storage.store.githubCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
	});

	it('does not persist report HTML or cache when a 200 search response has malformed JSON', async () => {
		storage.store.lastScrumReportHtml = '<div>Previous report</div>';

		fetchImpl = async (url) => {
			if (url.includes('/users/alice')) {
				return new Response(JSON.stringify({ login: 'alice', name: 'Alice' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('author%3Aalice')) {
				return new Response('not valid json', {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('reviewed-by%3Aalice')) {
				return new Response(JSON.stringify({ items: [] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(storage.store.githubCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
	});

	it('does not persist report HTML or cache when GitHub search returns incomplete_results: true', async () => {
		const yesterdayNoonIso = `${window.scrumDateRangeUtils.getLocalYesterdayString()}T12:00:00Z`;
		storage.store.lastScrumReportHtml = '<div>Previous report</div>';

		fetchImpl = async (url) => {
			if (url.includes('/users/alice')) {
				return new Response(JSON.stringify({ login: 'alice', name: 'Alice' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('author%3Aalice')) {
				return new Response(
					JSON.stringify({
						incomplete_results: true,
						items: [
							{
								number: 16,
								title: 'Timed out partial issue',
								html_url: 'https://github.com/org/repo/issues/16',
								repository_url: 'https://api.github.com/repos/org/repo',
								state: 'open',
								created_at: yesterdayNoonIso,
								updated_at: yesterdayNoonIso,
							},
						],
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } },
				);
			}
			if (url.includes('reviewed-by%3Aalice')) {
				return new Response(JSON.stringify({ incomplete_results: false, items: [] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		const toastSpy = vi.spyOn(window, 'scrumHelperToast');

		window.generateScrumReport();
		await waitForReportIdle();

		expect(toastSpy).toHaveBeenCalledWith(expect.stringContaining('GitHub search results are incomplete'), expect.any(Object));
		expect(storage.store.githubCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
	});

	it('marks GitLab partial project failure incomplete and skips cache and HTML persistence', async () => {
		storage.store.platform = 'gitlab';
		storage.store.selectedPlatforms = ['gitlab'];
		storage.store.gitlabUsername = 'alice';
		storage.store.lastScrumReportHtml = '<div>Old GitLab report</div>';

		fetchImpl = async (url) => {
			if (url.includes('/api/v4/users?username=alice')) {
				return new Response(JSON.stringify([{ id: 1, username: 'alice', name: 'Alice' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/users/1/projects')) {
				return new Response(JSON.stringify([{ id: 101, name: 'repo-a', path_with_namespace: 'org/repo-a' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/users/1/contributed_projects')) {
				return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
			}
			if (url.includes('/projects/101/merge_requests')) {
				return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
			}
			if (url.includes('/projects/101/issues')) {
				return new Response('Server Error', { status: 500 });
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(window.gitlabHelper.lastFetchIncomplete).toBe(true);
		expect(storage.store.gitlabCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
		expect(storage.store.gitlabLastScrumReportHtml).toBeUndefined();
	});

	it('allows GitLab project mode to cache and persist when disabled endpoints return 403 or 404', async () => {
		const yesterdayNoonIso = `${window.scrumDateRangeUtils.getLocalYesterdayString()}T12:00:00Z`;
		storage.store.platform = 'gitlab';
		storage.store.selectedPlatforms = ['gitlab'];
		storage.store.gitlabUsername = 'alice';

		fetchImpl = async (url) => {
			if (url.includes('/api/v4/users?username=alice')) {
				return new Response(JSON.stringify([{ id: 1, username: 'alice', name: 'Alice' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/users/1/projects')) {
				return new Response(JSON.stringify([{ id: 101, name: 'repo-a', path_with_namespace: 'org/repo-a' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/users/1/contributed_projects')) {
				return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
			}
			if (url.includes('/projects/101/merge_requests')) {
				return new Response(
					JSON.stringify([
						{
							iid: 4,
							title: 'Add report guard',
							web_url: 'https://gitlab.com/org/repo-a/-/merge_requests/4',
							state: 'opened',
							created_at: yesterdayNoonIso,
							updated_at: yesterdayNoonIso,
						},
					]),
					{ status: 200, headers: { 'Content-Type': 'application/json' } },
				);
			}
			if (url.includes('/projects/101/issues')) {
				return new Response(JSON.stringify({ message: '403 Forbidden' }), { status: 403 });
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(window.gitlabHelper.lastFetchIncomplete).toBe(false);
		expect(storage.store.gitlabCache?.data).toBeTruthy();
		expect(storage.store.lastScrumReportHtml).toContain('#4');
		expect(storage.store.gitlabLastScrumReportHtml).toContain('#4');
	});

	it('marks GitLab non-403/404 client errors incomplete and skips cache and HTML persistence', async () => {
		storage.store.platform = 'gitlab';
		storage.store.selectedPlatforms = ['gitlab'];
		storage.store.gitlabUsername = 'alice';
		storage.store.lastScrumReportHtml = '<div>Old GitLab report</div>';
		storage.store.gitlabLastScrumReportHtml = '<div>Old GitLab report</div>';

		fetchImpl = async (url) => {
			if (url.includes('/api/v4/users?username=alice')) {
				return new Response(JSON.stringify([{ id: 1, username: 'alice', name: 'Alice' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/users/1/projects')) {
				return new Response(JSON.stringify([{ id: 101, name: 'repo-a', path_with_namespace: 'org/repo-a' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/users/1/contributed_projects')) {
				return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
			}
			if (url.includes('/projects/101/merge_requests')) {
				return new Response(JSON.stringify({ message: 'Bad Request' }), { status: 400 });
			}
			if (url.includes('/projects/101/issues')) {
				return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(window.gitlabHelper.lastFetchIncomplete).toBe(true);
		expect(storage.store.gitlabCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
		expect(storage.store.gitlabLastScrumReportHtml).toBeUndefined();
	});

	it('follows X-Next-Page in GitLab group mode and persists complete paginated reports', async () => {
		const yesterdayNoonIso = `${window.scrumDateRangeUtils.getLocalYesterdayString()}T12:00:00Z`;
		storage.store.platform = 'gitlab';
		storage.store.selectedPlatforms = ['gitlab'];
		storage.store.gitlabUsername = 'alice';
		storage.store.gitlabGroupName = 'my-group';

		fetchImpl = async (url) => {
			const parsed = new URL(url);
			const page = parsed.searchParams.get('page') || '1';
			if (parsed.pathname === '/api/v4/groups/my-group') {
				return new Response(JSON.stringify({ id: 10, full_path: 'my-group' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (parsed.pathname === '/api/v4/groups/my-group/projects') {
				if (page === '1') {
					return new Response(JSON.stringify([{ id: 101, name: 'repo-a', path_with_namespace: 'my-group/repo-a' }]), {
						status: 200,
						headers: { 'Content-Type': 'application/json', 'X-Next-Page': '2' },
					});
				}
				return new Response(JSON.stringify([{ id: 102, name: 'repo-b', path_with_namespace: 'my-group/repo-b' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json', 'X-Next-Page': '' },
				});
			}
			if (parsed.pathname === '/api/v4/groups/my-group/merge_requests') {
				if (page === '1') {
					return new Response(
						JSON.stringify([
							{
								id: 201,
								iid: 11,
								title: 'Page 1 MR',
								web_url: 'https://gitlab.com/my-group/repo-a/-/merge_requests/11',
								state: 'opened',
								created_at: yesterdayNoonIso,
								updated_at: yesterdayNoonIso,
							},
						]),
						{ status: 200, headers: { 'Content-Type': 'application/json', 'X-Next-Page': '2' } },
					);
				}
				return new Response(
					JSON.stringify([
						{
							id: 202,
							iid: 12,
							title: 'Page 2 MR',
							web_url: 'https://gitlab.com/my-group/repo-b/-/merge_requests/12',
							state: 'opened',
							created_at: yesterdayNoonIso,
							updated_at: yesterdayNoonIso,
						},
					]),
					{ status: 200, headers: { 'Content-Type': 'application/json', 'X-Next-Page': '' } },
				);
			}
			if (parsed.pathname === '/api/v4/groups/my-group/issues') {
				if (page === '1') {
					return new Response(
						JSON.stringify([
							{
								id: 301,
								iid: 21,
								title: 'Page 1 Issue',
								web_url: 'https://gitlab.com/my-group/repo-a/-/issues/21',
								state: 'opened',
								created_at: yesterdayNoonIso,
								updated_at: yesterdayNoonIso,
							},
						]),
						{ status: 200, headers: { 'Content-Type': 'application/json', 'X-Next-Page': '2' } },
					);
				}
				return new Response(
					JSON.stringify([
						{
							id: 302,
							iid: 22,
							title: 'Page 2 Issue',
							web_url: 'https://gitlab.com/my-group/repo-b/-/issues/22',
							state: 'opened',
							created_at: yesterdayNoonIso,
							updated_at: yesterdayNoonIso,
						},
					]),
					{ status: 200, headers: { 'Content-Type': 'application/json', 'X-Next-Page': '' } },
				);
			}
			if (parsed.pathname === '/api/v4/users') {
				return new Response(JSON.stringify([{ id: 1, username: 'alice', name: 'Alice' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(window.gitlabHelper.lastFetchIncomplete).toBe(false);
		expect(storage.store.gitlabCache?.data?.projects).toHaveLength(2);
		expect(storage.store.gitlabCache?.data?.mergeRequests).toHaveLength(2);
		expect(storage.store.gitlabCache?.data?.issues).toHaveLength(2);
		expect(storage.store.lastScrumReportHtml).toContain('#11');
		expect(storage.store.lastScrumReportHtml).toContain('#12');
		expect(storage.store.lastScrumReportHtml).toContain('#22');
	});

	it('marks GitLab group fetch incomplete when paginated follow-up page fails', async () => {
		const yesterdayNoonIso = `${window.scrumDateRangeUtils.getLocalYesterdayString()}T12:00:00Z`;
		storage.store.platform = 'gitlab';
		storage.store.selectedPlatforms = ['gitlab'];
		storage.store.gitlabUsername = 'alice';
		storage.store.gitlabGroupName = 'my-group';
		storage.store.lastScrumReportHtml = '<div>Previous GitLab report</div>';
		storage.store.gitlabLastScrumReportHtml = '<div>Previous GitLab report</div>';

		fetchImpl = async (url) => {
			const parsed = new URL(url);
			const page = parsed.searchParams.get('page') || '1';
			if (parsed.pathname === '/api/v4/groups/my-group') {
				return new Response(JSON.stringify({ id: 10, full_path: 'my-group' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (parsed.pathname === '/api/v4/groups/my-group/projects') {
				return new Response(JSON.stringify([{ id: 101, name: 'repo-a', path_with_namespace: 'my-group/repo-a' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (parsed.pathname === '/api/v4/groups/my-group/merge_requests') {
				if (page === '1') {
					return new Response(
						JSON.stringify([
							{
								id: 201,
								iid: 11,
								title: 'Page 1 MR',
								web_url: 'https://gitlab.com/my-group/repo-a/-/merge_requests/11',
								state: 'opened',
								created_at: yesterdayNoonIso,
								updated_at: yesterdayNoonIso,
							},
						]),
						{ status: 200, headers: { 'Content-Type': 'application/json', 'X-Next-Page': '2' } },
					);
				}
				return new Response('Server Error', { status: 500 });
			}
			if (parsed.pathname === '/api/v4/groups/my-group/issues') {
				return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
			}
			if (parsed.pathname === '/api/v4/users') {
				return new Response(JSON.stringify([{ id: 1, username: 'alice', name: 'Alice' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(window.gitlabHelper.lastFetchIncomplete).toBe(true);
		expect(document.getElementById('scrumReport').innerHTML).toContain('#11');
		expect(storage.store.gitlabCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
		expect(storage.store.gitlabLastScrumReportHtml).toBeUndefined();
	});

	it('marks GitLab project mode incomplete when a paginated follow-up page fails', async () => {
		const yesterdayNoonIso = `${window.scrumDateRangeUtils.getLocalYesterdayString()}T12:00:00Z`;
		storage.store.platform = 'gitlab';
		storage.store.selectedPlatforms = ['gitlab'];
		storage.store.gitlabUsername = 'alice';
		storage.store.lastScrumReportHtml = '<div>Previous GitLab report</div>';
		storage.store.gitlabLastScrumReportHtml = '<div>Previous GitLab report</div>';

		fetchImpl = async (url) => {
			const parsed = new URL(url);
			const page = parsed.searchParams.get('page') || '1';
			if (parsed.pathname === '/api/v4/users') {
				return new Response(JSON.stringify([{ id: 1, username: 'alice', name: 'Alice' }]), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (parsed.pathname === '/api/v4/users/1/projects') {
				if (page === '1') {
					return new Response(JSON.stringify([{ id: 101, name: 'repo-a', path_with_namespace: 'org/repo-a' }]), {
						status: 200,
						headers: { 'Content-Type': 'application/json', 'X-Next-Page': '2' },
					});
				}
				return new Response('Server Error', { status: 500 });
			}
			if (parsed.pathname === '/api/v4/users/1/contributed_projects') {
				return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
			}
			if (parsed.pathname === '/api/v4/projects/101/merge_requests') {
				return new Response(
					JSON.stringify([
						{
							iid: 4,
							title: 'Visible MR',
							web_url: 'https://gitlab.com/org/repo-a/-/merge_requests/4',
							state: 'opened',
							created_at: yesterdayNoonIso,
							updated_at: yesterdayNoonIso,
						},
					]),
					{ status: 200, headers: { 'Content-Type': 'application/json' } },
				);
			}
			if (parsed.pathname === '/api/v4/projects/101/issues') {
				return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(window.gitlabHelper.lastFetchIncomplete).toBe(true);
		expect(document.getElementById('scrumReport').innerHTML).toContain('#4');
		expect(storage.store.gitlabCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
		expect(storage.store.gitlabLastScrumReportHtml).toBeUndefined();
	});

	it('marks Codeberg partial search failure incomplete and skips cache and HTML persistence', async () => {
		storage.store.platform = 'codeberg';
		storage.store.selectedPlatforms = ['codeberg'];
		storage.store.codebergUsername = 'bob';
		storage.store.codebergToken = 'cb_token';
		storage.store.lastScrumReportHtml = '<div>Old Codeberg report</div>';

		fetchImpl = async (url) => {
			if (url.includes('/api/v1/users/bob')) {
				return new Response(JSON.stringify({ login: 'bob', username: 'bob' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('created=true')) {
				return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
			}
			if (url.includes('assigned=true') || url.includes('mentioned=true')) {
				return new Response('Server Error', { status: 500 });
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(window.codebergHelper.lastFetchIncomplete).toBe(true);
		expect(storage.store.codebergCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
		expect(storage.store.codebergLastScrumReportHtml).toBeUndefined();
	});

	it('skips persisting report HTML when cache refresh invalidates an in-flight generation', async () => {
		const yesterdayNoonIso = `${window.scrumDateRangeUtils.getLocalYesterdayString()}T12:00:00Z`;
		fetchImpl = async (url) => {
			if (url.includes('/users/alice')) {
				return new Response(JSON.stringify({ login: 'alice', name: 'Alice' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/search/issues')) {
				// Simulate #refreshCache bumping the generation epoch while requests are in flight
				window.scrumReportGenerationEpoch += 1;
				return new Response(
					JSON.stringify({
						items: [
							{
								number: 15,
								title: 'Stale in-flight issue',
								html_url: 'https://github.com/org/repo/issues/15',
								repository_url: 'https://api.github.com/repos/org/repo',
								state: 'open',
								created_at: yesterdayNoonIso,
								updated_at: yesterdayNoonIso,
							},
						],
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } },
				);
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(storage.store.lastScrumReportHtml).toBeUndefined();
		expect(storage.store.githubLastScrumReportHtml).toBeUndefined();
	});

	it('does not persist report HTML or cache when a 200 user response has malformed JSON', async () => {
		storage.store.lastScrumReportHtml = '<div>Previous report</div>';

		fetchImpl = async (url) => {
			if (url.includes('/users/alice')) {
				return new Response('not valid user json', {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			if (url.includes('/search/issues')) {
				return new Response(JSON.stringify({ items: [] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await waitForReportIdle();

		expect(storage.store.githubCache).toBeUndefined();
		expect(storage.store.lastScrumReportHtml).toBeUndefined();
	});

	it('does not clear newer persisted report state when a stale generation fails', async () => {
		storage.store.lastScrumReportHtml = '<div>Newer complete report</div>';
		storage.store.githubLastScrumReportHtml = '<div>Newer complete report</div>';

		fetchImpl = async (url) => {
			if (url.includes('/users/alice')) {
				window.scrumReportGenerationEpoch += 1;
				return new Response(JSON.stringify({ message: 'Internal Server Error' }), {
					status: 500,
					statusText: 'Internal Server Error',
					headers: { 'Content-Type': 'application/json' },
				});
			}
			throw new Error(`Unexpected fetch: ${url}`);
		};

		window.generateScrumReport();
		await new Promise((r) => setTimeout(r, 650));

		expect(storage.store.lastScrumReportHtml).toBe('<div>Newer complete report</div>');
		expect(storage.store.githubLastScrumReportHtml).toBe('<div>Newer complete report</div>');
	});
});
