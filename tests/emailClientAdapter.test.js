import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import '../src/scripts/emailClientAdapter.js';

function detectClientFor(hostname) {
	window.happyDOM.setURL(`https://${hostname}/`);
	return window.emailClientAdapter.detectClient();
}

const cases = [
	['gmail', ['mail.google.com'], ['google.com', 'mail.google.org', 'fake-mail.google.com.attacker.com']],
	['google-groups', ['groups.google.com'], ['google.com', 'groups.google.org']],
	[
		'outlook',
		[
			'outlook.com',
			'sub.outlook.com',
			'portal.office.com',
			'admin.office365.com',
			'outlook.live.com',
			'outlook.cloud.microsoft',
		],
		['fakeoutlook.com', 'office.org', 'microsoft.com', 'eviloutlook.live.com', 'eviloutlook.cloud.microsoft'],
	],
	['yahoo', ['mail.yahoo.com'], ['yahoo.com', 'news.yahoo.com']],
];

describe('EmailClientAdapter detectClient', () => {
	let originalURL;

	beforeAll(() => {
		originalURL = window.location.href;
	});

	afterEach(() => {
		window.happyDOM.setURL(originalURL);
	});

	describe.each(cases)('%s', (id, valid, invalid) => {
		it.each(valid)(`should detect ${id} on %s`, (hostname) => {
			expect(detectClientFor(hostname)).toBe(id);
		});

		it.each(invalid)(`should not detect ${id} on %s`, (hostname) => {
			expect(detectClientFor(hostname)).not.toBe(id);
		});
	});

	it('should return null for an unsupported hostname', () => {
		expect(detectClientFor('example.com')).toBeNull();
	});
});

describe('Yahoo Mail report insertion', () => {
	const originalURL = window.location.href;

	afterEach(() => {
		window.getSelection().removeAllRanges();
		document.body.replaceChildren();
		window.happyDOM.setURL(originalURL);
		vi.unstubAllGlobals();
	});

	function createYahooEditor(draft) {
		window.happyDOM.setURL('https://mail.yahoo.com/');
		vi.stubGlobal('sanitizeHtml', (html) => html);
		const editor = document.createElement('div');
		editor.contentEditable = 'true';
		editor.textContent = draft;
		document.body.append(editor);
		return editor;
	}

	it.each([true, false])('leaves the caret after the report (caret inside draft: %s)', (insideDraft) => {
		const editor = createYahooEditor('Existing draft.');
		const selection = window.getSelection();
		if (insideDraft) selection.collapse(editor.firstChild, 'Existing '.length);

		expect(window.emailClientAdapter.injectContent(editor, '<b>Report</b>', 'input')).toBe(true);
		expect(editor.textContent).toBe(insideDraft ? 'Existing Reportdraft.' : 'ReportExisting draft.');
		expect(selection.isCollapsed).toBe(true);
		expect(selection.anchorNode).toBe(editor);
		expect(editor.childNodes[selection.anchorOffset - 1]).toBe(editor.querySelector('b'));
	});

	it.each([
		['an existing draft', 'Existing draft.'],
		['an empty editor', ''],
	])('places the caret before the separators when prepending two paragraphs to %s', (_, draft) => {
		const editor = createYahooEditor(draft);
		const selection = window.getSelection();
		selection.removeAllRanges();
		const report = '<p>Line 1</p><p>Line 2</p>';

		expect(window.emailClientAdapter.injectContent(editor, report, 'input')).toBe(true);
		expect(editor.innerHTML).toBe(report + '<br><br>' + draft);
		expect(selection.isCollapsed).toBe(true);
		expect(selection.anchorNode).toBe(editor);
		expect(selection.anchorOffset).toBe(2);
	});
});
