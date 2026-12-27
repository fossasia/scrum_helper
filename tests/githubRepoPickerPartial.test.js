import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/scripts/scrumHelper.js';
import '../src/scripts/githubHelper.js';

const repo = (nameWithOwner, pushedAt) => ({
	name: nameWithOwner.split('/')[1],
	nameWithOwner,
	description: null,
	pushedAt,
	stargazerCount: 1,
	primaryLanguage: null,
});

const json = (body) => ({ ok: true, status: 200, json: async () => body });

function mockGithub(graphQLBody) {
	const items = ['team/first', 'team/gone', 'team/last'].map((name) => ({
		repository_url: `https://api.github.com/repos/${name}`,
	}));
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url) => json(url.endsWith('/graphql') ? graphQLBody : { items })),
	);
}

const readableData = {
	repo0: repo('team/first', '2026-01-01T00:00:00Z'),
	repo1: null,
	repo2: repo('team/last', '2026-01-02T00:00:00Z'),
};

describe('GitHub repository picker with unreadable repositories', () => {
	beforeEach(() => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it.each(['NOT_FOUND', 'FORBIDDEN'])('keeps the other repositories when one is %s', async (type) => {
		mockGithub({ data: readableData, errors: [{ type, path: ['repo1'], message: 'Unreadable' }] });

		const repos = await window.fetchUserRepositories('octocat', 'token');

		expect(repos.map((r) => r.fullName)).toEqual(['team/last', 'team/first']);
	});

	it.each([
		['no path', undefined],
		['an unrelated field', ['organization']],
		['a nested field', ['repo1', 'primaryLanguage']],
		['an alias outside the query', ['repo3']],
	])('rejects partial data for a FORBIDDEN error with %s', async (_, path) => {
		mockGithub({ data: readableData, errors: [{ type: 'FORBIDDEN', path, message: 'No access' }] });

		expect(await window.fetchUserRepositories('octocat', 'token')).toEqual([]);
	});

	it('returns nothing when no repository can be read', async () => {
		mockGithub({
			data: { repo0: null, repo1: null, repo2: null },
			errors: [0, 1, 2].map((i) => ({ type: 'NOT_FOUND', path: [`repo${i}`], message: 'Unreadable' })),
		});

		expect(await window.fetchUserRepositories('octocat', 'token')).toEqual([]);
	});

	it.each([
		['a different error comes with partial data', { data: readableData, errors: [{ message: 'Something went wrong' }] }],
		[
			'an unreadable repository comes with a different error',
			{
				data: readableData,
				errors: [{ type: 'NOT_FOUND', path: ['repo1'], message: 'Unreadable' }, { message: 'Something went wrong' }],
			},
		],
		['the whole query fails', { errors: [{ type: 'FORBIDDEN', message: 'No access' }] }],
	])('still returns nothing when %s', async (_, body) => {
		mockGithub(body);

		expect(await window.fetchUserRepositories('octocat', 'token')).toEqual([]);
	});
});
