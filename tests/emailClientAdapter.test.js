import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import DOMPurify from '../src/libs/purify.min.js';
import '../src/scripts/emailClientAdapter.js';
import '../src/scripts/scrumHelper.js';

const loadSanitizeHtml = new Function(`${readFileSync(resolve('src/scripts/domSanitizer.js'), 'utf8')}\nreturn sanitizeHtml;`);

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

describe('EmailClientAdapter isNewConversation', () => {
	let originalURL;

	beforeAll(() => {
		originalURL = window.location.href;
	});

	afterEach(() => {
		window.happyDOM.setURL(originalURL);
		document.body.innerHTML = '';
	});

	it('should return false if client is not detected', () => {
		window.happyDOM.setURL('https://unknown-domain.com/');
		expect(window.emailClientAdapter.isNewConversation()).toBe(false);
	});

	it('should return false if editor elements or subject element cannot be found', () => {
		window.happyDOM.setURL('https://outlook.office.com/');
		expect(window.emailClientAdapter.isNewConversation()).toBe(false);
	});

	describe('Outlook subject prefix handling', () => {
		function setupOutlookDOM(subjectValue) {
			window.happyDOM.setURL('https://outlook.office.com/');
			document.body.innerHTML = `
				<input aria-label="Subject" type="text" />
				<div role="textbox" contenteditable="true" aria-multiline="true"></div>
			`;
			const subjectInput = document.querySelector('input[aria-label="Subject"]');
			subjectInput.value = subjectValue;
			return subjectInput;
		}

		it.each([
			['RE: Daily Scrum Report', 'uppercase Outlook reply prefix'],
			['re: daily standup', 'lowercase reply prefix'],
			['Re: Sprint Planning', 'standard titlecase reply prefix'],
			['rE: Architecture discussion', 'mixed-case reply prefix'],
			['FW: Handover notes', 'uppercase Outlook forward prefix'],
			['Fw: Handover notes', 'titlecase Outlook forward prefix'],
			['fw: handover notes', 'lowercase Outlook forward prefix'],
			['FWD: Project handover', 'uppercase forward prefix'],
			['Fwd: Documentation review', 'titlecase forward prefix'],
			['fwd: doc update', 'lowercase forward prefix'],
			['Re[2]: Multiple replies', 'reply prefix with iteration count'],
			['RE[4]: Repeated replies', 'uppercase reply prefix with iteration count'],
			['  RE: With leading and trailing whitespace  ', 'trimmed reply prefix'],
			['Re : Spaced colon reply', 'optional space before colon'],
		])('should return false (not new conversation) for %s (%s)', (subjectText) => {
			setupOutlookDOM(subjectText);
			expect(window.emailClientAdapter.isNewConversation()).toBe(false);
		});

		it.each([
			['Daily Scrum Report - 2026-11-26', 'new report subject'],
			['Reviewing Q4 deliverables', 'word starting with Re but not reply prefix'],
			['Report for client', 'word starting with Re but not reply prefix'],
			['Rewriting unit tests', 'word starting with Re but not reply prefix'],
			['Forwarding guidelines', 'word starting with Forwarding but not forward prefix'],
			['FWD-Review', 'missing colon separator'],
			['', 'empty subject on new compose'],
		])('should return true (new conversation) for %s (%s)', (subjectText) => {
			setupOutlookDOM(subjectText);
			expect(window.emailClientAdapter.isNewConversation()).toBe(true);
		});
	});

	describe('reply context detection across clients', () => {
		it('should recognize reply in Outlook when [aria-label="Reply"] is present even with custom subject', () => {
			window.happyDOM.setURL('https://outlook.office.com/');
			document.body.innerHTML = `
				<button aria-label="Reply">Reply</button>
				<input aria-label="Subject" type="text" />
				<div role="textbox" contenteditable="true" aria-multiline="true"></div>
			`;
			const subjectInput = document.querySelector('input[aria-label="Subject"]');
			subjectInput.value = 'Clean Thread Subject';
			expect(window.emailClientAdapter.isNewConversation()).toBe(false);
		});

		it('should recognize reply in Gmail when editor is inline outside dialog', () => {
			window.happyDOM.setURL('https://mail.google.com/');
			document.body.innerHTML = `
				<input name="subjectbox" tabindex="1" value="Thread Discussion" />
				<div class="Am Al editable LW-avf" contenteditable="true" role="textbox"></div>
			`;
			expect(document.querySelector('.Am.Al.editable.LW-avf')).not.toBeNull();
			expect(window.emailClientAdapter.isNewConversation()).toBe(false);
		});

		it('should recognize new conversation in Gmail when editor is inside dialog and subject is clean', () => {
			window.happyDOM.setURL('https://mail.google.com/');
			document.body.innerHTML = `
				<div role="dialog">
					<input name="subjectbox" tabindex="1" value="New Topic Discussion" />
					<div class="editable LW-avf Am Al" contenteditable="true" role="textbox"></div>
				</div>
			`;
			expect(window.emailClientAdapter.isNewConversation()).toBe(true);
		});

		it('should classify focused Gmail dialog compose as new conversation even when an inline reply exists earlier in DOM', () => {
			window.happyDOM.setURL('https://mail.google.com/');
			document.body.innerHTML = `
				<input name="subjectbox" tabindex="1" value="Old Thread" />
				<div class="Am Al editable LW-avf" contenteditable="true" role="textbox"></div>
				<div role="dialog">
					<input name="subjectbox" tabindex="1" value="Fresh Topic" />
					<div id="focused-dialog-editor" class="Am Al editable LW-avf" contenteditable="true" role="textbox" tabindex="0"></div>
				</div>
			`;
			const dialogEditor = document.getElementById('focused-dialog-editor');
			dialogEditor.focus();
			expect(document.activeElement).toBe(dialogEditor);
			expect(window.emailClientAdapter.isNewConversation()).toBe(true);
		});

		it('should recognize reply in Yahoo when compose header title indicates reply', () => {
			window.happyDOM.setURL('https://mail.yahoo.com/');
			document.body.innerHTML = `
				<div data-test-id="compose-header-title">Reply to team</div>
				<input id="compose-subject-input" value="Thread Topic" />
				<div id="editor-container"><div contenteditable="true" role="textbox"></div></div>
			`;
			expect(window.emailClientAdapter.isNewConversation()).toBe(false);
		});
	});

	describe('injectIntoEmailEditor reply thread subject preservation', () => {
		let previousDOMPurify;
		let previousSanitizeHtml;

		beforeAll(() => {
			previousDOMPurify = globalThis.DOMPurify;
			previousSanitizeHtml = globalThis.sanitizeHtml;
			globalThis.DOMPurify = DOMPurify;
			globalThis.sanitizeHtml = loadSanitizeHtml();
		});

		afterAll(() => {
			if (previousDOMPurify !== undefined) globalThis.DOMPurify = previousDOMPurify;
			else delete globalThis.DOMPurify;
			if (previousSanitizeHtml !== undefined) globalThis.sanitizeHtml = previousSanitizeHtml;
			else delete globalThis.sanitizeHtml;
		});

		afterEach(() => {
			window.hasInjectedContent = false;
			document.body.innerHTML = '';
		});

		it('should inject report body without overwriting existing subject in reply threads', async () => {
			window.happyDOM.setURL('https://outlook.live.com/');
			document.body.innerHTML = `
				<input aria-label="Subject" type="text" />
				<div role="textbox" contenteditable="true" aria-multiline="true"></div>
			`;
			const subjectInput = document.querySelector('input[aria-label="Subject"]');
			const bodyEditor = document.querySelector('div[role="textbox"][contenteditable="true"]');
			subjectInput.value = 'RE: Existing Sprint Thread';

			const result = await window.injectIntoEmailEditor('<p>Weekly Scrum Report</p>', '[Scrum] - Generated');
			expect(result).toEqual({ success: true });
			expect(subjectInput.value).toBe('RE: Existing Sprint Thread');
			expect(bodyEditor.innerHTML).toContain('Weekly Scrum Report');
		});

		it('should set subject and inject body for a new conversation', async () => {
			window.happyDOM.setURL('https://outlook.live.com/');
			document.body.innerHTML = `
				<input aria-label="Subject" type="text" />
				<div role="textbox" contenteditable="true" aria-multiline="true"></div>
			`;
			const subjectInput = document.querySelector('input[aria-label="Subject"]');
			const bodyEditor = document.querySelector('div[role="textbox"][contenteditable="true"]');
			subjectInput.value = '';

			const result = await window.injectIntoEmailEditor('<p>Weekly Scrum Report</p>', '[Scrum] - Generated');
			expect(result).toEqual({ success: true });
			expect(subjectInput.value).toBe('[Scrum] - Generated');
			expect(bodyEditor.innerHTML).toContain('Weekly Scrum Report');
		});

		it('should inject report when only quoted history contains a previous scrum-helper-report-wrapper', async () => {
			window.happyDOM.setURL('https://outlook.live.com/');
			document.body.innerHTML = `
				<input aria-label="Subject" type="text" />
				<div role="textbox" contenteditable="true" aria-multiline="true">
					<blockquote class="gmail_quote">
						<div class="scrum-helper-report-wrapper">Older quoted report</div>
					</blockquote>
				</div>
			`;
			const subjectInput = document.querySelector('input[aria-label="Subject"]');
			const bodyEditor = document.querySelector('div[role="textbox"][contenteditable="true"]');
			subjectInput.value = 'RE: Weekly Sync';

			expect(window.isReportAlreadyInserted(bodyEditor)).toBe(false);
			const result = await window.injectIntoEmailEditor('<p>New Reply Report</p>', '[Scrum] - Generated');
			expect(result).toEqual({ success: true });
			expect(subjectInput.value).toBe('RE: Weekly Sync');
			expect(bodyEditor.innerHTML).toContain('New Reply Report');
			expect(window.isReportAlreadyInserted(bodyEditor)).toBe(true);
		});

		it('should preserve selected draft text when inserting report at selection', async () => {
			window.happyDOM.setURL('https://outlook.live.com/');
			document.body.innerHTML = `
				<input aria-label="Subject" type="text" />
				<div role="textbox" contenteditable="true" aria-multiline="true">My important draft notes</div>
			`;
			const subjectInput = document.querySelector('input[aria-label="Subject"]');
			const bodyEditor = document.querySelector('div[role="textbox"][contenteditable="true"]');
			subjectInput.value = 'RE: Draft Notes';

			const range = document.createRange();
			range.selectNodeContents(bodyEditor.firstChild);
			const selection = window.getSelection();
			selection.removeAllRanges();
			selection.addRange(range);

			const result = await window.injectIntoEmailEditor('<p>Appended Report</p>', '[Scrum] - Generated');
			expect(result).toEqual({ success: true });
			expect(bodyEditor.textContent).toContain('My important draft notes');
			expect(bodyEditor.innerHTML).toContain('Appended Report');
		});

		it('should scope Outlook reply indicator check to dialog compose when background page has Reply button', () => {
			window.happyDOM.setURL('https://outlook.live.com/');
			document.body.innerHTML = `
				<button aria-label="Reply">Reply</button>
				<div role="dialog">
					<input aria-label="Subject" type="text" />
					<div role="textbox" contenteditable="true" aria-multiline="true"></div>
				</div>
			`;
			const dialogSubject = document.querySelector('div[role="dialog"] input[aria-label="Subject"]');
			dialogSubject.value = 'Brand New Draft';
			expect(window.emailClientAdapter.isNewConversation()).toBe(true);
		});

		it('should wait for subject field before injecting when body mounts before subject', async () => {
			window.happyDOM.setURL('https://outlook.live.com/');
			document.body.innerHTML = `
				<div role="textbox" contenteditable="true" aria-multiline="true"></div>
			`;
			const bodyEditor = document.querySelector('div[role="textbox"][contenteditable="true"]');

			const pendingPromise = window.injectIntoEmailEditor('<p>Delayed Subject Report</p>', '[Scrum] - Fresh');
			setTimeout(() => {
				const subjectInput = document.createElement('input');
				subjectInput.setAttribute('aria-label', 'Subject');
				subjectInput.type = 'text';
				subjectInput.value = '';
				document.body.prepend(subjectInput);
			}, 10);

			const result = await pendingPromise;
			const subjectInput = document.querySelector('input[aria-label="Subject"]');
			expect(result).toEqual({ success: true });
			expect(subjectInput.value).toBe('[Scrum] - Fresh');
			expect(bodyEditor.innerHTML).toContain('Delayed Subject Report');
		});

		it('should ignore sibling quoted reports after Outlook #divRplyFwdMsg and count reports above it', async () => {
			window.happyDOM.setURL('https://outlook.live.com/');
			document.body.innerHTML = `
				<input aria-label="Subject" type="text" />
				<div role="textbox" contenteditable="true" aria-multiline="true">
					<p>Reply notes</p>
					<div id="divRplyFwdMsg">From: Alice</div>
					<div><div class="scrum-helper-report-wrapper">Earlier thread report</div></div>
				</div>
			`;
			const subjectInput = document.querySelector('input[aria-label="Subject"]');
			const bodyEditor = document.querySelector('div[role="textbox"][contenteditable="true"]');
			subjectInput.value = 'RE: Outlook Thread';

			expect(window.isReportAlreadyInserted(bodyEditor)).toBe(false);
			const firstResult = await window.injectIntoEmailEditor('<p>Current Outlook Reply</p>', '[Scrum] - Generated');
			expect(firstResult).toEqual({ success: true });
			expect(bodyEditor.innerHTML).toContain('Current Outlook Reply');
			expect(window.isReportAlreadyInserted(bodyEditor)).toBe(true);

			const secondResult = await window.injectIntoEmailEditor('<p>Duplicate Attempt</p>', '[Scrum] - Generated');
			expect(secondResult).toEqual({ success: true, alreadyInserted: true });
			expect(bodyEditor.innerHTML).not.toContain('Duplicate Attempt');
		});

		it('should move Gmail caret out of quoted history before inserting so repeat calls do not duplicate', async () => {
			window.happyDOM.setURL('https://mail.google.com/');
			document.body.innerHTML = `
				<input name="subjectbox" tabindex="1" value="Re: Gmail Thread" />
				<div class="Am Al editable LW-avf" contenteditable="true" role="textbox">
					<p>Draft intro</p>
					<div class="gmail_quote"><span id="quoted-caret">Quoted text</span></div>
				</div>
			`;
			const bodyEditor = document.querySelector('.Am.Al.editable.LW-avf');
			const quotedSpan = document.getElementById('quoted-caret');

			const range = document.createRange();
			range.setStart(quotedSpan.firstChild, 0);
			range.collapse(true);
			const selection = window.getSelection();
			selection.removeAllRanges();
			selection.addRange(range);

			const firstResult = await window.injectIntoEmailEditor('<p>Gmail Reply Report</p>', '[Scrum] - Generated');
			expect(firstResult).toEqual({ success: true });
			const activeWrapper = bodyEditor.querySelector('.scrum-helper-report-wrapper');
			expect(activeWrapper).not.toBeNull();
			expect(activeWrapper.closest('.gmail_quote')).toBeNull();
			expect(window.isReportAlreadyInserted(bodyEditor)).toBe(true);

			const secondResult = await window.injectIntoEmailEditor('<p>Duplicate Gmail Attempt</p>', '[Scrum] - Generated');
			expect(secondResult).toEqual({ success: true, alreadyInserted: true });
			expect(bodyEditor.innerHTML).not.toContain('Duplicate Gmail Attempt');
		});

		it('should move Outlook caret at editor end after #divRplyFwdMsg before the divider so repeat calls do not duplicate', async () => {
			window.happyDOM.setURL('https://outlook.live.com/');
			document.body.innerHTML = `
				<input aria-label="Subject" type="text" />
				<div role="textbox" contenteditable="true" aria-multiline="true">
					<p>Reply top</p>
					<div id="divRplyFwdMsg">From: Alice</div>
					<div>Quoted history</div>
				</div>
			`;
			const subjectInput = document.querySelector('input[aria-label="Subject"]');
			const bodyEditor = document.querySelector('div[role="textbox"][contenteditable="true"]');
			subjectInput.value = 'RE: Outlook End Caret';

			const range = document.createRange();
			range.setStart(bodyEditor, bodyEditor.childNodes.length);
			range.collapse(true);
			const selection = window.getSelection();
			selection.removeAllRanges();
			selection.addRange(range);

			const firstResult = await window.injectIntoEmailEditor('<p>Moved Before Divider</p>', '[Scrum] - Generated');
			expect(firstResult).toEqual({ success: true });
			expect(window.isReportAlreadyInserted(bodyEditor)).toBe(true);
			const inserted = bodyEditor.querySelector('.scrum-helper-report-wrapper');
			const divider = document.getElementById('divRplyFwdMsg');
			expect(divider.compareDocumentPosition(inserted) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();

			const secondResult = await window.injectIntoEmailEditor('<p>Duplicate End Attempt</p>', '[Scrum] - Generated');
			expect(secondResult).toEqual({ success: true, alreadyInserted: true });
			expect(bodyEditor.innerHTML).not.toContain('Duplicate End Attempt');
		});

		it('should move Outlook caret at editor end outside an enclosing blockquote wrapping #divRplyFwdMsg', async () => {
			window.happyDOM.setURL('https://outlook.live.com/');
			document.body.innerHTML = `
				<input aria-label="Subject" type="text" />
				<div role="textbox" contenteditable="true" aria-multiline="true">
					<p>Reply top</p>
					<blockquote>
						<div id="divRplyFwdMsg">From: Alice</div>
						<div>Quoted history</div>
					</blockquote>
				</div>
			`;
			const subjectInput = document.querySelector('input[aria-label="Subject"]');
			const bodyEditor = document.querySelector('div[role="textbox"][contenteditable="true"]');
			subjectInput.value = 'RE: Outlook Blockquote Divider';

			const range = document.createRange();
			range.setStart(bodyEditor, bodyEditor.childNodes.length);
			range.collapse(true);
			const selection = window.getSelection();
			selection.removeAllRanges();
			selection.addRange(range);

			const firstResult = await window.injectIntoEmailEditor('<p>Outside Enclosing Blockquote</p>', '[Scrum] - Generated');
			expect(firstResult).toEqual({ success: true });
			const inserted = bodyEditor.querySelector('.scrum-helper-report-wrapper');
			expect(inserted).not.toBeNull();
			expect(inserted.closest('blockquote')).toBeNull();
			expect(window.isReportAlreadyInserted(bodyEditor)).toBe(true);

			const secondResult = await window.injectIntoEmailEditor('<p>Duplicate Enclosing Attempt</p>', '[Scrum] - Generated');
			expect(secondResult).toEqual({ success: true, alreadyInserted: true });
			expect(bodyEditor.innerHTML).not.toContain('Duplicate Enclosing Attempt');
		});
	});
});
