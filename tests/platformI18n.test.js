import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// These tests exercise the Tauri i18n mock in src/scripts/platform.js.
// The mock only runs in the non-extension (Tauri) code path, so the test
// removes the extension globals, stubs the synchronous XHR that loads the
// locale file, then imports the script so its IIFE builds window.chrome.i18n.

const TEST_MESSAGES = {
	greeting: { message: 'Hello $1, you have $2 messages' },
	single: { message: 'Value: $1' },
	escaped: { message: 'Cost is $$5' },
};

function installXhrStub(messages) {
	class FakeXMLHttpRequest {
		open() {}
		send() {
			this.status = 200;
			this.responseText = JSON.stringify(messages);
		}
	}
	vi.stubGlobal('XMLHttpRequest', FakeXMLHttpRequest);
}

async function loadPlatform() {
	vi.resetModules();
	// Force the Tauri branch: no extension runtime present.
	vi.stubGlobal('chrome', undefined);
	vi.stubGlobal('browser', undefined);
	installXhrStub(TEST_MESSAGES);
	await import('../src/scripts/platform.js');
	return window.chrome.i18n;
}

describe('platform.js Tauri i18n getMessage', () => {
	beforeEach(() => {
		document.body.innerHTML = '';
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('substitutes positional placeholders', async () => {
		const i18n = await loadPlatform();
		expect(i18n.getMessage('greeting', ['Alice', '3'])).toBe('Hello Alice, you have 3 messages');
	});

	it('accepts a single non-array substitution', async () => {
		const i18n = await loadPlatform();
		expect(i18n.getMessage('single', 'hi')).toBe('Value: hi');
	});

	it('inserts substitution values containing "$" literally (regression)', async () => {
		const i18n = await loadPlatform();
		// A "$" in the value must not be treated as a String.replace special pattern.
		expect(i18n.getMessage('single', ['a$b'])).toBe('Value: a$b');
		expect(i18n.getMessage('single', ['$&'])).toBe('Value: $&');
	});

	it('does not recursively substitute "$1" that appears inside a value (regression)', async () => {
		const i18n = await loadPlatform();
		expect(i18n.getMessage('single', ['x$1y'])).toBe('Value: x$1y');
	});

	it('leaves placeholders without a matching substitution untouched', async () => {
		const i18n = await loadPlatform();
		expect(i18n.getMessage('greeting', ['Alice'])).toBe('Hello Alice, you have $2 messages');
	});

	it('unescapes "$$" to a literal "$"', async () => {
		const i18n = await loadPlatform();
		expect(i18n.getMessage('escaped')).toBe('Cost is $5');
		expect(i18n.getMessage('escaped', [])).toBe('Cost is $5');
	});

	it('returns an empty string for unknown keys', async () => {
		const i18n = await loadPlatform();
		expect(i18n.getMessage('does-not-exist', ['x'])).toBe('');
	});
});
