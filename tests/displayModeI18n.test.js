import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import DOMPurify from '../src/libs/purify.min.js';

const srcDir = path.resolve(__dirname, '../src');
const localesDir = path.join(srcDir, '_locales');
const locales = readdirSync(localesDir);
const popupHtml = readFileSync(path.join(srcDir, 'popup.html'), 'utf8');
const scriptTag = /<script[^>]*src="([^"]+)"[^>]*><\/script>/g;
const popupBody = popupHtml.match(/<body[^>]*>([\s\S]*)<\/body>/)[1].replace(scriptTag, '');

function loadMessages(locale) {
	return JSON.parse(readFileSync(path.join(localesDir, locale, 'messages.json'), 'utf8'));
}

async function openPopup(locale) {
	const messages = loadMessages(locale);
	vi.spyOn(chrome.i18n, 'getMessage').mockImplementation((key, substitutions = []) =>
		(messages[key]?.message ?? '').replace(/\$(\d)/g, (_, index) => substitutions[index - 1] ?? ''),
	);
	document.body.innerHTML = popupBody;
	document.dispatchEvent(new Event('DOMContentLoaded'));
	// The popup attaches its listeners after reading the saved settings.
	await new Promise((resolve) => setTimeout(resolve));
	return messages;
}

describe('Display mode translations', () => {
	beforeAll(() => {
		// The popup scripts have no exports and share one scope, so evaluate them together in page order.
		const scripts = [...popupHtml.matchAll(scriptTag)].map((match) => match[1]).filter((src) => src.startsWith('scripts/'));
		new Function(scripts.map((src) => readFileSync(path.join(srcDir, src), 'utf8')).join('\n'))();
		globalThis.DOMPurify = DOMPurify;
	});

	afterAll(() => {
		delete globalThis.DOMPurify;
	});

	afterEach(() => {
		vi.restoreAllMocks();
		document.body.innerHTML = '';
	});

	it.each(locales)('translates the options and the notice in %s', async (locale) => {
		const messages = await openPopup(locale);
		const select = document.getElementById('displayModeSelect');
		const labels = {
			sidePanel: messages.displayModeSidePanel?.message,
			popup: messages.displayModePopup?.message,
		};

		for (const [mode, label] of Object.entries(labels)) {
			expect(label).toBeTruthy();
			expect(select.querySelector(`option[value="${mode}"]`).textContent).toBe(label);

			select.value = mode;
			select.dispatchEvent(new Event('change'));
			expect(document.getElementById('displayModeNoticeText').textContent).toBe(
				messages.displayModeNotice.message.replace('$1', label),
			);
		}
	});
});
