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
});
