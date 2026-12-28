import { describe, it, expect } from 'vitest';
import '../src/scripts/scrumHelper.js';

describe('shouldIncludeExistingGitlabMR', () => {
	const start = new Date('2026-10-01T00:00:00Z');
	const end = new Date('2026-10-05T23:59:59.999Z');
	const mr = (state, mergedAt, updatedAt) => ({ state, merged_at: mergedAt, updated_at: updatedAt });

	it('should include an older merge request merged inside the range', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('merged', '2026-10-03T10:00:00Z'), start, end)).toBe(true);
	});

	it('should exclude an older merge request merged before the range', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('merged', '2026-09-20T10:00:00Z'), start, end)).toBe(false);
	});

	it('should exclude an older merge request merged after the range', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('merged', '2026-10-09T10:00:00Z'), start, end)).toBe(false);
	});

	it('should include an older open merge request updated inside the range', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('opened', null, '2026-10-03T10:00:00Z'), start, end)).toBe(true);
	});

	it('should exclude an older open merge request updated outside the range', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('opened', null, '2026-10-09T10:00:00Z'), start, end)).toBe(false);
		expect(window.shouldIncludeExistingGitlabMR(mr('opened', null, '2026-09-20T10:00:00Z'), start, end)).toBe(false);
	});

	it('should include an older closed merge request updated inside the range', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('closed', null, '2026-10-03T10:00:00Z'), start, end)).toBe(true);
	});

	it('should exclude an older closed merge request updated outside the range', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('closed', null, '2026-09-20T10:00:00Z'), start, end)).toBe(false);
	});

	it('should include a merge request merged in the last millisecond of the end day', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('merged', '2026-10-05T23:59:59.500Z'), start, end)).toBe(true);
	});

	it('should ignore missing or invalid dates', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('opened', null, 'not a date'), start, end)).toBe(false);
		expect(window.shouldIncludeExistingGitlabMR(mr('merged', undefined, undefined), start, end)).toBe(false);
	});

	it('should include a merge request merged in the range even if updated later', () => {
		expect(
			window.shouldIncludeExistingGitlabMR(mr('merged', '2026-10-03T10:00:00Z', '2026-10-09T10:00:00Z'), start, end),
		).toBe(true);
	});

	it('should exclude an older closed merge request that was never merged', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('closed', null), start, end)).toBe(false);
	});
});

describe('shouldIncludeGitlabMR', () => {
	const start = new Date('2026-10-01T00:00:00Z');
	const end = new Date('2026-10-05T23:59:59.999Z');

	it('should include an open merge request updated in the range without commits in the range', () => {
		const item = { state: 'opened', updated_at: '2026-10-03T10:00:00Z', _allCommits: [] };
		expect(window.shouldIncludeGitlabMR(item, false, start, end)).toBe(true);
	});
});

describe('client filter end bound for GitLab issues and merge requests', () => {
	const range = () =>
		window.getIssueDateRange({ startingDate: '2026-10-01', endingDate: '2026-10-05' });
	const inRange = (iso) => {
		const { start, end } = range();
		const d = new Date(iso);
		return d >= start && d <= end;
	};

	it('should keep an issue created or updated at 23:59:59.500Z on the last day', () => {
		expect(inRange('2026-10-05T23:59:59.500Z')).toBe(true);
	});

	it('should keep a merge request at 23:59:59.500Z on the last day', () => {
		const { start, end } = range();
		const item = { state: 'opened', updated_at: '2026-10-05T23:59:59.500Z', _allCommits: [] };
		expect(window.shouldIncludeGitlabMR(item, false, start, end)).toBe(true);
	});

	it('should exclude an item at T00:00:00Z the day after the range', () => {
		expect(inRange('2026-10-06T00:00:00Z')).toBe(false);
	});

	it('should end the client filter bound at the last millisecond of the end day', () => {
		const { end } = window.getIssueDateRange({ startingDate: '2026-10-15', endingDate: '2026-10-16' });
		expect(end.toISOString()).toBe('2026-10-16T23:59:59.999Z');
	});
});
