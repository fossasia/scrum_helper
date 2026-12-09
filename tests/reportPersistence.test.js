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
});
