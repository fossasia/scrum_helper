import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DOMPurify from '../src/libs/purify.min.js';
import '../src/scripts/domSanitizer.js';
import '../src/scripts/githubHelper.js';
import '../src/scripts/scrumHelper.js';

describe('resolveGithubPrMergeInfo', () => {
	const key = 'fossasia/scrum_helper#1043';

	it('falls back to item.pull_request.merged_at when mergedStatusResults[key] is null', () => {
		const mergedPr = {
			number: 1043,
			state: 'closed',
			pull_request: { merged_at: '2026-10-05T12:00:00Z' },
		};
		expect(window.resolveGithubPrMergeInfo(mergedPr, key, { [key]: null })).toEqual({
			hasMergeInfo: true,
			isMerged: true,
		});

		const unmergedPr = {
			number: 1043,
			state: 'closed',
			pull_request: { merged_at: null },
		};
		expect(window.resolveGithubPrMergeInfo(unmergedPr, key, { [key]: null })).toEqual({
			hasMergeInfo: true,
			isMerged: false,
		});
	});

	it('returns hasMergeInfo: false when mergedStatusResults[key] is null and merged_at is absent', () => {
		const prWithoutMergedAt = {
			number: 1043,
			state: 'closed',
			pull_request: { url: 'https://api.github.com/repos/fossasia/scrum_helper/pulls/1043' },
		};
		expect(window.resolveGithubPrMergeInfo(prWithoutMergedAt, key, { [key]: null })).toEqual({
			hasMergeInfo: false,
			isMerged: false,
		});
	});

	it('falls back to item.pull_request.merged_at when mergedStatusResults[key] is undefined or missing', () => {
		const mergedPr = {
			number: 1043,
			state: 'closed',
			pull_request: { merged_at: '2026-10-05T12:00:00Z' },
		};
		expect(window.resolveGithubPrMergeInfo(mergedPr, key, { [key]: undefined })).toEqual({
			hasMergeInfo: true,
			isMerged: true,
		});
		expect(window.resolveGithubPrMergeInfo(mergedPr, key, {})).toEqual({
			hasMergeInfo: true,
			isMerged: true,
		});
	});

	it('prefers truthy merged_at over a stale false lookup and uses boolean lookup otherwise', () => {
		const prWithoutMergedAt = { number: 1043, state: 'closed', pull_request: {} };
		expect(window.resolveGithubPrMergeInfo(prWithoutMergedAt, key, { [key]: true })).toEqual({
			hasMergeInfo: true,
			isMerged: true,
		});
		expect(window.resolveGithubPrMergeInfo(prWithoutMergedAt, key, { [key]: false })).toEqual({
			hasMergeInfo: true,
			isMerged: false,
		});

		const prWithNullMergedAt = { number: 1043, state: 'closed', pull_request: { merged_at: null } };
		expect(window.resolveGithubPrMergeInfo(prWithNullMergedAt, key, { [key]: true })).toEqual({
			hasMergeInfo: true,
			isMerged: true,
		});

		const prWithMergedAt = {
			number: 1043,
			state: 'closed',
			pull_request: { merged_at: '2026-10-05T12:00:00Z' },
		};
		expect(window.resolveGithubPrMergeInfo(prWithMergedAt, key, { [key]: false })).toEqual({
			hasMergeInfo: true,
			isMerged: true,
		});
	});
});

describe('writeGithubIssuesPrs without token on REST merged-status lookup', () => {
	let originalFetch;
	let previousDomPurify;

	function makeClosedPr(number, mergedAt) {
		const pullRequest = { url: `https://api.github.com/repos/fossasia/scrum_helper/pulls/${number}` };
		if (mergedAt !== undefined) {
			pullRequest.merged_at = mergedAt;
		}
		return {
			number,
			title: `PR ${number}`,
			state: 'closed',
			html_url: `https://github.com/fossasia/scrum_helper/pull/${number}`,
			repository_url: 'https://api.github.com/repos/fossasia/scrum_helper',
			created_at: '2026-10-04T10:00:00Z',
			updated_at: '2026-10-05T12:00:00Z',
			closed_at: '2026-10-05T12:00:00Z',
			pull_request: pullRequest,
		};
	}

	async function runReportWithCachedItems(items, { onlyMergedPRs = true } = {}) {
		const cacheData = {
			data: {
				githubIssuesData: { items },
				githubPrsReviewData: { items: [] },
				githubUserData: { login: 'alice', name: 'Alice' },
			},
			cacheKey: 'alice-2026-10-01-2026-10-07-all-nocommits-norepos',
			timestamp: Date.now(),
			subject: null,
			usedToken: false,
		};

		const storagePayload = {
			platform: 'github',
			selectedPlatforms: ['github'],
			githubUsername: 'alice',
			githubToken: '',
			selectedTimeframe: 'custom',
			startingDate: '2026-10-01',
			endingDate: '2026-10-07',
			onlyIssues: false,
			onlyPRs: false,
			onlyRevPRs: false,
			onlyMergedPRs,
			showOpenLabel: true,
			githubCache: cacheData,
		};

		browser.storage.local.get.mockImplementation((_keys, callback) => {
			if (callback) callback(storagePayload);
			return Promise.resolve(storagePayload);
		});

		window.generateScrumReport();

		const reportEl = document.getElementById('scrumReport');
		await vi.waitFor(() => {
			expect(reportEl.innerHTML).not.toBe('');
		});
		return reportEl.innerHTML;
	}

	beforeEach(() => {
		previousDomPurify = globalThis.DOMPurify;
		globalThis.DOMPurify = DOMPurify;
		originalFetch = global.fetch;
		document.body.innerHTML = '<div id="scrumReport"></div>';
		vi.spyOn(globalThis, 'setInterval').mockImplementation(() => 0);
	});

	afterEach(() => {
		global.fetch = originalFetch;
		globalThis.DOMPurify = previousDomPurify;
		vi.restoreAllMocks();
		browser.storage.local.get.mockReset();
		browser.storage.local.get.mockResolvedValue({});
		document.body.innerHTML = '';
	});

	it('keeps a merged PR via merged_at fallback when REST lookup fails and returns null', async () => {
		global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 403 });

		const html = await runReportWithCachedItems([makeClosedPr(2101, '2026-10-05T12:00:00Z')]);

		expect(html).toContain('#2101');
		expect(html).toContain('PR 2101');
		expect(html).toContain('merged');
		expect(html).not.toContain('No activity to report');
	});

	it('includes REST-confirmed merged PRs and drops REST-confirmed unmerged PRs when onlyMergedPRs is enabled', async () => {
		global.fetch = vi.fn().mockImplementation(async (url) => {
			if (url.endsWith('/pulls/2102')) {
				return { ok: true, json: async () => ({ merged_at: '2026-10-05T12:00:00Z' }) };
			}
			if (url.endsWith('/pulls/2103')) {
				return { ok: true, json: async () => ({ merged_at: null }) };
			}
			return { ok: false, status: 404 };
		});

		const html = await runReportWithCachedItems([makeClosedPr(2102), makeClosedPr(2103)]);

		expect(html).toContain('#2102');
		expect(html).toContain('merged');
		expect(html).not.toContain('#2103');
	});

	it('drops closed PRs with merged_at: null and keeps closed PRs with unknown merge status when REST lookup returns null', async () => {
		global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 403 });

		const html = await runReportWithCachedItems([
			makeClosedPr(2104, null),
			makeClosedPr(2105, undefined),
		]);

		expect(html).not.toContain('#2104');
		expect(html).toContain('#2105');
		expect(html).toContain('closed');
		expect(html).not.toContain('>merged<');
	});
});
