import { describe, it, expect } from 'vitest';
import '../src/scripts/scrumHelper.js';
import '../src/scripts/main.js';

describe('getGithubTokenMarker', () => {
	it('returns noauth when the token is missing or empty', () => {
		expect(window.getGithubTokenMarker(undefined)).toBe('noauth');
		expect(window.getGithubTokenMarker(null)).toBe('noauth');
		expect(window.getGithubTokenMarker('')).toBe('noauth');
	});

	it('returns a hashed marker that never contains the raw token', () => {
		const marker = window.getGithubTokenMarker('ghp_example-secret');
		expect(marker).toMatch(/^auth-[a-f0-9]+$/);
		expect(marker).not.toContain('ghp_example-secret');
	});

	it('distinguishes different tokens and is stable for the same token', () => {
		expect(window.getGithubTokenMarker('token-a')).not.toBe(window.getGithubTokenMarker('token-b'));
		expect(window.getGithubTokenMarker('token-a')).toBe(window.getGithubTokenMarker('token-a'));
		expect(window.getGithubTokenMarker('token-a')).not.toBe(window.getGithubTokenMarker(''));
	});
});

describe('report identity auth and instance fields', () => {
	const base = {
		selectedPlatforms: ['github', 'codeberg'],
		githubUsername: 'alice',
		codebergUsername: 'alice',
		githubToken: 'ghp_token-a',
		codebergToken: 'cb_token-a',
		codebergApiBaseUrl: 'https://codeberg.org/api/v1',
		projectName: 'Alpha',
		showOpenLabel: true,
		cacheKeys: { github: 'same-key', codeberg: 'same-key' },
	};
	const build = (overrides = {}) => window.reportIdentityUtils.buildReportIdentity({ ...base, ...overrides });
	const matches = (overrides) => window.reportIdentityUtils.isIdentityMatch(build(), build(overrides));

	it('matches when nothing relevant changed', () => {
		expect(matches({})).toBe(true);
	});

	it('does not match after switching the GitHub token', () => {
		expect(matches({ githubToken: 'ghp_token-b' })).toBe(false);
	});

	it('does not match after removing the GitHub token', () => {
		expect(matches({ githubToken: '' })).toBe(false);
	});

	it('does not match after switching the Codeberg instance', () => {
		expect(matches({ codebergApiBaseUrl: 'https://git.example.org/api/v1' })).toBe(false);
	});

	it('treats trailing-slash and case variants of the instance URL as the same', () => {
		expect(matches({ codebergApiBaseUrl: 'HTTPS://Codeberg.org/api/v1/' })).toBe(true);
	});

	it('does not match after renaming the project or toggling the open label', () => {
		expect(matches({ projectName: 'Beta' })).toBe(false);
		expect(matches({ showOpenLabel: false })).toBe(false);
	});

	it('never stores a raw token in the identity', () => {
		expect(JSON.stringify(build())).not.toContain('ghp_token-a');
		expect(JSON.stringify(build())).not.toContain('cb_token-a');
	});

	it('does not match a legacy identity without auth markers', () => {
		const legacy = build();
		delete legacy.authMarkers;
		expect(window.reportIdentityUtils.isIdentityMatch(legacy, build())).toBe(false);
	});
});
