import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import GitLabHelper from '../src/scripts/gitlabHelper.js';

describe('GitLabHelper', () => {
	let helper;

	beforeEach(() => {
		helper = new GitLabHelper();
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe('parseGitlabGroups', () => {
		it('should return an empty array when input is falsy or empty', () => {
			expect(window.parseGitlabGroups('')).toEqual([]);
			expect(window.parseGitlabGroups(null)).toEqual([]);
			expect(window.parseGitlabGroups(undefined)).toEqual([]);
		});

		it('should parse single group and convert to lowercase', () => {
			expect(window.parseGitlabGroups('FOSSASIA')).toEqual(['fossasia']);
		});

		it('should trim whitespace around groups', () => {
			expect(window.parseGitlabGroups('  fossasia  ,   gitlab-org  ')).toEqual(['fossasia', 'gitlab-org']);
		});

		it('should filter out "all" case-insensitively and empty items', () => {
			expect(window.parseGitlabGroups('all, FOSSASIA, , All, ALL, scrum-helper, ')).toEqual([
				'fossasia',
				'scrum-helper',
			]);
		});

		it('should return empty array if only "all" or spaces are provided', () => {
			expect(window.parseGitlabGroups('all, ALL,  ')).toEqual([]);
		});
	});

	describe('constructor and base URL normalization', () => {
		it('should initialize with default base URL when omitted', () => {
			const defaultHelper = new GitLabHelper();
			expect(defaultHelper.baseUrl).toBe('https://gitlab.com/api/v4');
		});

		it('should fall back to default base URL when empty or null is passed', () => {
			expect(new GitLabHelper('').baseUrl).toBe('https://gitlab.com/api/v4');
			expect(new GitLabHelper(null).baseUrl).toBe('https://gitlab.com/api/v4');
			expect(new GitLabHelper('   ').baseUrl).toBe('https://gitlab.com/api/v4');
		});

		it('should strip single trailing slash from custom base URL', () => {
			const custom = new GitLabHelper('https://gitlab.mycompany.com/api/v4/');
			expect(custom.baseUrl).toBe('https://gitlab.mycompany.com/api/v4');
		});

		it('should strip multiple trailing slashes from custom base URL', () => {
			const custom = new GitLabHelper('https://gitlab.mycompany.com/api/v4///');
			expect(custom.baseUrl).toBe('https://gitlab.mycompany.com/api/v4');
		});

		it('should trim surrounding whitespace from custom base URL', () => {
			const custom = new GitLabHelper('   https://gitlab.mycompany.com/api/v4   ');
			expect(custom.baseUrl).toBe('https://gitlab.mycompany.com/api/v4');
		});

		it('should initialize cache state correctly', () => {
			expect(helper.cache).toEqual({
				data: null,
				cacheKey: null,
				timestamp: 0,
				ttl: 10 * 60 * 1000,
				fetching: false,
				queue: [],
			});
		});
	});

	describe('getCacheTTL', () => {
		it('should return configured minutes in milliseconds when valid', async () => {
			browser.storage.local.get.mockResolvedValueOnce({ cacheInput: '15' });
			const ttl = await helper.getCacheTTL();
			expect(ttl).toBe(15 * 60 * 1000);
			expect(browser.storage.local.get).toHaveBeenCalledWith(['cacheInput']);
		});

		it('should fall back to default 10 minutes when cacheInput is missing or non-positive', async () => {
			browser.storage.local.get.mockResolvedValueOnce({});
			expect(await helper.getCacheTTL()).toBe(10 * 60 * 1000);

			browser.storage.local.get.mockResolvedValueOnce({ cacheInput: '0' });
			expect(await helper.getCacheTTL()).toBe(10 * 60 * 1000);

			browser.storage.local.get.mockResolvedValueOnce({ cacheInput: '-5' });
			expect(await helper.getCacheTTL()).toBe(10 * 60 * 1000);

			browser.storage.local.get.mockResolvedValueOnce({ cacheInput: 'invalid' });
			expect(await helper.getCacheTTL()).toBe(10 * 60 * 1000);
		});

		it('should fall back to default 10 minutes when storage rejects', async () => {
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			browser.storage.local.get.mockRejectedValueOnce(new Error('Storage failure'));
			const ttl = await helper.getCacheTTL();
			expect(ttl).toBe(10 * 60 * 1000);
			expect(consoleSpy).toHaveBeenCalled();
			consoleSpy.mockRestore();
		});
	});

	describe('mapGitLabReportItem', () => {
		const mockProject = {
			id: 101,
			name: 'scrum_helper',
			path_with_namespace: 'fossasia/scrum_helper',
			web_url: 'https://gitlab.com/fossasia/scrum_helper',
		};
		const projectById = new Map([[101, mockProject]]);

		it('should map GitLab issue with project lookup', () => {
			const item = {
				iid: 25,
				project_id: 101,
				title: 'Fix issue title',
				state: 'opened',
				web_url: 'https://gitlab.com/fossasia/scrum_helper/-/issues/25',
				created_at: '2026-10-01T10:00:00Z',
				updated_at: '2026-10-02T12:00:00Z',
			};

			const mapped = helper.mapGitLabReportItem(item, projectById, 'issue');

			expect(mapped.number).toBe(25);
			expect(mapped.title).toBe('Fix issue title');
			expect(mapped.state).toBe('open');
			expect(mapped.created_at).toBe('2026-10-01T10:00:00Z');
			expect(mapped.updated_at).toBe('2026-10-02T12:00:00Z');
			expect(mapped.project).toBe('fossasia/scrum_helper');
			expect(mapped.pull_request).toBe(false);
			expect(mapped.repository_url).toBe('https://gitlab.com/api/v4/projects/101');
			expect(mapped.html_url).toBe('https://gitlab.com/fossasia/scrum_helper/-/issues/25');
			expect(mapped._allCommits).toEqual([]);
		});

		it('should map closed issue state to closed and preserve dates', () => {
			const item = {
				iid: 26,
				project_id: 101,
				title: 'Closed issue',
				state: 'closed',
				web_url: 'https://gitlab.com/fossasia/scrum_helper/-/issues/26',
				created_at: '2026-10-01T10:00:00Z',
				updated_at: '2026-10-02T12:00:00Z',
			};

			const mapped = helper.mapGitLabReportItem(item, projectById, 'issue');
			expect(mapped.state).toBe('closed');
			expect(mapped.created_at).toBe('2026-10-01T10:00:00Z');
			expect(mapped.updated_at).toBe('2026-10-02T12:00:00Z');
		});

		it('should map GitLab merge request with pull_request flag and state', () => {
			const item = {
				iid: 77,
				project_id: 101,
				title: 'Feat: Add GitLab MR support',
				state: 'merged',
				web_url: 'https://gitlab.com/fossasia/scrum_helper/-/merge_requests/77',
				created_at: '2026-10-01T10:00:00Z',
				updated_at: '2026-10-02T12:00:00Z',
				_allCommits: [{ id: 'abc123' }],
			};

			const mapped = helper.mapGitLabReportItem(item, projectById, 'mr');

			expect(mapped.number).toBe(77);
			expect(mapped.pull_request).toBe(true);
			expect(mapped.state).toBe('merged');
			expect(mapped.created_at).toBe('2026-10-01T10:00:00Z');
			expect(mapped.updated_at).toBe('2026-10-02T12:00:00Z');
			expect(mapped.project).toBe('fossasia/scrum_helper');
			expect(mapped._allCommits).toEqual([{ id: 'abc123' }]);
		});

		it('should map closed merge request state to closed and preserve dates', () => {
			const item = {
				iid: 78,
				project_id: 101,
				title: 'Closed MR',
				state: 'closed',
				web_url: 'https://gitlab.com/fossasia/scrum_helper/-/merge_requests/78',
				created_at: '2026-10-01T10:00:00Z',
				updated_at: '2026-10-02T12:00:00Z',
			};

			const mapped = helper.mapGitLabReportItem(item, projectById, 'mr');

			expect(mapped.number).toBe(78);
			expect(mapped.pull_request).toBe(true);
			expect(mapped.state).toBe('closed');
			expect(mapped.created_at).toBe('2026-10-01T10:00:00Z');
			expect(mapped.updated_at).toBe('2026-10-02T12:00:00Z');
		});

		it('should parse project path from web_url when project is not in projectById', () => {
			const emptyProjectMap = new Map();
			const item = {
				iid: 12,
				project_id: 999,
				title: 'Subgroup issue',
				state: 'opened',
				web_url: 'https://gitlab.com/group/subgroup/project/-/issues/12',
			};

			const mapped = helper.mapGitLabReportItem(item, emptyProjectMap, 'issue');
			expect(mapped.project).toBe('group/subgroup/project');
		});

		it('should parse project path from merge request web_url when project is not in projectById', () => {
			const emptyProjectMap = new Map();
			const item = {
				iid: 8,
				project_id: 999,
				title: 'Subgroup MR',
				state: 'opened',
				web_url: 'https://gitlab.com/my-org/my-repo/-/merge_requests/8',
			};

			const mapped = helper.mapGitLabReportItem(item, emptyProjectMap, 'mr');
			expect(mapped.project).toBe('my-org/my-repo');
		});

		it('should fall back to "unknown" project when web_url is invalid or missing', () => {
			const emptyProjectMap = new Map();
			const item = {
				iid: 1,
				project_id: 888,
				title: 'No URL item',
				state: 'opened',
				web_url: null,
			};

			const mapped = helper.mapGitLabReportItem(item, emptyProjectMap, 'issue');
			expect(mapped.project).toBe('unknown');
		});

		it('should fall back to constructing html_url from project when item.web_url is missing', () => {
			const itemIssue = {
				iid: 5,
				project_id: 101,
				title: 'Issue without web_url',
				state: 'opened',
			};
			const mappedIssue = helper.mapGitLabReportItem(itemIssue, projectById, 'issue');
			expect(mappedIssue.html_url).toBe('https://gitlab.com/fossasia/scrum_helper/-/issues/5');

			const itemMR = {
				iid: 6,
				project_id: 101,
				title: 'MR without web_url',
				state: 'opened',
			};
			const mappedMR = helper.mapGitLabReportItem(itemMR, projectById, 'mr');
			expect(mappedMR.html_url).toBe('https://gitlab.com/fossasia/scrum_helper/-/merge_requests/6');
		});
	});

	describe('mapGitLabReportData', () => {
		it('should map complete GitLab response payload into unified format', () => {
			const rawData = {
				projects: [
					{
						id: 1,
						name: 'repo-one',
						path_with_namespace: 'fossasia/repo-one',
						web_url: 'https://gitlab.com/fossasia/repo-one',
					},
				],
				issues: [
					{
						iid: 10,
						project_id: 1,
						title: 'Issue 10',
						state: 'opened',
						web_url: 'https://gitlab.com/fossasia/repo-one/-/issues/10',
					},
				],
				mergeRequests: [
					{
						iid: 20,
						project_id: 1,
						title: 'MR 20',
						state: 'opened',
						web_url: 'https://gitlab.com/fossasia/repo-one/-/merge_requests/20',
					},
				],
				user: {
					id: 55,
					username: 'rishi919',
					name: 'Rishikesh Singh',
				},
			};

			const mapped = helper.mapGitLabReportData(rawData);

			expect(mapped.githubIssuesData.items).toHaveLength(1);
			expect(mapped.githubIssuesData.items[0].number).toBe(10);
			expect(mapped.githubIssuesData.items[0].state).toBe('open');

			expect(mapped.githubPrsReviewData.items).toHaveLength(1);
			expect(mapped.githubPrsReviewData.items[0].number).toBe(20);
			expect(mapped.githubPrsReviewData.items[0].pull_request).toBe(true);
			expect(mapped.githubPrsReviewData.items[0].state).toBe('opened');

			expect(mapped.githubUserData).toEqual(rawData.user);
		});

		it('should handle "mrs" alias and empty collections', () => {
			const rawData = {
				projects: [],
				issues: [],
				mrs: [
					{
						iid: 30,
						project_id: 99,
						title: 'MR 30',
						state: 'merged',
						web_url: 'https://gitlab.com/fossasia/repo-two/-/merge_requests/30',
					},
				],
			};

			const mapped = helper.mapGitLabReportData(rawData);

			expect(mapped.githubIssuesData.items).toEqual([]);
			expect(mapped.githubPrsReviewData.items).toHaveLength(1);
			expect(mapped.githubPrsReviewData.items[0].number).toBe(30);
			expect(mapped.githubUserData).toEqual({});
		});

		it('should handle missing or undefined fields in payload gracefully', () => {
			const mapped = helper.mapGitLabReportData({});
			expect(mapped.githubIssuesData.items).toEqual([]);
			expect(mapped.githubPrsReviewData.items).toEqual([]);
			expect(mapped.githubUserData).toEqual({});
		});
	});

	describe('storage persistence', () => {
		it('should save cache data and metadata to browser.storage.local', async () => {
			const fixedTimestamp = Date.UTC(2024, 9, 9, 10, 33, 20);
			helper.cache.cacheKey = 'user:rishi:2026-10-01';
			helper.cache.timestamp = fixedTimestamp;
			const sampleData = { test: 'payload' };

			await helper.saveToStorage(sampleData);

			expect(browser.storage.local.set).toHaveBeenCalledWith({
				gitlabCache: {
					data: sampleData,
					cacheKey: 'user:rishi:2026-10-01',
					timestamp: fixedTimestamp,
				},
			});
		});

		it('should handle saveToStorage error gracefully without throwing', async () => {
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			browser.storage.local.set.mockRejectedValueOnce(new Error('Write error'));
			await expect(helper.saveToStorage({ test: 123 })).resolves.toBeUndefined();
			expect(consoleSpy).toHaveBeenCalled();
			consoleSpy.mockRestore();
		});

		it('should load cache data and metadata from browser.storage.local', async () => {
			browser.storage.local.get.mockResolvedValueOnce({
				gitlabCache: {
					data: { loaded: true },
					cacheKey: 'cached-key-1',
					timestamp: 123456,
				},
			});

			await helper.loadFromStorage();

			expect(helper.cache.data).toEqual({ loaded: true });
			expect(helper.cache.cacheKey).toBe('cached-key-1');
			expect(helper.cache.timestamp).toBe(123456);
		});

		it('should not alter cache state when gitlabCache is not present in storage', async () => {
			browser.storage.local.get.mockResolvedValueOnce({});
			await helper.loadFromStorage();

			expect(helper.cache.data).toBeNull();
			expect(helper.cache.cacheKey).toBeNull();
			expect(helper.cache.timestamp).toBe(0);
		});

		it('should handle malformed or partial gitlabCache in storage without throwing', async () => {
			browser.storage.local.get.mockResolvedValueOnce({
				gitlabCache: {
					corruptedPayload: true,
				},
			});

			await expect(helper.loadFromStorage()).resolves.toBeUndefined();
			expect(helper.cache.data).toBeUndefined();
			expect(helper.cache.cacheKey).toBeUndefined();
			expect(helper.cache.timestamp).toBeUndefined();
		});

		it('should handle loadFromStorage error gracefully without throwing', async () => {
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			browser.storage.local.get.mockRejectedValueOnce(new Error('Read error'));
			await expect(helper.loadFromStorage()).resolves.toBeUndefined();
			expect(consoleSpy).toHaveBeenCalled();
			consoleSpy.mockRestore();
		});
	});

	describe('fetchGitLabData caching behavior', () => {
		it('should return in-memory cached data immediately when cacheKey and TTL match', async () => {
			const cachedResult = { githubIssuesData: { items: [] }, githubPrsReviewData: { items: [] } };
			const expectedKey = 'q3-https://gitlab.com/api/v4-testuser-2026-10-11-2026-10-15-noauth-noorg-nocommits-norepos';

			helper.cache.data = cachedResult;
			helper.cache.cacheKey = expectedKey;
			helper.cache.timestamp = Date.now();
			helper.cache.ttl = 10 * 60 * 1000;

			browser.storage.local.get.mockResolvedValue({
				showCommits: false,
				useRepoFilter: false,
			});

			const data = await helper.fetchGitLabData('testuser', '2026-10-11', '2026-10-15');
			expect(data).toBe(cachedResult);
		});

		it('should not reuse a fresh cache stored under a key from before the query version marker', async () => {
			const legacyKey = 'https://gitlab.com/api/v4-testuser-2026-10-11-2026-10-15-noauth-noorg-nocommits-norepos';
			const staleResult = { stale: 'old-query-result' };

			browser.storage.local.get.mockImplementation(async (keys) => {
				if (keys.includes('gitlabCache')) {
					return { gitlabCache: { data: staleResult, cacheKey: legacyKey, timestamp: Date.now() } };
				}
				return { showCommits: false, useRepoFilter: false };
			});

			const originalFetch = global.fetch;
			global.fetch = vi.fn().mockImplementation((url) =>
				Promise.resolve({
					ok: true,
					json: () => Promise.resolve(url.includes('/users?username=') ? [{ id: 1, username: 'testuser' }] : []),
					headers: { get: () => null },
				}),
			);

			try {
				const result = await helper.fetchGitLabData('testuser', '2026-10-11', '2026-10-15');
				expect(result).not.toBe(staleResult);
				expect(global.fetch).toHaveBeenCalled();
			} finally {
				global.fetch = originalFetch;
			}
		});

		it('should fetch fresh data when a matching cache entry has expired', async () => {
			const cachedResult = { githubIssuesData: { items: [] }, githubPrsReviewData: { items: [] } };
			const expectedKey = 'q3-https://gitlab.com/api/v4-testuser-2026-10-11-2026-10-15-noauth-noorg-nocommits-norepos';

			helper.cache.data = cachedResult;
			helper.cache.cacheKey = expectedKey;
			helper.cache.ttl = 10 * 60 * 1000;
			helper.cache.timestamp = Date.now() - helper.cache.ttl - 1;

			browser.storage.local.get.mockResolvedValue({
				showCommits: false,
				useRepoFilter: false,
			});

			const originalFetch = global.fetch;
			global.fetch = vi.fn().mockImplementation((url) => {
				if (url.includes('/users?username=')) {
					return Promise.resolve({
						ok: true,
						json: () => Promise.resolve([{ id: 1, username: 'testuser' }]),
						headers: { get: () => null },
					});
				}
				return Promise.resolve({
					ok: true,
					json: () => Promise.resolve([]),
					headers: { get: () => null },
				});
			});

			try {
				const result = await helper.fetchGitLabData('testuser', '2026-10-11', '2026-10-15');
				expect(global.fetch).toHaveBeenCalled();
				expect(result).not.toBe(cachedResult);
				expect(result.user.username).toBe('testuser');
			} finally {
				global.fetch = originalFetch;
			}
		});

		it('should clear in-memory cache data during invalidation and return fresh data when parameters change', async () => {
			helper.cache.data = { old: 'data' };
			helper.cache.cacheKey = 'old-key';
			helper.cache.timestamp = Date.now();
			helper.cache.ttl = 10 * 60 * 1000;

			browser.storage.local.get.mockResolvedValue({
				showCommits: false,
				useRepoFilter: false,
			});

			let observedCacheDataDuringFetch;
			const originalFetch = global.fetch;
			global.fetch = vi.fn().mockImplementation((url) => {
				if (observedCacheDataDuringFetch === undefined) {
					observedCacheDataDuringFetch = helper.cache.data;
				}

				if (url.includes('/users?username=')) {
					return Promise.resolve({
						ok: true,
						json: () => Promise.resolve([{ id: 1, username: 'differentuser' }]),
						headers: { get: () => null },
					});
				}
				return Promise.resolve({
					ok: true,
					json: () => Promise.resolve([]),
					headers: { get: () => null },
				});
			});

			try {
				const result = await helper.fetchGitLabData('differentuser', '2026-10-01', '2026-10-05');
				// Assert old cached data was cleared as part of invalidation before fetch completed
				expect(observedCacheDataDuringFetch).toBeNull();
				// Assert that request returns fresh data and updates cache state
				expect(result.user.username).toBe('differentuser');
				expect(result).not.toEqual({ old: 'data' });
				expect(helper.cache.data).toBe(result);
				expect(helper.cache.cacheKey).not.toBe('old-key');
			} finally {
				global.fetch = originalFetch;
			}
		});

		describe('requests in flight', () => {
			const ok = (body) => Promise.resolve({ ok: true, json: () => Promise.resolve(body), headers: { get: () => null } });
			let originalFetch;
			let releaseAlice;
			let aliceStarted;

			beforeEach(() => {
				browser.storage.local.get.mockResolvedValue({ showCommits: false, useRepoFilter: false });
				const aliceGate = new Promise((resolve) => {
					releaseAlice = resolve;
				});
				let markStarted;
				aliceStarted = new Promise((resolve) => {
					markStarted = resolve;
				});
				originalFetch = global.fetch;
				// alice's user lookup waits until the test releases it, so her request stays in flight
				global.fetch = vi.fn(async (url) => {
					if (url.includes('/users?username=alice')) {
						markStarted();
						await aliceGate;
						return ok([{ id: 1, username: 'alice' }]);
					}
					if (url.includes('/users?username=bob')) return ok([{ id: 2, username: 'bob' }]);
					return ok([]);
				});
			});

			afterEach(() => {
				global.fetch = originalFetch;
				browser.storage.local.get.mockResolvedValue({});
			});

			it('gives a different query its own data while another query is still loading', async () => {
				const aliceRequest = helper.fetchGitLabData('alice', '2026-10-01', '2026-10-05');
				await aliceStarted;

				const bob = await helper.fetchGitLabData('bob', '2026-10-01', '2026-10-05');
				releaseAlice();
				const alice = await aliceRequest;

				expect(bob.user.username).toBe('bob');
				expect(alice.user.username).toBe('alice');
				// alice's request finished last, but the cache still belongs to the newer query
				expect(helper.cache.cacheKey).toContain('-bob-');
				expect(helper.cache.data).toBe(bob);
				expect(helper.cache.fetching).toBe(false);
			});

			it('still shares one request when the same query is asked for twice', async () => {
				const first = helper.fetchGitLabData('alice', '2026-10-01', '2026-10-05');
				await aliceStarted;
				const second = helper.fetchGitLabData('alice', '2026-10-01', '2026-10-05');
				releaseAlice();

				expect(await second).toBe(await first);
				const userLookups = global.fetch.mock.calls.filter(([url]) => url.includes('/users?username=alice'));
				expect(userLookups).toHaveLength(1);
			});

			it('shares one request when the same query is asked twice at once', async () => {
				const first = helper.fetchGitLabData('alice', '2026-10-01', '2026-10-05');
				const second = helper.fetchGitLabData('alice', '2026-10-01', '2026-10-05');
				await aliceStarted;
				releaseAlice();

				expect(await second).toBe(await first);
				const userLookups = global.fetch.mock.calls.filter(([url]) => url.includes('/users?username=alice'));
				expect(userLookups).toHaveLength(1);
			});

			it('lets the newer query keep the cache when an older one finishes first', async () => {
				let releaseBob;
				let bobStarted;
				const bobGate = new Promise((resolve) => {
					releaseBob = resolve;
				});
				const bobWaiting = new Promise((resolve) => {
					bobStarted = resolve;
				});
				const fetchAliceOrBob = global.fetch;
				global.fetch = vi.fn(async (url) => {
					if (url.includes('/users?username=bob')) {
						bobStarted();
						await bobGate;
					}
					return fetchAliceOrBob(url);
				});

				const aliceRequest = helper.fetchGitLabData('alice', '2026-10-01', '2026-10-05');
				await aliceStarted;
				const bobRequest = helper.fetchGitLabData('bob', '2026-10-01', '2026-10-05');
				await bobWaiting;
				releaseAlice();
				await aliceRequest;
				releaseBob();
				const bob = await bobRequest;

				expect(helper.cache.data).toBe(bob);
				expect(helper.cache.fetching).toBe(false);
			});

			it('leaves the cache to the newest call when an older one is slow to get ready', async () => {
				let releaseSettings;
				const settingsGate = new Promise((resolve) => {
					releaseSettings = resolve;
				});
				let gated = false;
				// alice's first read of the settings is held back until bob's report is done
				browser.storage.local.get.mockImplementation(async () => {
					if (!gated) {
						gated = true;
						await settingsGate;
					}
					return { showCommits: false, useRepoFilter: false };
				});

				const aliceRequest = helper.fetchGitLabData('alice', '2026-10-01', '2026-10-05');
				const bob = await helper.fetchGitLabData('bob', '2026-10-01', '2026-10-05');
				releaseSettings();
				releaseAlice();
				const alice = await aliceRequest;

				expect(alice.user.username).toBe('alice');
				expect(helper.cache.cacheKey).toContain('-bob-');
				expect(helper.cache.data).toBe(bob);
			});

			it('does not take over the cache when storage is read while another query starts', async () => {
				const bobKey = 'https://gitlab.com/api/v4-bob-2026-10-01-2026-10-05-noauth-noorg-nocommits-norepos';
				const stale = { data: { user: { username: 'old bob' } }, cacheKey: bobKey, timestamp: 1 };
				let releaseStorage;
				const storageGate = new Promise((resolve) => {
					releaseStorage = resolve;
				});
				let gated = false;
				let released = false;
				let markBobRead;
				const bobReadDone = new Promise((resolve) => {
					markBobRead = resolve;
				});
				// bob's read of the saved cache is held back until alice's request has started
				browser.storage.local.get.mockImplementation(async (keys) => {
					// the next read after the held one is bob's TTL read, so his storage load is done by then
					if (released) markBobRead();
					if (!keys.includes('gitlabCache')) return { showCommits: false, useRepoFilter: false };
					if (!gated) {
						gated = true;
						await storageGate;
					}
					return { gitlabCache: stale };
				});

				const bobRequest = helper.fetchGitLabData('bob', '2026-10-01', '2026-10-05');
				const aliceRequest = helper.fetchGitLabData('alice', '2026-10-01', '2026-10-05');
				await aliceStarted;
				released = true;
				releaseStorage();
				await bobReadDone;

				// alice's request is still running, and the late read must not have replaced its key or data
				expect(helper.cache.cacheKey).toContain('-alice-');
				expect(helper.cache.data).toBeNull();
				releaseAlice();
				const [bob, alice] = await Promise.all([bobRequest, aliceRequest]);

				expect(bob.user.username).toBe('bob');
				expect(helper.cache.data).toBe(alice);
			});
		});
	});

	const ok = (body) => Promise.resolve({ ok: true, json: () => Promise.resolve(body), headers: { get: () => null } });
	const defaultProjects = [{ id: 7, path_with_namespace: 'g/p', web_url: 'https://gitlab.com/g/p' }];

	// Mocks fetch for users and projects; `route(url)` may return a response for the MR/issue (or any other) URLs, else they get [].
	function mockGitlab(requested = [], { projects = defaultProjects, route = () => undefined } = {}) {
		browser.storage.local.get.mockResolvedValue({ showCommits: false, useRepoFilter: false });
		global.fetch = vi.fn().mockImplementation((url) => {
			requested.push(url);
			if (url.includes('/users?username=')) return ok([{ id: 1, username: 'testuser' }]);
			if (url.includes('/projects?')) return ok(projects);
			return route(url) ?? ok([]);
		});
	}

	describe('fetchGitLabData date range', () => {
		const range = ['2026-10-11', '2026-10-15'];
		for (const [mode, org] of [
			['group', 'g'],
			['project', ''],
		]) {
			it(`should request items updated in the range, not only created in it (${mode} mode)`, async () => {
				const originalFetch = global.fetch;
				const requested = [];
				mockGitlab(requested);
				try {
					await helper.fetchGitLabData('testuser', ...range, null, org);
					const calls = requested.filter((u) => /\/(merge_requests|issues)\?/.test(u));
					expect(calls.some((u) => u.includes('/merge_requests'))).toBe(true);
					expect(calls.some((u) => u.includes('/issues'))).toBe(true);
					for (const url of calls) {
						expect(url).toContain('updated_after=2026-10-11T00:00:00Z');
						expect(url).toContain('created_before=2026-10-16T00:00:00Z');
						expect(url).not.toContain('created_after=');
					}
				} finally {
					global.fetch = originalFetch;
				}
			});
		}
	});

	describe('fetchGitLabData last second of the range', () => {
		for (const [mode, org] of [
			['group', 'g'],
			['project', ''],
		]) {
			it(`should keep an item created at 23:59:59.500Z on the last day (${mode} mode)`, async () => {
				const originalFetch = global.fetch;
				const requested = [];
				const lastSecond = { id: 9, iid: 90, created_at: '2026-10-15T23:59:59.500Z', updated_at: '2026-10-15T23:59:59.500Z' };
				// Mimics the API bound: an item is returned only when created_at <= created_before
				mockGitlab(requested, {
					route: (url) => {
						const before = new Date(/created_before=([^&]+)/.exec(url)?.[1] ?? '');
						if (/\/(merge_requests|issues)\?/.test(url)) return ok(new Date(lastSecond.created_at) <= before ? [lastSecond] : []);
					},
				});
				try {
					const data = await helper.fetchGitLabData('testuser', '2026-10-11', '2026-10-15', null, org);
					expect(requested.some((u) => u.includes('created_before=2026-10-16T00:00:00Z'))).toBe(true);
					expect(data.issues.length + data.mergeRequests.length).toBeGreaterThan(0);
				} finally {
					global.fetch = originalFetch;
				}
			});
		}
	});

	describe('fetchGitLabData pagination', () => {
		const range = ['2026-10-11', '2026-10-15'];
		const oldItems = Array.from({ length: 100 }, (_, i) => ({ id: 1000 + i, iid: i + 1, created_at: '2026-09-01T00:00:00Z' }));
		const newItem = { id: 5, iid: 500, created_at: '2026-10-12T00:00:00Z' };

		for (const [mode, org] of [
			['group', 'g'],
			['project', ''],
		]) {
			it(`should follow pages so an item beyond the first 100 is kept (${mode} mode)`, async () => {
				const originalFetch = global.fetch;
				mockGitlab([], {
					route: (url) => {
						if (/\/(merge_requests|issues)\?/.test(url)) return ok(url.includes('page=2') ? [newItem] : oldItems);
					},
				});
				try {
					const data = await helper.fetchGitLabData('testuser', ...range, null, org);
					expect(data.issues.map((i) => i.id)).toContain(5);
					expect(data.mergeRequests.map((i) => i.id)).toContain(5);
				} finally {
					global.fetch = originalFetch;
				}
			});
		}

		for (const [mode, org] of [
			['group', 'g'],
			['project', ''],
		]) {
			for (const [failure, page2] of [
				['HTTP 500', () => Promise.resolve({ ok: false, status: 500, statusText: 'Server Error', headers: { get: () => null } })],
				['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
				['a non-array body', () => Promise.resolve({ ok: true, json: () => Promise.resolve({ message: 'oops' }), headers: { get: () => null } })],
				['invalid JSON', () => Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('Unexpected token')), headers: { get: () => null } })],
			]) {
				it(`should reject and not cache when page 2 fails with ${failure} (${mode} mode)`, async () => {
					const originalFetch = global.fetch;
					mockGitlab([], {
						route: (url) => {
							if (/\/(merge_requests|issues)\?/.test(url)) return url.includes('page=2') ? page2() : ok(oldItems);
						},
					});
					const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
					const saveSpy = vi.spyOn(helper, 'saveToStorage');
					try {
						await expect(helper.fetchGitLabData('testuser', ...range, null, org)).rejects.toThrow();
						expect(helper.cache.data).toBeNull();
						expect(saveSpy).not.toHaveBeenCalled();
					} finally {
						global.fetch = originalFetch;
						errSpy.mockRestore();
						saveSpy.mockRestore();
					}
				});
			}
		}

		for (const [mode, org] of [
			['group', 'g'],
			['project', ''],
		]) {
			for (const [failure, page1] of [
				['HTTP 500', () => Promise.resolve({ ok: false, status: 500, statusText: 'Server Error', headers: { get: () => null } })],
				['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
				['a non-array body', () => Promise.resolve({ ok: true, json: () => Promise.resolve({ message: 'oops' }), headers: { get: () => null } })],
				['invalid JSON', () => Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('Unexpected token')), headers: { get: () => null } })],
			]) {
				it(`should reject as incomplete and not cache when page 1 fails with ${failure} (${mode} mode)`, async () => {
					const originalFetch = global.fetch;
					mockGitlab([], {
						route: (url) => {
							if (/\/(merge_requests|issues)\?/.test(url)) return page1();
						},
					});
					const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
					const saveSpy = vi.spyOn(helper, 'saveToStorage');
					try {
						await expect(helper.fetchGitLabData('testuser', ...range, null, org)).rejects.toMatchObject({ incomplete: true });
						expect(helper.cache.data).toBeNull();
						expect(saveSpy).not.toHaveBeenCalled();
					} finally {
						global.fetch = originalFetch;
						errSpy.mockRestore();
						saveSpy.mockRestore();
					}
				});
			}
		}

		for (const [mode, org] of [
			['group', 'g'],
			['project', ''],
		]) {
			it(`should reject and not cache when only the issues page 2 fails (${mode} mode)`, async () => {
				const originalFetch = global.fetch;
				mockGitlab([], {
					route: (url) => {
						if (/\/merge_requests\?/.test(url)) return ok([]);
						if (/\/issues\?/.test(url)) {
							return url.includes('page=2')
								? Promise.resolve({ ok: false, status: 502, statusText: 'Bad Gateway', headers: { get: () => null } })
								: ok(oldItems);
						}
					},
				});
				const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
				const saveSpy = vi.spyOn(helper, 'saveToStorage');
				try {
					await expect(helper.fetchGitLabData('testuser', ...range, null, org)).rejects.toThrow();
					expect(helper.cache.data).toBeNull();
					expect(saveSpy).not.toHaveBeenCalled();
				} finally {
					global.fetch = originalFetch;
					errSpy.mockRestore();
					saveSpy.mockRestore();
				}
			});
		}

		it('should skip a project whose page 1 returns 403 and still cache the report (project mode)', async () => {
			const originalFetch = global.fetch;
			mockGitlab([], {
				projects: [
					{ id: 7, path_with_namespace: 'g/p', web_url: 'https://gitlab.com/g/p' },
					{ id: 8, path_with_namespace: 'g/q', web_url: 'https://gitlab.com/g/q' },
				],
				route: (url) => {
					if (url.includes('/projects/7/')) return Promise.resolve({ ok: false, status: 403, statusText: 'Forbidden', headers: { get: () => null } });
					if (/\/(merge_requests|issues)\?/.test(url)) return ok([newItem]);
				},
			});
			const saveSpy = vi.spyOn(helper, 'saveToStorage');
			try {
				const data = await helper.fetchGitLabData('testuser', ...range, null, '');
				expect(data.issues.map((i) => i.id)).toContain(5);
				expect(data.mergeRequests.map((i) => i.id)).toContain(5);
				expect(helper.cache.data).not.toBeNull();
				expect(saveSpy).toHaveBeenCalled();
			} finally {
				global.fetch = originalFetch;
				saveSpy.mockRestore();
			}
		});

		it('should skip a project whose page 1 returns 404 and still cache the report (project mode)', async () => {
			const originalFetch = global.fetch;
			mockGitlab([], {
				projects: [
					{ id: 7, path_with_namespace: 'g/p', web_url: 'https://gitlab.com/g/p' },
					{ id: 8, path_with_namespace: 'g/q', web_url: 'https://gitlab.com/g/q' },
				],
				route: (url) => {
					if (url.includes('/projects/7/')) return Promise.resolve({ ok: false, status: 404, statusText: 'Not Found', headers: { get: () => null } });
					if (/\/(merge_requests|issues)\?/.test(url)) return ok([newItem]);
				},
			});
			const saveSpy = vi.spyOn(helper, 'saveToStorage');
			try {
				const data = await helper.fetchGitLabData('testuser', ...range, null, '');
				expect(data.issues.map((i) => i.id)).toContain(5);
				expect(data.mergeRequests.map((i) => i.id)).toContain(5);
				expect(helper.cache.data).not.toBeNull();
				expect(saveSpy).toHaveBeenCalled();
			} finally {
				global.fetch = originalFetch;
				saveSpy.mockRestore();
			}
		});

		it('should stop after a bounded number of pages and not cache a truncated list', async () => {
			const originalFetch = global.fetch;
			const requested = [];
			const fullPage = (url) => Promise.resolve({ ok: true, json: () => Promise.resolve(oldItems), headers: { get: (name) => (name.toLowerCase() === 'x-next-page' && url.includes('page=5') ? '6' : null) } });
			mockGitlab(requested, {
				route: (url) => {
					if (/\/(merge_requests|issues)\?/.test(url)) return fullPage(url);
				},
			});
			const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
			const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			const saveSpy = vi.spyOn(helper, 'saveToStorage');
			try {
				await expect(helper.fetchGitLabData('testuser', ...range, null, '')).rejects.toMatchObject({ incomplete: true });
				const mrCalls = requested.filter((u) => /\/projects\/7\/merge_requests\?/.test(u));
				expect(mrCalls.length).toBe(5);
				expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('truncated to 500 items'));
				expect(helper.cache.data).toBeNull();
				expect(saveSpy).not.toHaveBeenCalled();
			} finally {
				global.fetch = originalFetch;
				warnSpy.mockRestore();
				errSpy.mockRestore();
				saveSpy.mockRestore();
			}
		});

		it('should reject as incomplete and not cache when the fifth page is full and x-next-page is absent', async () => {
			const originalFetch = global.fetch;
			mockGitlab([], {
				route: (url) => {
					if (/\/(merge_requests|issues)\?/.test(url)) return ok(oldItems);
				},
			});
			const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
			const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			const saveSpy = vi.spyOn(helper, 'saveToStorage');
			try {
				await expect(helper.fetchGitLabData('testuser', ...range, null, '')).rejects.toMatchObject({ incomplete: true });
				expect(helper.cache.data).toBeNull();
				expect(saveSpy).not.toHaveBeenCalled();
			} finally {
				global.fetch = originalFetch;
				warnSpy.mockRestore();
				errSpy.mockRestore();
				saveSpy.mockRestore();
			}
		});

		it('should cache normally when the fifth page is full but x-next-page is empty', async () => {
			const originalFetch = global.fetch;
			const lastPage = () => Promise.resolve({ ok: true, json: () => Promise.resolve(oldItems), headers: { get: (name) => (name.toLowerCase() === 'x-next-page' ? '' : null) } });
			mockGitlab([], {
				route: (url) => {
					if (/\/(merge_requests|issues)\?/.test(url)) return lastPage();
				},
			});
			const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
			try {
				await helper.fetchGitLabData('testuser', ...range, null, '');
				expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('truncated'));
				expect(helper.cache.data).not.toBeNull();
			} finally {
				global.fetch = originalFetch;
				warnSpy.mockRestore();
			}
		});

		it('should not warn about truncation when the last page is not full', async () => {
			const originalFetch = global.fetch;
			const shortPage = [{ id: 2000, iid: 1, created_at: '2026-09-01T00:00:00Z' }];
			mockGitlab([], {
				route: (url) => {
					if (/\/(merge_requests|issues)\?/.test(url)) return ok(url.includes('page=2') ? shortPage : oldItems);
				},
			});
			const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
			try {
				await helper.fetchGitLabData('testuser', ...range, null, '');
				expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('truncated'));
			} finally {
				global.fetch = originalFetch;
				warnSpy.mockRestore();
			}
		});
	});

	describe('forceGitlabDataRefresh', () => {
		it('should reset in-memory cache and remove storage cache', async () => {
			window.gitlabHelper = helper;
			helper.cache.data = { some: 'data' };
			helper.cache.cacheKey = 'some-key';
			helper.cache.timestamp = 999;
			helper.cache.fetching = true;
			helper.cache.queue = [{ resolve: () => {} }];

			browser.storage.local.remove.mockImplementationOnce((key, cb) => {
				if (typeof cb === 'function') cb();
				return Promise.resolve();
			});

			const result = await window.forceGitlabDataRefresh();

			expect(result).toEqual({ success: true });
			expect(browser.storage.local.remove).toHaveBeenCalledWith('gitlabCache', expect.any(Function));
			expect(window.hasInjectedContent).toBe(false);
			expect(helper.cache.data).toBeNull();
			expect(helper.cache.cacheKey).toBeNull();
			expect(helper.cache.timestamp).toBe(0);
			expect(helper.cache.fetching).toBe(false);
			expect(helper.cache.queue).toEqual([]);
			expect(window.gitlabHelper).toBeInstanceOf(GitLabHelper);
			expect(window.gitlabHelper).not.toBe(helper);
		});
	});
});
