import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DOMPurify from '../src/libs/purify.min.js';

const sanitizeHtml = new Function(`${readFileSync(resolve('src/scripts/domSanitizer.js'), 'utf8')}\nreturn sanitizeHtml;`)();
const popupHtmlRaw = readFileSync(resolve('src/popup.html'), 'utf8');

function setupStorageMock(store) {
	const getImpl = vi.fn((keys, callback) => {
		const res = {};
		if (Array.isArray(keys)) {
			for (const k of keys) {
				if (k in store) res[k] = store[k];
			}
		} else if (typeof keys === 'string') {
			if (keys in store) res[keys] = store[keys];
		} else if (keys && typeof keys === 'object') {
			for (const [k, defVal] of Object.entries(keys)) {
				res[k] = k in store ? store[k] : defVal;
			}
		} else {
			Object.assign(res, store);
		}
		if (typeof callback === 'function') {
			callback(res);
			return undefined;
		}
		return Promise.resolve(res);
	});

	const setImpl = vi.fn((obj, callback) => {
		Object.assign(store, obj);
		if (typeof callback === 'function') {
			callback();
			return undefined;
		}
		return Promise.resolve();
	});

	const removeImpl = vi.fn((keys, callback) => {
		const arr = Array.isArray(keys) ? keys : [keys];
		for (const k of arr) delete store[k];
		if (typeof callback === 'function') {
			callback();
			return undefined;
		}
		return Promise.resolve();
	});

	browser.storage.local.get = getImpl;
	browser.storage.local.set = setImpl;
	browser.storage.local.remove = removeImpl;
	chrome.storage.local.get = getImpl;
	chrome.storage.local.set = setImpl;
	chrome.storage.local.remove = removeImpl;
}

