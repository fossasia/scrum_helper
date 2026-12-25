import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/scripts/githubHelper.js';

function commitNode(headline, committedDate) {
	return {
		commit: {
			messageHeadline: headline,
			committedDate,
			url: `https://github.com/fossasia/scrum_helper/commit/${headline}`,
			author: { name: 'Test User', user: { login: 'testuser' } },
		},
	};
}

function pageResponse(pagesByAlias) {
	const data = {};
	for (const [alias, page] of Object.entries(pagesByAlias)) {
		data[alias] = {
			pullRequest: {
				commits: {
					nodes: page.nodes,
					pageInfo: page.pageInfo ?? { hasNextPage: false, endCursor: null },
				},
			},
		};
	}
	return { status: 200, json: async () => ({ data }) };
}

const pr = (number) => ({
	number,
	repository_url: 'https://api.github.com/repos/fossasia/scrum_helper',
});

describe('githubFetchCommits pagination', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('fetches commits beyond the first page of 100', async () => {
		const firstPage = Array.from({ length: 100 }, (_, i) =>
			commitNode(`old-${i}`, '2026-11-01T10:00:00Z'),
		);
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				pageResponse({
					pr0: {
						nodes: firstPage,
						pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
					},
				}),
			)
			.mockResolvedValueOnce(
				pageResponse({
					pr0: {
						nodes: [commitNode('recent-fix', '2026-12-24T10:00:00Z')],
						pageInfo: { hasNextPage: false, endCursor: 'cursor-2' },
					},
				}),
			);
		vi.stubGlobal('fetch', fetchMock);

		const result = await window.githubFetchCommits([pr(42)], 'token', '2026-12-22', '2026-12-25');

		expect(fetchMock).toHaveBeenCalledTimes(2);
		const secondQuery = JSON.parse(fetchMock.mock.calls[1][1].body).query;
		expect(secondQuery).toContain('after: "cursor-1"');
		expect(result[42].map((c) => c.messageHeadline)).toEqual(['recent-fix']);
	});

	it('does not paginate when the first page is the last', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			pageResponse({
				pr0: { nodes: [commitNode('only', '2026-12-24T10:00:00Z')] },
			}),
		);
		vi.stubGlobal('fetch', fetchMock);

		const result = await window.githubFetchCommits([pr(7)], 'token', '2026-12-22', '2026-12-25');

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(result[7].map((c) => c.messageHeadline)).toEqual(['only']);
	});

	it('only re-queries the PRs that still have a next page', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				pageResponse({
					pr0: {
						nodes: [commitNode('a-old', '2026-11-01T10:00:00Z')],
						pageInfo: { hasNextPage: true, endCursor: 'cursor-a' },
					},
					pr1: { nodes: [commitNode('b-recent', '2026-12-24T10:00:00Z')] },
				}),
			)
			.mockResolvedValueOnce(
				pageResponse({
					pr0: { nodes: [commitNode('a-recent', '2026-12-24T11:00:00Z')] },
				}),
			);
		vi.stubGlobal('fetch', fetchMock);

		const result = await window.githubFetchCommits(
			[pr(11), pr(12)],
			'token',
			'2026-12-22',
			'2026-12-25',
		);

		expect(fetchMock).toHaveBeenCalledTimes(2);
		const secondQuery = JSON.parse(fetchMock.mock.calls[1][1].body).query;
		expect(secondQuery).toContain('pullRequest(number: 11)');
		expect(secondQuery).not.toContain('pullRequest(number: 12)');
		expect(result[11].map((c) => c.messageHeadline)).toEqual(['a-recent']);
		expect(result[12].map((c) => c.messageHeadline)).toEqual(['b-recent']);
	});

	it('stops when the API repeats the same cursor', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			pageResponse({
				pr0: {
					nodes: [commitNode('recent', '2026-12-24T10:00:00Z')],
					pageInfo: { hasNextPage: true, endCursor: 'same-cursor' },
				},
			}),
		);
		vi.stubGlobal('fetch', fetchMock);

		const result = await window.githubFetchCommits([pr(9)], 'token', '2026-12-22', '2026-12-25');

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(result[9].map((c) => c.messageHeadline)).toEqual(['recent', 'recent']);
	});
});
