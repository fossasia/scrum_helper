import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import '../src/scripts/scrumHelper.js';

describe('logRedaction', () => {
	it('redacts the platform tokens', () => {
		const items = {
			githubToken: 'ghp_example',
			gitlabToken: 'glpat-example',
			codebergToken: 'codeberg-example',
			githubUsername: 'alice',
		};
		expect(window.logRedaction(items)).toEqual({
			githubToken: '[REDACTED]',
			gitlabToken: '[REDACTED]',
			codebergToken: '[REDACTED]',
			githubUsername: 'alice',
		});
	});

	it('redacts the stored SMTP password', () => {
		const items = { smtpPassword: 'example-password', smtpUsername: 'alice@example.com' };
		expect(window.logRedaction(items)).toEqual({
			smtpPassword: '[REDACTED]',
			smtpUsername: 'alice@example.com',
		});
	});

	it('redacts credentials nested in storage change events', () => {
		// browser.storage.onChanged hands over { oldValue, newValue } pairs.
		const changes = {
			smtpPassword: { oldValue: 'old-password', newValue: 'new-password' },
			githubToken: { oldValue: 'old-token', newValue: 'new-token' },
			startingDate: { oldValue: '2026-12-01', newValue: '2026-12-02' },
		};
		expect(window.logRedaction(changes)).toEqual({
			smtpPassword: '[REDACTED]',
			githubToken: '[REDACTED]',
			startingDate: { oldValue: '2026-12-01', newValue: '2026-12-02' },
		});
	});

	it('redacts credential keys inside nested objects and arrays', () => {
		const items = { settings: [{ apiSecret: 'shh' }, { theme: 'dark' }] };
		expect(window.logRedaction(items)).toEqual({
			settings: [{ apiSecret: '[REDACTED]' }, { theme: 'dark' }],
		});
	});

	it('does not mutate the input', () => {
		const items = { smtpPassword: 'example-password', nested: { githubToken: 'ghp_example' } };
		window.logRedaction(items);
		expect(items).toEqual({ smtpPassword: 'example-password', nested: { githubToken: 'ghp_example' } });
	});

	it('passes through non-object values', () => {
		expect(window.logRedaction(null)).toBeNull();
		expect(window.logRedaction(undefined)).toBeUndefined();
		expect(window.logRedaction('plain')).toBe('plain');
	});

	it('redacts a shared non-cyclic reference at every occurrence', () => {
		const shared = { githubToken: 'ghp_example', theme: 'dark' };
		const items = { first: shared, second: shared, list: [shared] };
		const expected = { githubToken: '[REDACTED]', theme: 'dark' };
		expect(window.logRedaction(items)).toEqual({
			first: expected,
			second: expected,
			list: [expected],
		});
	});

	it('still marks a true cycle as circular', () => {
		const items = { githubUsername: 'alice' };
		items.self = items;
		expect(window.logRedaction(items)).toEqual({ githubUsername: 'alice', self: '[Circular]' });
	});

	it('truncates deeply nested values instead of overflowing the stack', () => {
		let items = { smtpPassword: 'example-password' };
		for (let i = 0; i < 10000; i++) {
			items = { nested: items };
		}
		let result;
		expect(() => {
			result = window.logRedaction(items);
		}).not.toThrow();
		// Walk down to the truncation marker; the walk must terminate.
		let node = result;
		let depth = 0;
		while (node !== null && typeof node === 'object') {
			node = node.nested;
			depth++;
		}
		expect(node).toBe('[Truncated]');
		expect(depth).toBeLessThan(10000);
	});

	it('popup never falls back to logging raw storage values', () => {
		// popup.js is a DOM script that cannot be imported here, so guard the
		// call sites by source: no ternary may log the unredacted value when
		// logRedaction has not loaded, and both logs must be guarded instead.
		const popupSource = readFileSync(resolve('src/scripts/popup.js'), 'utf8');
		expect(popupSource).not.toMatch(/typeof logRedaction === 'function' \? logRedaction\((changes|items)\) : \1/);
		expect(popupSource.match(/if \(typeof logRedaction === 'function'\)/g)).toHaveLength(2);
	});
});