describe('includeUpdatedPRs and includeUpdatedIssues options', () => {
	const originalSetInterval = globalThis.setInterval;
	const originalAddEventListener = document.addEventListener.bind(document);
	let trackedIntervals = [];
	let trackedDocListeners = [];

	beforeEach(() => {
		vi.clearAllMocks();
		trackedIntervals = [];
		trackedDocListeners = [];
		globalThis.setInterval = vi.fn((...args) => {
			const id = originalSetInterval(...args);
			trackedIntervals.push(id);
			return id;
		});
		document.addEventListener = (type, listener, options) => {
			trackedDocListeners.push({ type, listener, options });
			return originalAddEventListener(type, listener, options);
		};
		globalThis.lastPlatform = '';
		globalThis.checkTokenForNextPlans = vi.fn();
		globalThis.githubFetchPrMergedStatusREST = vi.fn().mockResolvedValue(true);
		globalThis.DOMPurify = DOMPurify;
		globalThis.sanitizeHtml = sanitizeHtml;
		globalThis.PlatformRegistry = {
			platforms: {},
			register(id, helper) {
				this.platforms[id] = helper;
			},
			get(id) {
				return this.platforms[id] || null;
			},
		};
		window.PlatformRegistry = globalThis.PlatformRegistry;
	});

	afterEach(() => {
		for (const id of trackedIntervals) {
			clearInterval(id);
		}
		for (const { type, listener, options } of trackedDocListeners) {
			document.removeEventListener(type, listener, options);
		}
		document.addEventListener = originalAddEventListener;
		globalThis.setInterval = originalSetInterval;
		delete globalThis.lastPlatform;
		delete globalThis.checkTokenForNextPlans;
		delete globalThis.githubFetchPrMergedStatusREST;
		delete globalThis.sanitizeHtml;
		delete globalThis.DOMPurify;
		delete window.reportIdentityUtils;
		delete window.scrumDateRangeUtils;
		delete window.generateScrumReport;
		delete window.gitlabHelper;
		delete window.codebergHelper;
		vi.restoreAllMocks();
	});

	describe('reportIdentityUtils cache invalidation (src/scripts/main.js)', () => {
		beforeEach(async () => {
			vi.resetModules();
			await import('../src/scripts/main.js');
		});

		it('normalizes unset includeUpdatedPRs and includeUpdatedIssues to true', () => {
			const unsetIdentity = window.reportIdentityUtils.buildReportIdentity({
				selectedPlatforms: ['github'],
				githubUsername: 'alice',
			});
			const explicitTrueIdentity = window.reportIdentityUtils.buildReportIdentity({
				selectedPlatforms: ['github'],
				githubUsername: 'alice',
				includeUpdatedPRs: true,
				includeUpdatedIssues: true,
			});

			expect(unsetIdentity.filters.includeUpdatedPRs).toBe(true);
			expect(unsetIdentity.filters.includeUpdatedIssues).toBe(true);
			expect(window.reportIdentityUtils.isIdentityMatch(unsetIdentity, explicitTrueIdentity)).toBe(true);
		});

		it('returns false when includeUpdatedPRs changes between persisted and current', () => {
			const persisted = window.reportIdentityUtils.buildReportIdentity({
				selectedPlatforms: ['github'],
				githubUsername: 'alice',
			});
			const current = window.reportIdentityUtils.buildReportIdentity({
				selectedPlatforms: ['github'],
				githubUsername: 'alice',
				includeUpdatedPRs: false,
			});

			expect(window.reportIdentityUtils.isIdentityMatch(persisted, current)).toBe(false);
		});

		it('returns false when includeUpdatedIssues changes between persisted and current', () => {
			const persisted = window.reportIdentityUtils.buildReportIdentity({
				selectedPlatforms: ['github'],
				githubUsername: 'alice',
				includeUpdatedIssues: true,
			});
			const current = window.reportIdentityUtils.buildReportIdentity({
				selectedPlatforms: ['github'],
				githubUsername: 'alice',
				includeUpdatedIssues: false,
			});

			expect(window.reportIdentityUtils.isIdentityMatch(persisted, current)).toBe(false);
		});

		it('matches when both persisted and current have flags set to false', () => {
			const persisted = window.reportIdentityUtils.buildReportIdentity({
				selectedPlatforms: ['github'],
				githubUsername: 'alice',
				includeUpdatedPRs: false,
				includeUpdatedIssues: false,
			});
			const current = window.reportIdentityUtils.buildReportIdentity({
				selectedPlatforms: ['github'],
				githubUsername: 'alice',
				includeUpdatedPRs: false,
				includeUpdatedIssues: false,
			});

			expect(window.reportIdentityUtils.isIdentityMatch(persisted, current)).toBe(true);
		});

		it('ignores includeUpdatedPRs and includeUpdatedIssues differences for non-GitHub reports', () => {
			for (const platformName of ['gitlab', 'codeberg']) {
				const usernameKey = `${platformName}Username`;
				const persisted = window.reportIdentityUtils.buildReportIdentity({
					selectedPlatforms: [platformName],
					[usernameKey]: 'alice',
					includeUpdatedPRs: true,
					includeUpdatedIssues: true,
				});
				const current = window.reportIdentityUtils.buildReportIdentity({
					selectedPlatforms: [platformName],
					[usernameKey]: 'alice',
					includeUpdatedPRs: false,
					includeUpdatedIssues: false,
				});

				expect(window.reportIdentityUtils.isIdentityMatch(persisted, current)).toBe(true);
			}
		});
	});

	describe('popup UI defaults, persistence, regenerate notice, and GitHub-only visibility', () => {
		async function loadPopupWithStore(store) {
			vi.resetModules();
			setupStorageMock(store);
			const bodyMatch = popupHtmlRaw.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
			document.body.innerHTML = bodyMatch ? bodyMatch[1].replace(/<script[\s\S]*?<\/script>/gi, '') : '';
			window.generateScrumReport = vi.fn();
			await import('../src/scripts/main.js');
			await import('../src/scripts/popup.js');
			document.dispatchEvent(new Event('DOMContentLoaded'));
			await vi.waitFor(() => {
				expect(browser.storage.local.get).toHaveBeenCalled();
			});
			// Allow storage promise .then() handlers to settle
			await new Promise((r) => setTimeout(r, 0));
		}

		it('renders both checkboxes checked by default inside githubOnlySection wrappers', async () => {
			await loadPopupWithStore({});

			const prCb = document.getElementById('includeUpdatedPRs');
			const issueCb = document.getElementById('includeUpdatedIssues');

			expect(prCb).not.toBeNull();
			expect(issueCb).not.toBeNull();
			expect(prCb.checked).toBe(true);
			expect(issueCb.checked).toBe(true);

			expect(prCb.closest('.githubOnlySection')).not.toBeNull();
			expect(issueCb.closest('.githubOnlySection')).not.toBeNull();

			expect(document.querySelector('label[for="includeUpdatedPRs"]')?.getAttribute('data-i18n')).toBe(
				'includeUpdatedPRsLabel',
			);
			expect(document.querySelector('label[for="includeUpdatedIssues"]')?.getAttribute('data-i18n')).toBe(
				'includeUpdatedIssuesLabel',
			);
		});

		it('restores persisted false values, saves changes, and shows regenerate notice', async () => {
			const store = {
				includeUpdatedPRs: false,
				includeUpdatedIssues: false,
				selectedPlatforms: ['github'],
			};
			await loadPopupWithStore(store);

			const prCb = document.getElementById('includeUpdatedPRs');
			const issueCb = document.getElementById('includeUpdatedIssues');
			expect(prCb.checked).toBe(false);
			expect(issueCb.checked).toBe(false);

			const noticeSpy = vi.spyOn(window, 'showRegenerateNotice');

			prCb.checked = true;
			prCb.dispatchEvent(new Event('change'));
			await new Promise((r) => setTimeout(r, 0));

			expect(store.includeUpdatedPRs).toBe(true);
			expect(noticeSpy).toHaveBeenCalledTimes(1);

			issueCb.checked = true;
			issueCb.dispatchEvent(new Event('change'));
			await new Promise((r) => setTimeout(r, 0));

			expect(store.includeUpdatedIssues).toBe(true);
			expect(noticeSpy).toHaveBeenCalledTimes(2);
		});

		it('shows githubOnlySection checkboxes only when GitHub is selected', async () => {
			await loadPopupWithStore({
				selectedPlatforms: ['gitlab'],
				platform: 'gitlab',
			});

			const prWrapper = document.getElementById('includeUpdatedPRs').closest('.githubOnlySection');
			const issueWrapper = document.getElementById('includeUpdatedIssues').closest('.githubOnlySection');

			expect(prWrapper.classList.contains('hidden')).toBe(true);
			expect(issueWrapper.classList.contains('hidden')).toBe(true);
		});

		it('does not reuse identity-less legacy GitHub report HTML when updated-item filters are disabled', async () => {
			await loadPopupWithStore({
				platform: 'github',
				selectedPlatforms: ['github'],
				githubUsername: 'alice',
				includeUpdatedPRs: false,
				lastScrumReportHtml: '<div>Legacy Cached Report</div>',
				lastScrumReportUsername: 'alice',
				lastScrumReportCacheKey: 'alice-cache-key',
				githubCache: {
					cacheKey: 'alice-cache-key',
					timestamp: Date.now(),
					data: {},
				},
			});

			expect(document.getElementById('scrumReport').innerHTML).not.toContain('Legacy Cached Report');
			expect(window.generateScrumReport).toHaveBeenCalledTimes(1);
		});
	});

	describe('report generation filtering (src/scripts/scrumHelper.js)', () => {
		const startDate = '2026-04-10';
		const endDate = '2026-04-15';

		function buildGithubItems() {
			return [
				{
					number: 101,
					title: 'New GitHub PR',
					html_url: 'https://github.com/fossasia/scrum_helper/pull/101',
					repository_url: 'https://api.github.com/repos/fossasia/scrum_helper',
					created_at: '2026-04-12T10:00:00Z',
					updated_at: '2026-04-12T12:00:00Z',
					closed_at: null,
					state: 'open',
					pull_request: { url: 'https://api.github.com/repos/fossasia/scrum_helper/pulls/101' },
				},
				{
					number: 102,
					title: 'Old Open GitHub PR',
					html_url: 'https://github.com/fossasia/scrum_helper/pull/102',
					repository_url: 'https://api.github.com/repos/fossasia/scrum_helper',
					created_at: '2026-04-01T10:00:00Z',
					updated_at: '2026-04-12T12:00:00Z',
					closed_at: null,
					state: 'open',
					pull_request: { url: 'https://api.github.com/repos/fossasia/scrum_helper/pulls/102' },
				},
				{
					number: 103,
					title: 'Old Merged GitHub PR',
					html_url: 'https://github.com/fossasia/scrum_helper/pull/103',
					repository_url: 'https://api.github.com/repos/fossasia/scrum_helper',
					created_at: '2026-04-01T10:00:00Z',
					updated_at: '2026-04-12T12:00:00Z',
					closed_at: '2026-04-12T12:00:00Z',
					state: 'closed',
					pull_request: {
						url: 'https://api.github.com/repos/fossasia/scrum_helper/pulls/103',
						merged_at: '2026-04-12T12:00:00Z',
					},
				},
				{
					number: 201,
					title: 'New GitHub Issue',
					html_url: 'https://github.com/fossasia/scrum_helper/issues/201',
					repository_url: 'https://api.github.com/repos/fossasia/scrum_helper',
					created_at: '2026-04-12T10:00:00Z',
					updated_at: '2026-04-12T12:00:00Z',
					state: 'open',
				},
				{
					number: 202,
					title: 'Old Updated GitHub Issue',
					html_url: 'https://github.com/fossasia/scrum_helper/issues/202',
					repository_url: 'https://api.github.com/repos/fossasia/scrum_helper',
					created_at: '2026-04-01T10:00:00Z',
					updated_at: '2026-04-12T12:00:00Z',
					state: 'open',
				},
			];
		}

		async function runReportWithStore(store, afterImport) {
			vi.resetModules();
			setupStorageMock(store);
			document.body.innerHTML = '<div id="scrumReport"></div><button id="generateReport"></button>';
			await import('../src/scripts/main.js');
			await import('../src/scripts/scrumHelper.js');
			if (afterImport) {
				afterImport();
			}

			window.generateScrumReport();
			await vi.waitFor(() => {
				expect(document.getElementById('scrumReport').innerHTML).not.toBe('');
			});
			return document.getElementById('scrumReport').innerHTML;
		}

		function makeGithubStore(overrides = {}) {
			return {
				platform: 'github',
				selectedPlatforms: ['github'],
				githubUsername: 'alice',
				selectedTimeframe: 'custom',
				yesterdayContribution: false,
				weeklyContribution: false,
				startingDate: startDate,
				endingDate: endDate,
				showCommits: false,
				showOpenLabel: false,
				includeNextPlans: false,
				cacheInput: '10',
				githubCache: {
					cacheKey: `alice-${startDate}-${endDate}-all-nocommits-norepos`,
					timestamp: Date.now(),
					usedToken: false,
					data: {
						githubIssuesData: { items: buildGithubItems() },
						githubPrsReviewData: { items: [] },
						githubUserData: { name: 'Alice' },
					},
				},
				...overrides,
			};
		}

		it('includes all Made PR, Updated PR, Opened Issue, and Updated Issue entries by default when keys are unset', async () => {
			const html = await runReportWithStore(makeGithubStore());

			expect(html).toContain('Made PR');
			expect(html).toContain('#101');
			expect(html).toContain('Updated PR');
			expect(html).toContain('#102');
			expect(html).toContain('#103');
			expect(html).toContain('Opened Issue');
			expect(html).toContain('#201');
			expect(html).toContain('Updated Issue');
			expect(html).toContain('#202');
		});

		it('removes Updated PR entries while preserving Made PR and all issues when includeUpdatedPRs is false', async () => {
			const html = await runReportWithStore(makeGithubStore({ includeUpdatedPRs: false }));

			expect(html).toContain('Made PR');
			expect(html).toContain('#101');
			expect(html).not.toContain('Updated PR');
			expect(html).not.toContain('#102');
			expect(html).not.toContain('#103');
			expect(html).toContain('Opened Issue');
			expect(html).toContain('#201');
			expect(html).toContain('Updated Issue');
			expect(html).toContain('#202');
		});

		it('removes Updated Issue entries while preserving Opened Issue and all PRs when includeUpdatedIssues is false', async () => {
			const html = await runReportWithStore(makeGithubStore({ includeUpdatedIssues: false }));

			expect(html).toContain('Made PR');
			expect(html).toContain('#101');
			expect(html).toContain('Updated PR');
			expect(html).toContain('#102');
			expect(html).toContain('#103');
			expect(html).toContain('Opened Issue');
			expect(html).toContain('#201');
			expect(html).not.toContain('Updated Issue');
			expect(html).not.toContain('#202');
		});

		it('does not affect GitLab updated MRs or updated issues when both flags are false', async () => {
			const html = await runReportWithStore(
				{
					platform: 'gitlab',
					selectedPlatforms: ['gitlab'],
					gitlabUsername: 'bob',
					selectedTimeframe: 'custom',
					yesterdayContribution: false,
					weeklyContribution: false,
					startingDate: startDate,
					endingDate: endDate,
					showCommits: false,
					showOpenLabel: false,
					includeNextPlans: false,
					includeUpdatedPRs: false,
					includeUpdatedIssues: false,
				},
				() => {
					window.gitlabHelper = {
						cache: { cacheKey: 'gl-key' },
						fetchGitLabData: vi.fn().mockResolvedValue({}),
						mapGitLabReportData: vi.fn().mockReturnValue({
							githubUserData: { name: 'Bob' },
							githubIssuesData: {
								items: [
									{
										number: 301,
										title: 'Old Updated GitLab Issue',
										html_url: 'https://gitlab.com/org/repo/-/issues/301',
										project: 'org/repo',
										created_at: '2026-04-01T10:00:00Z',
										updated_at: '2026-04-12T12:00:00Z',
										state: 'opened',
									},
								],
							},
							githubPrsReviewData: {
								items: [
									{
										number: 302,
										title: 'Old Updated GitLab MR',
										html_url: 'https://gitlab.com/org/repo/-/merge_requests/302',
										project: 'org/repo',
										created_at: '2026-04-01T10:00:00Z',
										updated_at: '2026-04-12T12:00:00Z',
										state: 'opened',
										pull_request: { url: 'https://gitlab.com/org/repo/-/merge_requests/302' },
									},
								],
							},
						}),
					};
				},
			);

			expect(html).toContain('Updated Issue');
			expect(html).toContain('#301');
			expect(html).toContain('Updated Merge Request');
			expect(html).toContain('#302');
		});

		it('does not affect Codeberg updated PRs or updated issues when both flags are false', async () => {
			const html = await runReportWithStore(
				{
					platform: 'codeberg',
					selectedPlatforms: ['codeberg'],
					codebergUsername: 'cara',
					selectedTimeframe: 'custom',
					yesterdayContribution: false,
					weeklyContribution: false,
					startingDate: startDate,
					endingDate: endDate,
					showCommits: false,
					showOpenLabel: false,
					includeNextPlans: false,
					includeUpdatedPRs: false,
					includeUpdatedIssues: false,
				},
				() => {
					window.codebergHelper = {
						cache: { cacheKey: 'cb-key' },
						fetchCodebergData: vi.fn().mockResolvedValue({}),
						mapCodebergReportData: vi.fn().mockReturnValue({
							githubUserData: { name: 'Cara' },
							githubIssuesData: {
								items: [
									{
										number: 401,
										title: 'Old Updated Codeberg Issue',
										html_url: 'https://codeberg.org/org/repo/issues/401',
										repository_url: 'https://codeberg.org/api/v1/repos/org/repo',
										created_at: '2026-04-01T10:00:00Z',
										updated_at: '2026-04-12T12:00:00Z',
										state: 'open',
									},
								],
							},
							githubPrsReviewData: {
								items: [
									{
										number: 402,
										title: 'Old Updated Codeberg PR',
										html_url: 'https://codeberg.org/org/repo/pulls/402',
										repository_url: 'https://codeberg.org/api/v1/repos/org/repo',
										created_at: '2026-04-01T10:00:00Z',
										updated_at: '2026-04-12T12:00:00Z',
										state: 'open',
										pull_request: { url: 'https://codeberg.org/org/repo/pulls/402' },
									},
								],
							},
						}),
					};
				},
			);

			expect(html).toContain('Updated Issue');
			expect(html).toContain('#401');
			expect(html).toContain('Updated PR');
			expect(html).toContain('#402');
		});
	});
});
