import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const platformScriptSource = readFileSync(resolve('src/scripts/platform.js'), 'utf8');
const enMessages = JSON.parse(readFileSync(resolve('src/_locales/en/messages.json'), 'utf8'));

function loadTauriPlatform({ status = 200, responseText = JSON.stringify(enMessages), throwOnSend = false } = {}) {
	delete globalThis.chrome;
	delete globalThis.browser;
	delete window.chrome;
	delete window.browser;
	window.isTauri = false;

	const MockXHR = vi.fn(function () {
		this.status = status;
		this.responseText = responseText;
		this.open = vi.fn();
		this.send = vi.fn(() => {
			if (throwOnSend) {
				throw new Error('Network failure');
			}
		});
	});

	globalThis.XMLHttpRequest = MockXHR;
	window.XMLHttpRequest = MockXHR;

	new Function(platformScriptSource)();
	return { MockXHR, i18n: window.chrome.i18n };
}

describe('Tauri platform.js chrome.i18n.getMessage polyfill', () => {
	let originalChrome;
	let originalBrowser;
	let originalIsTauri;
	let originalXHR;
	let errorListeners;

	beforeEach(() => {
		originalChrome = globalThis.chrome;
		originalBrowser = globalThis.browser;
		originalIsTauri = window.isTauri;
		originalXHR = globalThis.XMLHttpRequest;
		errorListeners = [];

		const origAddEventListener = window.addEventListener.bind(window);
		vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
			if (type === 'error') {
				errorListeners.push(listener);
			}
			return origAddEventListener(type, listener, options);
		});
	});

	afterEach(() => {
		for (const listener of errorListeners) {
			window.removeEventListener('error', listener);
		}
		vi.restoreAllMocks();
		globalThis.chrome = originalChrome;
		globalThis.browser = originalBrowser;
		window.isTauri = originalIsTauri;
		globalThis.XMLHttpRequest = originalXHR;
		window.XMLHttpRequest = originalXHR;
	});

	it('initializes window.chrome.i18n and window.browser.i18n in Tauri mode', () => {
		const { i18n } = loadTauriPlatform();
		expect(window.isTauri).toBe(true);
		expect(window.browser.i18n).toBe(i18n);
	});

	it('returns empty string for missing locale data, missing keys, or invalid message entries', () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { i18n: failedI18n } = loadTauriPlatform({ status: 404, responseText: '' });
		expect(failedI18n.getMessage('appName')).toBe('');

		const { i18n: thrownI18n } = loadTauriPlatform({ throwOnSend: true });
		expect(thrownI18n.getMessage('appName')).toBe('');

		const { i18n } = loadTauriPlatform({
			responseText: JSON.stringify({
				valid: { message: 'Hello' },
				noMessage: { description: 'missing message field' },
				nonString: { message: 123 },
			}),
		});
		expect(i18n.getMessage('unknownKey')).toBe('');
		expect(i18n.getMessage('noMessage')).toBe('');
		expect(i18n.getMessage('nonString')).toBe('');
		expect(i18n.getMessage('valid')).toBe('Hello');
	});

	it('inserts substitution values containing $, $&, $`, $\', $1, $$, etc. verbatim', () => {
		const { i18n } = loadTauriPlatform({
			responseText: JSON.stringify({
				single: { message: 'User "$1" not found.' },
				double: { message: 'First: $1, Second: $2' },
				repeated: { message: '$1 == $1' },
				adjacent: { message: '$1$2' },
			}),
		});

		expect(i18n.getMessage('single', ['a$&b'])).toBe('User "a$&b" not found.');
		expect(i18n.getMessage('single', ['a$`b'])).toBe('User "a$`b" not found.');
		expect(i18n.getMessage('single', ["a$'b"])).toBe('User "a$\'b" not found.');
		expect(i18n.getMessage('single', ['$& $` $\' $+ $_ $0 $1 $$'])).toBe(
			'User "$& $` $\' $+ $_ $0 $1 $$" not found.'
		);
		expect(i18n.getMessage('repeated', ['$&'])).toBe('$& == $&');
		// Single-pass prevents $2 in first substitution from being replaced by second substitution
		expect(i18n.getMessage('double', ['$2', 'second'])).toBe('First: $2, Second: second');
		expect(i18n.getMessage('double', ['$$', '$1'])).toBe('First: $$, Second: $1');
		expect(i18n.getMessage('adjacent', ['$2', 'x'])).toBe('$2x');
	});

	it('does not match $1..$9 against multi-digit tokens like $10 or $11', () => {
		const { i18n } = loadTauriPlatform({
			responseText: JSON.stringify({
				multiDigit: { message: 'Total $10, $11, $19, and $1/$2' },
				allNine: { message: '$1 $2 $3 $4 $5 $6 $7 $8 $9 $10' },
				zeroPlaceholder: { message: 'Code $0 for $1' },
			}),
		});

		expect(i18n.getMessage('multiDigit', ['A', 'B'])).toBe('Total $10, $11, $19, and A/B');
		expect(i18n.getMessage('allNine', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])).toBe(
			'1 2 3 4 5 6 7 8 9 $10'
		);
		expect(i18n.getMessage('zeroPlaceholder', ['alice'])).toBe('Code $0 for alice');
	});

	it('unescapes Chrome i18n $$ to a literal $ without treating $$1 as a placeholder', () => {
		const { i18n } = loadTauriPlatform({
			responseText: JSON.stringify({
				escapedOnly: { message: 'Price is $$100 and $$$$' },
				escapedBeforePlaceholder: { message: 'Cost: $$1 vs $$$1' },
				escapedBeforeMultiDigit: { message: 'Amount: $$10' },
				trailingAndNamedDollar: { message: 'Total 50$$ and $foo and $' },
			}),
		});

		expect(i18n.getMessage('escapedOnly')).toBe('Price is $100 and $$');
		expect(i18n.getMessage('escapedOnly', ['ignored'])).toBe('Price is $100 and $$');
		expect(i18n.getMessage('escapedBeforePlaceholder', ['42'])).toBe('Cost: $1 vs $42');
		expect(i18n.getMessage('escapedBeforeMultiDigit', ['42'])).toBe('Amount: $10');
		expect(i18n.getMessage('trailingAndNamedDollar', ['99'])).toBe('Total 50$ and $foo and $');
	});

	it('handles non-array substitutions, falsy values (0, ""), and missing/nullish slots', () => {
		const { i18n } = loadTauriPlatform({
			responseText: JSON.stringify({
				one: { message: '$1 repositories selected' },
				two: { message: 'Error: $1 $2' },
			}),
		});

		expect(i18n.getMessage('one', 'alice$&')).toBe('alice$& repositories selected');
		expect(i18n.getMessage('one', 0)).toBe('0 repositories selected');
		expect(i18n.getMessage('one', '')).toBe(' repositories selected');
		expect(i18n.getMessage('one', [0])).toBe('0 repositories selected');
		expect(i18n.getMessage('two', [404, ''])).toBe('Error: 404 ');
		expect(i18n.getMessage('two', [404, undefined])).toBe('Error: 404 $2');
		expect(i18n.getMessage('two', [404, null])).toBe('Error: 404 ');
		expect(i18n.getMessage('two', [404])).toBe('Error: 404 $2');
		expect(i18n.getMessage('two')).toBe('Error: $1 $2');
	});

	it('works accurately against real en/messages.json keys', () => {
		const { i18n } = loadTauriPlatform();

		expect(i18n.getMessage('githubUserNotFoundError', ['user$&name'])).toBe('GitHub user "user$&name" not found.');
		expect(i18n.getMessage('gitlabUserNotFoundError', ["user$'name"])).toBe('GitLab user "user$\'name" not found.');
		expect(i18n.getMessage('codebergUserNotFoundError', ['user$`name'])).toBe(
			'Codeberg user "user$`name" not found.'
		);
		expect(i18n.getMessage('smtpPartialSuccess', [2, 3, 'a$&b@example.com'])).toBe(
			'Sent to 2/3; failed: a$&b@example.com'
		);
		expect(i18n.getMessage('repoCount', [0])).toBe('0 repositories selected');
		expect(i18n.getMessage('githubUserValidationError', [403, 'Forbidden $1'])).toBe(
			'Error validating GitHub user: 403 Forbidden $1'
		);
	});
});
