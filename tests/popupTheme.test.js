import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DOMPurify from '../src/libs/purify.min.js';

const popupHtml = readFileSync('src/popup.html', 'utf8').match(/<body[\s\S]*?(?=<script)/)[0];

async function openPopup({ theme, systemDark = false } = {}) {
	vi.resetModules();
	vi.stubGlobal('document', new DOMParser().parseFromString(popupHtml, 'text/html'));
	vi.stubGlobal('DOMPurify', DOMPurify);
	await import('../src/scripts/domSanitizer.js');
	vi.stubGlobal('lastPlatform', '');
	vi.stubGlobal('checkTokenForNextPlans', vi.fn());
	vi.stubGlobal('scrumDateUtils', { formatLocalDate: () => '2026-01-01' });
	vi.stubGlobal('scrumDateRangeUtils', { normalizeDateRangeValues: () => false });
	const scheme = Object.assign(new EventTarget(), { matches: systemDark });
	vi.spyOn(window, 'matchMedia').mockReturnValue(scheme);
	browser.storage.local.get.mockImplementation(async (key) => (key === 'theme' ? { theme: await theme } : {}));
	await import('../src/scripts/popup.js');
	document.dispatchEvent(new Event('DOMContentLoaded'));
	await new Promise((resolve) => setTimeout(resolve, 0));

	const select = document.getElementById('themeSelect');
	return {
		select,
		choose(value) {
			select.value = value;
			select.dispatchEvent(new Event('change'));
		},
		setSystemDark(matches) {
			scheme.matches = matches;
			scheme.dispatchEvent(new Event('change'));
		},
	};
}

function expectDark(isDark) {
	expect(document.body.classList.contains('dark-mode')).toBe(isDark);
	expect(document.getElementById('settingsIcon').getAttribute('src')).toBe(
		isDark ? 'icons/settings-night.png' : 'icons/settings-light.png',
	);
}

