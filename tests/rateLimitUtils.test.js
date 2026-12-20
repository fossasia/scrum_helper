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
			it.each([
			'Wed, 01 Jan 2025 00:00:00 GMT',
			'Wednesday, 01-Jan-25 00:00:00 GMT',
			'Wed Jan  1 00:00:00 2025',
		])('extracts HTTP-date Retry-After format %s for HTTP 429', (retryAfter) => {
			const nowMs = Date.UTC(2024, 11, 31);
			const res = {
				ok: false,
				status: 429,
				headers: new Headers({ 'Retry-After': retryAfter }),
			};

			expect(window.rateLimitUtils.extractRateLimitReset(res, nowMs)).toBe(1735689600);
		});

		it.each([
			'Wed, 01 Jan 2025 00:00:00 GMT',
			'Wednesday, 01-Jan-25 00:00:00 GMT',
			'Wed Jan  1 00:00:00 2025',
		])('recognizes HTTP 403 secondary rate limits with HTTP-date %s', (retryAfter) => {
			const nowMs = Date.UTC(2024, 11, 31);
			vi.spyOn(Date, 'now').mockReturnValue(nowMs);

			const res = {
				ok: false,
				status: 403,
				headers: new Headers({
					'x-ratelimit-remaining': '100',
					'retry-after': retryAfter,
				}),
			};

			expect(window.rateLimitUtils.isRateLimitResponse(res)).toBe(true);
			expect(window.rateLimitUtils.extractRateLimitReset(res, nowMs)).toBe(1735689600);
		});

		it.each([
			['Friday, 06-Nov-76 08:49:37 GMT', Date.UTC(2076, 10, 6, 8, 49, 37)],
			['Sunday, 06-Nov-77 08:49:37 GMT', Date.UTC(1977, 10, 6, 8, 49, 37)],
			['Friday, 01-Jan-10 00:00:00 GMT', Date.UTC(2010, 0, 1)],
		])('interprets RFC 850 two-digit year in %s', (retryAfter, expectedMs) => {
			const nowMs = Date.UTC(2026, 11, 20);
			const res = {
				headers: new Headers({ 'Retry-After': retryAfter }),
			};

			expect(window.rateLimitUtils.extractRateLimitReset(res, nowMs)).toBe(expectedMs / 1000);
		});

		it('handles RFC 850 years across century boundaries', () => {
			const nowMs = Date.UTC(2080, 0, 1);
			const res = {
				headers: new Headers({
					'Retry-After': 'Wednesday, 01-Jan-02 00:00:00 GMT',
				}),
			};

			expect(window.rateLimitUtils.extractRateLimitReset(res, nowMs)).toBe(Date.UTC(2102, 0, 1) / 1000);
		});

		it('prefers Retry-After for secondary rate limits when remaining quota is non-zero', () => {
			const nowMs = 1_700_000_000_000;
			const nowSec = Math.floor(nowMs / 1000);
			const res = {
				headers: new Headers({
					'x-ratelimit-remaining': '45',
					'x-ratelimit-reset': String(nowSec + 600),
					'Retry-After': '1200',
				}),
			};
			expect(window.rateLimitUtils.extractRateLimitReset(res, nowMs)).toBe(nowSec + 1200);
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

		it('detects HTTP 403 secondary rate limits with Retry-After', () => {
			expect(
				window.rateLimitUtils.isRateLimitResponse({
					ok: false,
					status: 403,
					headers: {
						'x-ratelimit-remaining': '100',
						'retry-after': '60',
					},
				}),
			).toBe(true);
		});

		it('does not classify HTTP 503 with Retry-After as rate limited', () => {
			expect(
				window.rateLimitUtils.isRateLimitResponse({
					ok: false,
					status: 503,
					headers: { 'retry-after': '60' },
				}),
			).toBe(false);
		});

		it.each(['invalid', '-1', '1/2/2026'])(
			'ignores invalid Retry-After header %s in HTTP 403 responses',
			(retryAfter) => {
				expect(
					window.rateLimitUtils.isRateLimitResponse({
						ok: false,
						status: 403,
						headers: {
							'x-ratelimit-remaining': '100',
							'retry-after': retryAfter,
						},
					}),
				).toBe(false);
			},
		);
		it('does not classify HTTP 403 with Retry-After alone as rate limited', () => {
			expect(
				window.rateLimitUtils.isRateLimitResponse({
					ok: false,
					status: 403,
					headers: {
						'retry-after': '60',
					},
				}),
			).toBe(false);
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
	describe('getLatestRateLimitReset', () => {
		const nowMs = 1_700_000_000_000;

		function secondaryLimit(seconds) {
			return {
				ok: false,
				status: 403,
				headers: new Headers({
					'x-ratelimit-remaining': '100',
					'retry-after': String(seconds),
				}),
			};
		}

		it('ignores permission errors when calculating the cooldown', () => {
			const permissionError = {
				ok: false,
				status: 403,
				headers: new Headers({
					'x-ratelimit-remaining': '99',
					'x-ratelimit-reset': '1700003600',
				}),
			};

			expect(
				window.rateLimitUtils.getLatestRateLimitReset(
					[secondaryLimit(60), permissionError],
					null,
					nowMs,
				),
			).toBe(1700000060);
		});

		it('selects the longer cooldown from two rate-limited responses', () => {
			expect(
				window.rateLimitUtils.getLatestRateLimitReset(
					[secondaryLimit(60), secondaryLimit(120)],
					null,
					nowMs,
				),
			).toBe(1700000120);
		});

		it('selects the longer cooldown regardless of response order', () => {
			expect(
				window.rateLimitUtils.getLatestRateLimitReset(
					[secondaryLimit(120), secondaryLimit(60)],
					null,
					nowMs,
				),
			).toBe(1700000120);
		});

		it('preserves a longer existing cooldown', () => {
			expect(
				window.rateLimitUtils.getLatestRateLimitReset(
					[secondaryLimit(60)],
					1700000180,
					nowMs,
				),
			).toBe(1700000180);
		});
	});

	describe('formatRateLimitReset', () => {
		const baseNowMs = 1_700_000_000_000;
		const baseNowSec = Math.floor(baseNowMs / 1000);
		const expectedClock = (tsSec) =>
			new Date(tsSec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

		it('returns empty string for missing or invalid timestamps', () => {
			expect(window.rateLimitUtils.formatRateLimitReset(null, baseNowMs)).toBe('');
			expect(window.rateLimitUtils.formatRateLimitReset(undefined, baseNowMs)).toBe('');
			expect(window.rateLimitUtils.formatRateLimitReset(0, baseNowMs)).toBe('');
			expect(window.rateLimitUtils.formatRateLimitReset(-100, baseNowMs)).toBe('');
			expect(window.rateLimitUtils.formatRateLimitReset('invalid', baseNowMs)).toBe('');
		});

		it('formats past or immediate reset timestamps safely without negative values', () => {
			const target = baseNowSec - 5;
			expect(window.rateLimitUtils.formatRateLimitReset(target, baseNowMs)).toBe(
				`Quota resets shortly (at ${expectedClock(target)})`,
			);
		});

		it('formats sub-minute countdowns', () => {
			const target = baseNowSec + 30;
			expect(window.rateLimitUtils.formatRateLimitReset(target, baseNowMs)).toBe(
				`Quota resets in less than a minute (at ${expectedClock(target)})`,
			);
		});

		it('uses singular minute for 1 minute', () => {
			const target = baseNowSec + 60;
			expect(window.rateLimitUtils.formatRateLimitReset(target, baseNowMs)).toBe(
				`Quota resets in 1 minute (at ${expectedClock(target)})`,
			);
		});

		it('formats multi-minute countdowns', () => {
			const target = baseNowSec + 18 * 60;
			expect(window.rateLimitUtils.formatRateLimitReset(target, baseNowMs)).toBe(
				`Quota resets in 18 minutes (at ${expectedClock(target)})`,
			);
		});

		it('formats exact and mixed hour countdowns', () => {
			const oneHour = baseNowSec + 60 * 60;
			const mixedHours = baseNowSec + 75 * 60;
			expect(window.rateLimitUtils.formatRateLimitReset(oneHour, baseNowMs)).toBe(
				`Quota resets in 1 hour (at ${expectedClock(oneHour)})`,
			);
			expect(window.rateLimitUtils.formatRateLimitReset(mixedHours, baseNowMs)).toBe(
				`Quota resets in 1h 15m (at ${expectedClock(mixedHours)})`,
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

		it('preserves translated i18n messages when resetTimestamp is provided', () => {
			const spy = vi
				.spyOn(chrome.i18n, 'getMessage')
				.mockImplementation((key) =>
					key === 'rateLimitWarningMessage' ? 'Einige Daten fehlen aufgrund des GitHub-Limits.' : key,
				);
			const warningMsg = window.rateLimitUtils.buildRateLimitMessage({
				platform: 'GitHub',
				resetTimestamp: resetSec,
				variant: 'warning',
				nowMs: baseNowMs,
			});
			expect(warningMsg).toContain('Einige Daten fehlen aufgrund des GitHub-Limits.');
			expect(warningMsg).toContain('Quota resets in 15 minutes');
			spy.mockRestore();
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
		it('surfaces exact RateLimit-Reset countdown for GitLab HTTP 429 responses', async () => {
			const nowMs = 1_700_000_000_000;
			vi.spyOn(Date, 'now').mockReturnValue(nowMs);
			const futureReset = Math.floor(nowMs / 1000) + 12 * 60;
			const expectedClock = new Date(futureReset * 1000).toLocaleTimeString([], {
				hour: 'numeric',
				minute: '2-digit',
			});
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
					`Quota resets in 12 minutes (at ${expectedClock})`,
				);
				expect(warnSpy).toHaveBeenCalledWith(futureReset, 'GitLab');
			} finally {
				global.fetch = originalFetch;
				delete window.showRateLimitWarning;
			}
		});

		it('surfaces exact X-RateLimit-Reset countdown for Codeberg HTTP 429 responses', async () => {
			const nowMs = 1_700_000_000_000;
			vi.spyOn(Date, 'now').mockReturnValue(nowMs);
			const futureReset = Math.floor(nowMs / 1000) + 8 * 60;
			const expectedClock = new Date(futureReset * 1000).toLocaleTimeString([], {
				hour: 'numeric',
				minute: '2-digit',
			});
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
					`Quota resets in 8 minutes (at ${expectedClock})`,
				);
				expect(warnSpy).toHaveBeenCalledWith(futureReset, 'Codeberg');
			} finally {
				global.fetch = originalFetch;
				delete window.showRateLimitWarning;
			}
		});
	});
});
