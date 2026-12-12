import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import '../src/scripts/scrumHelper.js';
import '../src/scripts/main.js';

describe('scrumDateUtils.formatLocalDate (shared helper)', () => {
	it('formats a date as YYYY-MM-DD', () => {
		expect(window.scrumDateUtils.formatLocalDate(new Date(2026, 7, 24))).toBe('2026-08-24');
	});

	it('zero-pads single-digit months and days', () => {
		expect(window.scrumDateUtils.formatLocalDate(new Date(2026, 0, 5))).toBe('2026-01-05');
	});

	it('handles leap day and year boundaries', () => {
		expect(window.scrumDateUtils.formatLocalDate(new Date(2024, 1, 29))).toBe('2024-02-29');
		expect(window.scrumDateUtils.formatLocalDate(new Date(2025, 11, 31))).toBe('2025-12-31');
		expect(window.scrumDateUtils.formatLocalDate(new Date(2026, 0, 1))).toBe('2026-01-01');
	});

	it('uses local calendar fields, not UTC', () => {
		// Force a non-UTC timezone so local and UTC calendar fields actually
		// differ; in UTC this case could not tell the two apart.
		const originalTz = process.env.TZ;
		process.env.TZ = 'America/New_York';
		try {
			// 23:30 on 15 June in New York (EDT, UTC-4) is 03:30 UTC on 16 June.
			const date = new Date(2026, 5, 15, 23, 30);
			expect(date.getUTCDate()).toBe(16);
			expect(window.scrumDateUtils.formatLocalDate(date)).toBe('2026-06-15');
			// The same instant built from UTC fields is still 15 June locally.
			expect(window.scrumDateUtils.formatLocalDate(new Date(Date.UTC(2026, 5, 16, 2, 30)))).toBe('2026-06-15');
		} finally {
			if (originalTz === undefined) {
				delete process.env.TZ;
			} else {
				process.env.TZ = originalTz;
			}
		}
	});

	it('is the implementation behind scrumDateRangeUtils.formatLocalDate', () => {
		const date = new Date(2026, 3, 9);
		// A sentinel return value proves delegation: an independent copy of
		// the formatting logic would return '2026-04-09', not the sentinel.
		const spy = vi.spyOn(window.scrumDateUtils, 'formatLocalDate').mockReturnValue('delegated-result');
		try {
			expect(window.scrumDateRangeUtils.formatLocalDate(date)).toBe('delegated-result');
			expect(spy).toHaveBeenCalledTimes(1);
			expect(spy).toHaveBeenCalledWith(date);
		} finally {
			spy.mockRestore();
		}
		expect(window.scrumDateRangeUtils.formatLocalDate(date)).toBe('2026-04-09');
	});
});

describe('scrumDateRangeUtils', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 7, 25, 12, 0, 0));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('should formatLocalDate correctly', () => {
		const date = new Date(2026, 7, 24); // August 24, 2026 (0-indexed month)
		const formatted = window.scrumDateRangeUtils.formatLocalDate(date);
		expect(formatted).toBe('2026-08-24');
	});

	it('should calculate today, yesterday and week ago string formats', () => {
		const today = window.scrumDateRangeUtils.getLocalTodayString();
		expect(today).toBe('2026-08-25');

		const yesterday = window.scrumDateRangeUtils.getLocalYesterdayString();
		expect(yesterday).toBe('2026-08-24');

		const weekAgo = window.scrumDateRangeUtils.getLocalWeekAgoString();
		expect(weekAgo).toBe('2026-08-18');
	});

	describe('normalizeAndSync', () => {
		let startInput;
		let endInput;

		beforeEach(() => {
			startInput = document.createElement('input');
			endInput = document.createElement('input');
		});

		it('should do nothing if inputs are valid and in the past', () => {
			startInput.value = '2026-08-01';
			endInput.value = '2026-08-10';

			const didChange = window.scrumDateRangeUtils.normalizeAndSync(startInput, endInput);
			expect(didChange).toBe(false);
			expect(startInput.value).toBe('2026-08-01');
			expect(endInput.value).toBe('2026-08-10');
		});

		it('should reset end date if starting date is after ending date', () => {
			startInput.value = '2026-08-20';
			endInput.value = '2026-08-10';

			const didChange = window.scrumDateRangeUtils.normalizeAndSync(startInput, endInput);
			expect(didChange).toBe(true);
			expect(startInput.value).toBe('2026-08-20');
			expect(endInput.value).toBe('');
		});

		it('should cap dates to today if they are in the future', () => {
			const today = window.scrumDateRangeUtils.getLocalTodayString();
			startInput.value = '2050-01-01';
			endInput.value = '2050-01-02';

			const didChange = window.scrumDateRangeUtils.normalizeAndSync(startInput, endInput);
			expect(didChange).toBe(true);
			expect(startInput.value).toBe(today);
			expect(endInput.value).toBe(today);
		});
	});
});