describe('Popup theme', () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		vi.clearAllMocks();
		browser.storage.local.get.mockResolvedValue({});
	});

	it('localizes the theme choices without changing the stored values', async () => {
		const messages = JSON.parse(readFileSync('src/_locales/fr/messages.json', 'utf8'));
		vi.stubGlobal('browser', { ...browser, i18n: { getMessage: (key) => messages[key]?.message ?? '' } });
		const { select, choose } = await openPopup({ theme: 'dark' });
		expect(document.querySelector('label[for="themeSelect"]').textContent).toBe(messages.themeLabel.message);
		expect(Array.from(select.options, (option) => [option.value, option.textContent])).toEqual([
			['system', messages.themeSystem.message],
			['light', messages.themeLight.message],
			['dark', messages.themeDark.message],
		]);
		expect(select.value).toBe('dark');
		choose('light');
		expect(browser.storage.local.set).toHaveBeenCalledWith({ theme: 'light' });
	});

	it('follows the system by default and resumes following it after a manual choice', async () => {
		const { select, choose, setSystemDark } = await openPopup({ systemDark: true });
		expect(select.value).toBe('system');
		expectDark(true);
		setSystemDark(false);
		expectDark(false);

		choose('dark');
		expectDark(true);
		expect(browser.storage.local.set).toHaveBeenCalledWith({ theme: 'dark' });
		choose('light');
		expectDark(false);
		expect(browser.storage.local.set).toHaveBeenCalledWith({ theme: 'light' });
		setSystemDark(true);
		expectDark(false);

		choose('system');
		expectDark(true);
		expect(browser.storage.local.set).toHaveBeenCalledWith({ theme: 'system' });
		setSystemDark(false);
		expectDark(false);
	});

	it.each(['light', 'dark'])('restores %s even when the system differs', async (theme) => {
		const { select, setSystemDark } = await openPopup({ theme, systemDark: theme === 'light' });
		expect(select.value).toBe(theme);
		expectDark(theme === 'dark');
		setSystemDark(true);
		setSystemDark(false);
		expectDark(theme === 'dark');
	});

	it.each(['light', 'system'])('ignores a stale theme read after switching to %s', async (theme) => {
		let finishRead;
		const pending = new Promise((resolve) => {
			finishRead = resolve;
		});
		const { choose, select, setSystemDark } = await openPopup({ theme: pending, systemDark: true });
		expectDark(true);
		if (theme === 'light') {
			choose('light');
		} else {
			const [onChanged] = browser.storage.onChanged.addListener.mock.calls[0];
			onChanged({ theme: { oldValue: 'dark' } }, 'local');
			setSystemDark(false);
		}
		finishRead('dark');
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(select.value).toBe(theme);
		expectDark(false);
	});

	it('queues theme writes from different views under the same lock', async () => {
		const first = await openPopup();
		const second = await openPopup();
		let queue = Promise.resolve();
		const request = vi.fn((_name, save) => {
			queue = queue.then(save);
			return queue;
		});
		vi.stubGlobal('navigator', { locks: { request } });
		browser.storage.local.set.mockClear();
		first.choose('dark');
		second.choose('light');

		expect(request).toHaveBeenCalledTimes(2);
		expect(request.mock.calls[0][0]).toBe(request.mock.calls[1][0]);
		expect(browser.storage.local.set).not.toHaveBeenCalled();
		await queue;
		expect(browser.storage.local.set.mock.calls).toEqual([[{ theme: 'dark' }], [{ theme: 'light' }]]);
	});

	it('keeps report edits and copies readable text, links and badges in dark mode', async () => {
		const { choose } = await openPopup();
		const report = document.getElementById('scrumReport');
		report.innerHTML =
			'Draft<br><h3>Yesterday</h3><p>Reviewed <a style="color: white" href="https://example.org/pull/12">' +
			'<span style="color: white">#12</span></a></p>' +
			'<div class="State State--purple" style="color: #fff; background-color: #6f42c1">' +
			'<b style="background-color: white">merged</b></div>';
		report.dispatchEvent(new Event('input'));
		const original = report.innerHTML;
		choose('dark');
		let copy;
		document.execCommand = vi.fn((command) => {
			const selection = window.getSelection();
			if (command !== 'copy' || selection.isCollapsed) return false;
			copy = selection.getRangeAt(0).cloneContents().firstElementChild;
			return Boolean(copy?.textContent);
		});
		vi.stubGlobal('showPopupMessage', vi.fn());
		document.getElementById('copyReport').click();

		expect(document.execCommand).toHaveBeenCalledWith('copy');
		expect(document.execCommand).toHaveReturnedWith(true);
		expect(copy.textContent).toBe('DraftYesterdayReviewed #12merged');
		expect(copy.querySelector('h3')).toBeNull();
		expect(copy.firstChild.textContent).toBe('Draft');
		expect(copy.firstChild.style.color).toBe('#000');
		expect(copy.firstChild.style.backgroundColor).toBe('transparent');
		expect(copy.querySelector('p').style.color).toBe('#000');
		expect(copy.querySelector('a').href).toBe('https://example.org/pull/12');
		expect(copy.querySelector('a').style.color).toBe('#3f51b5');
		expect(copy.querySelector('a span').style.color).toBe('#3f51b5');
		expect(copy.querySelector('.State').style.color).toBe('#fff');
		expect(copy.querySelector('.State').style.backgroundColor).toBe('#6f42c1');
		expect(copy.querySelector('.State b').style.color).toBe('');
		expect(copy.querySelector('.State b').style.backgroundColor).toBe('transparent');
		expect(document.querySelector('.report-copy')).toBeNull();
		expect(window.getSelection().rangeCount).toBe(0);
		expect(report.innerHTML).toBe(original);
	});

	it('does not report success when the browser rejects the copy command', async () => {
		await openPopup();
		const report = document.getElementById('scrumReport');
		report.textContent = 'Draft';
		report.dispatchEvent(new Event('input'));
		document.execCommand = vi.fn(() => false);
		vi.stubGlobal('showPopupMessage', vi.fn());
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const button = document.getElementById('copyReport');
		const label = button.textContent;
		button.click();
		expect(document.execCommand).toHaveBeenCalledWith('copy');
		expect(button.textContent).toBe(label);
		expect(showPopupMessage).not.toHaveBeenCalledWith('copiedReportNotification', { variant: 'success' });
		expect(document.querySelector('.report-copy')).toBeNull();
	});

	it('keeps the theme available in desktop settings when display mode is hidden', async () => {
		vi.stubGlobal('isTauri', true);
		const { select, choose } = await openPopup();
		document.getElementById('settingsToggle').click();
		expect(document.getElementById('displayModeSectionContainer').style.display).toBe('none');
		expect(select.closest('#displayModeSectionContainer')).toBeNull();
		choose('dark');
		expectDark(true);
	});

	it('syncs local changes from another view and falls back to system on removal', async () => {
		const { select } = await openPopup({ theme: 'invalid' });
		expect(select.value).toBe('system');
		const [onChanged] = browser.storage.onChanged.addListener.mock.calls[0];
		onChanged({ theme: { newValue: 'dark' } }, 'local');
		expect(select.value).toBe('dark');
		expectDark(true);
		onChanged({ theme: { oldValue: 'dark' } }, 'local');
		expect(select.value).toBe('system');
		expectDark(false);
	});
});
