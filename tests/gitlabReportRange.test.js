import { describe, it, expect } from 'vitest';
import '../src/scripts/scrumHelper.js';

describe('shouldIncludeExistingGitlabMR', () => {
	const start = new Date('2026-10-01T00:00:00Z');
	const end = new Date('2026-10-05T23:59:59Z');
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

	it('should include an older open merge request with commits in the range', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('opened', null, '2026-10-09T10:00:00Z'), start, end, true)).toBe(true);
	});

	it('should include an older open merge request updated after the range (show commits off)', () => {
		expect(window.shouldIncludeExistingGitlabMR(mr('opened', null, '2026-10-09T10:00:00Z'), start, end)).toBe(true);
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
