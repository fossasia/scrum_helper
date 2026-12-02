import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '../src/scripts/rateLimitUtils.js';
import GitLabHelper from '../src/scripts/gitlabHelper.js';
import CodebergHelper from '../src/scripts/codebergHelper.js';

describe('rateLimitUtils', () => {
	beforeEach(() => {
		document.body.innerHTML = '';
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe('getHeaderValue', () => {
		it('reads case-insensitively from Fetch Headers-like objects', () => {
			const headers = new Headers({ 'X-RateLimit-Reset': ' 1735689600 ' });
			expect(window.rateLimitUtils.getHeaderValue(headers, 'x-ratelimit-reset')).toBe('1735689600');
		});

		it('reads case-insensitively from plain header objects', () => {
			const headers = { 'RateLimit-Reset': '1735689600' };
			expect(window.rateLimitUtils.getHeaderValue(headers, 'ratelimit-reset')).toBe('1735689600');
		});

		it('returns null for missing or empty headers', () => {
			expect(window.rateLimitUtils.getHeaderValue(null, 'x-ratelimit-reset')).toBeNull();
			expect(window.rateLimitUtils.getHeaderValue({}, 'x-ratelimit-reset')).toBeNull();
			expect(window.rateLimitUtils.getHeaderValue({ 'x-ratelimit-reset': '   ' }, 'x-ratelimit-reset')).toBeNull();
		});
	});

	describe('extractRateLimitReset', () => {
		it('extracts GitHub x-ratelimit-reset epoch seconds', () => {
			const res = { headers: new Headers({ 'x-ratelimit-reset': '1735689600' }) };
			expect(window.rateLimitUtils.extractRateLimitReset(res)).toBe(1735689600);
		});

		it('extracts GitLab RateLimit-Reset header', () => {
			const res = { headers: { 'RateLimit-Reset': '1735690200' } };
			expect(window.rateLimitUtils.extractRateLimitReset(res)).toBe(1735690200);
		});

		it('extracts Codeberg X-RateLimit-Reset header', () => {
			const res = { headers: { 'X-RateLimit-Reset': '1735690800' } };
			expect(window.rateLimitUtils.extractRateLimitReset(res)).toBe(1735690800);
		});

		it('normalizes millisecond timestamps to seconds', () => {
			const res = { headers: { 'x-ratelimit-reset': '1735689600000' } };
			expect(window.rateLimitUtils.extractRateLimitReset(res)).toBe(1735689600);
		});

		it('falls back to numeric Retry-After seconds', () => {
			const nowMs = 1_700_000_000_000;
			const res = { headers: new Headers({ 'Retry-After': '120' }) };
			expect(window.rateLimitUtils.extractRateLimitReset(res, nowMs)).toBe(1_700_000_120);
		});

		it('falls back to HTTP-date Retry-After header', () => {
			const target = 'Wed, 01 Jan 2025 00:00:00 GMT';
			const res = { headers: new Headers({ 'Retry-After': target }) };
			expect(window.rateLimitUtils.extractRateLimitReset(res)).toBe(Math.floor(Date.parse(target) / 1000));
		});

		it('returns null when reset headers are missing or invalid', () => {
			expect(window.rateLimitUtils.extractRateLimitReset(null)).toBeNull();
			expect(window.rateLimitUtils.extractRateLimitReset({ headers: {} })).toBeNull();
			expect(window.rateLimitUtils.extractRateLimitReset({ headers: { 'x-ratelimit-reset': 'abc' } })).toBeNull();
			expect(window.rateLimitUtils.extractRateLimitReset({ headers: { 'x-ratelimit-reset': '-5' } })).toBeNull();
		});
	});

	describe('isRateLimitResponse', () => {
		it('detects HTTP 429 across platforms', () => {
			expect(window.rateLimitUtils.isRateLimitResponse({ ok: false, status: 429, headers: {} })).toBe(true);
		});

		it('detects HTTP 403 when remaining quota is zero', () => {
			expect(
				window.rateLimitUtils.isRateLimitResponse({
					ok: false,
					status: 403,
					headers: { 'X-RateLimit-Remaining': '0' },
				}),
			).toBe(true);
			expect(
				window.rateLimitUtils.isRateLimitResponse({
					ok: false,
					status: 403,
					headers: { 'RateLimit-Remaining': '0' },
				}),
			).toBe(true);
		});

		it('returns false for ok responses or non-rate-limit 403 responses', () => {
			expect(window.rateLimitUtils.isRateLimitResponse({ ok: true, status: 200, headers: {} })).toBe(false);
			expect(
				window.rateLimitUtils.isRateLimitResponse({
					ok: false,
					status: 403,
					headers: { 'x-ratelimit-remaining': '42' },
				}),
			).toBe(false);
		});
	});

	describe('formatRateLimitReset', () => {
		const baseNowMs = 1_700_000_000_000;
		const baseNowSec = Math.floor(baseNowMs / 1000);

		it('returns empty string for missing or invalid timestamps', () => {
			expect(window.rateLimitUtils.formatRateLimitReset(null, baseNowMs)).toBe('');
			expect(window.rateLimitUtils.formatRateLimitReset(undefined, baseNowMs)).toBe('');
			expect(window.rateLimitUtils.formatRateLimitReset(0, baseNowMs)).toBe('');
			expect(window.rateLimitUtils.formatRateLimitReset(-100, baseNowMs)).toBe('');
			expect(window.rateLimitUtils.formatRateLimitReset('invalid', baseNowMs)).toBe('');
		});

		it('formats past or immediate reset timestamps safely without negative values', () => {
			const formatted = window.rateLimitUtils.formatRateLimitReset(baseNowSec - 5, baseNowMs);
			expect(formatted).toMatch(/^Quota resets shortly \(at .+\)$/);
		});

		it('formats sub-minute countdowns', () => {
			const formatted = window.rateLimitUtils.formatRateLimitReset(baseNowSec + 30, baseNowMs);
			expect(formatted).toMatch(/^Quota resets in less than a minute \(at .+\)$/);
		});

		it('uses singular minute for 1 minute', () => {
			const formatted = window.rateLimitUtils.formatRateLimitReset(baseNowSec + 60, baseNowMs);
			expect(formatted).toMatch(/^Quota resets in 1 minute \(at .+\)$/);
		});

		it('formats multi-minute countdowns', () => {
			const formatted = window.rateLimitUtils.formatRateLimitReset(baseNowSec + 18 * 60, baseNowMs);
			expect(formatted).toMatch(/^Quota resets in 18 minutes \(at .+\)$/);
		});

		it('formats exact and mixed hour countdowns', () => {
			expect(window.rateLimitUtils.formatRateLimitReset(baseNowSec + 60 * 60, baseNowMs)).toMatch(
				/^Quota resets in 1 hour \(at .+\)$/,
			);
			expect(window.rateLimitUtils.formatRateLimitReset(baseNowSec + 75 * 60, baseNowMs)).toMatch(
				/^Quota resets in 1h 15m \(at .+\)$/,
			);
		});
	});

	describe('buildRateLimitMessage', () => {
		const baseNowMs = 1_700_000_000_000;
		const resetSec = Math.floor(baseNowMs / 1000) + 15 * 60;

		it('includes countdown and token guidance when resetTimestamp is provided', () => {
			const warningMsg = window.rateLimitUtils.buildRateLimitMessage({
				platform: 'GitHub',
				resetTimestamp: resetSec,
				variant: 'warning',
				nowMs: baseNowMs,
			});
			expect(warningMsg).toContain('Some data may be missing due to GitHub rate limit.');
			expect(warningMsg).toContain('Quota resets in 15 minutes');
			expect(warningMsg).toContain('add or check your GitHub token in settings');

			const errorMsg = window.rateLimitUtils.buildRateLimitMessage({
				platform: 'Codeberg',
				resetTimestamp: resetSec,
				variant: 'error',
				nowMs: baseNowMs,
			});
			expect(errorMsg).toContain('Codeberg API rate limit exceeded.');
			expect(errorMsg).toContain('Quota resets in 15 minutes');
			expect(errorMsg).toContain('Codeberg token');
		});

		it('falls back to standard message when resetTimestamp is absent', () => {
			const warningMsg = window.rateLimitUtils.buildRateLimitMessage({
				platform: 'GitLab',
				resetTimestamp: null,
				variant: 'warning',
				nowMs: baseNowMs,
			});
			expect(warningMsg).toBe(
				'Some data may be missing due to GitLab rate limit. Please add or check your GitLab token in settings.',
			);

			const errorMsg = window.rateLimitUtils.buildRateLimitMessage({
				platform: 'GitHub',
				resetTimestamp: null,
				variant: 'error',
				nowMs: baseNowMs,
			});
			expect(errorMsg).toBe(
				'GitHub API rate limit exceeded. Please try again later or add/check your GitHub token in the Scrum Helper settings.',
			);
		});
	});

	describe('platform helper integration', () => {
		it('surfaces RateLimit-Reset countdown for GitLab HTTP 429 responses', async () => {
			const futureReset = Math.floor(Date.now() / 1000) + 12 * 60;
			const warnSpy = vi.fn();
			window.showRateLimitWarning = warnSpy;
			const originalFetch = global.fetch;
			global.fetch = vi.fn().mockResolvedValue({
				ok: false,
				status: 429,
				statusText: 'Too Many Requests',
				headers: new Headers({ 'RateLimit-Reset': String(futureReset) }),
			});

			try {
				const gitlab = new GitLabHelper();
				await expect(gitlab.fetchGitLabData('alice', '2026-01-01', '2026-01-02')).rejects.toThrow(
					/GitLab API rate limit exceeded\. Quota resets in \d+ minutes/,
				);
				expect(warnSpy).toHaveBeenCalledWith(futureReset, 'GitLab');
			} finally {
				global.fetch = originalFetch;
				delete window.showRateLimitWarning;
			}
		});

		it('surfaces X-RateLimit-Reset countdown for Codeberg HTTP 429 responses', async () => {
			const futureReset = Math.floor(Date.now() / 1000) + 8 * 60;
			const warnSpy = vi.fn();
			window.showRateLimitWarning = warnSpy;
			const originalFetch = global.fetch;
			global.fetch = vi.fn().mockResolvedValue({
				ok: false,
				status: 429,
				statusText: 'Too Many Requests',
				headers: new Headers({ 'X-RateLimit-Reset': String(futureReset) }),
			});

			try {
				const codeberg = new CodebergHelper();
				await expect(codeberg.fetchCodebergData('bob', '2026-01-01', '2026-01-02')).rejects.toThrow(
					/Codeberg API rate limit exceeded\. Quota resets in \d+ minutes/,
				);
				expect(warnSpy).toHaveBeenCalledWith(futureReset, 'Codeberg');
			} finally {
				global.fetch = originalFetch;
				delete window.showRateLimitWarning;
			}
		});
	});
});
