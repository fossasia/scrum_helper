import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/scripts/githubHelper.js';

const prs = [
	{ owner: 'fossasia', repo: 'scrum_helper', number: 1 },
	{ owner: 'gone', repo: 'deleted-repo', number: 2 },
	{ owner: 'fossasia', repo: 'scrum_helper', number: 3 },
	{ owner: 'fossasia', repo: 'scrum_helper', number: 4 },
];

function mockGraphQLResponse(body, { ok = true } = {}) {
	vi.stubGlobal(
		'fetch',
		vi.fn().mockResolvedValue({
			ok,
			json: vi.fn().mockResolvedValue(body),
		}),
	);
}

describe('fetchPrsMergedStatusBatch', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('omits PRs whose merged status is unknown in a partial GraphQL response', async () => {
		mockGraphQLResponse({
			data: {
				repo0: { pr0: { merged: true } },
				repo1: null,
				repo2: { pr2: null },
				repo3: { pr3: { merged: false } },
			},
			errors: [
				{ message: "Could not resolve to a Repository with the name 'gone/deleted-repo'." },
				{ message: 'Could not resolve to a PullRequest with the number of 3.' },
			],
		});

		const results = await window.fetchPrsMergedStatusBatch(prs, {});

		expect(results).toEqual({
			'fossasia/scrum_helper#1': true,
			'fossasia/scrum_helper#4': false,
		});
		// The report code treats a present key as known merge info, so an
		// unknown status must not be recorded at all.
		expect('gone/deleted-repo#2' in results).toBe(false);
		expect('fossasia/scrum_helper#3' in results).toBe(false);
	});

	it('omits a PR when merged comes back as null', async () => {
		mockGraphQLResponse({
			data: { repo0: { pr0: { merged: null } } },
		});

		const results = await window.fetchPrsMergedStatusBatch([prs[0]], {});

		expect(results).toEqual({});
	});

	it('returns no statuses when GraphQL returns only errors', async () => {
		mockGraphQLResponse({
			data: null,
			errors: [{ message: 'API rate limit exceeded' }],
		});

		const results = await window.fetchPrsMergedStatusBatch(prs, {});

		expect(results).toEqual({});
	});

	it('returns no statuses on a non-OK response', async () => {
		mockGraphQLResponse({}, { ok: false });

		const results = await window.fetchPrsMergedStatusBatch(prs, {});

		expect(results).toEqual({});
	});

	it('returns no statuses when the request fails', async () => {
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

		const results = await window.fetchPrsMergedStatusBatch(prs, {});

		expect(results).toEqual({});
	});

	it('does not call the API for an empty PR list', async () => {
		mockGraphQLResponse({ data: {} });

		const results = await window.fetchPrsMergedStatusBatch([], {});

		expect(results).toEqual({});
		expect(fetch).not.toHaveBeenCalled();
	});
});
