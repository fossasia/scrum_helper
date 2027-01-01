import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const popupHtml = readFileSync('src/popup.html', 'utf8').match(/<body[\s\S]*?(?=<script)/)[0];

async function openPopup({ theme, systemDark = false } = {}) {
	vi.resetModules();
	vi.stubGlobal('document', new DOMParser().parseFromString(popupHtml, 'text/html'));
	vi.stubGlobal('sanitizeHtml', (html) => html);
	vi.stubGlobal('lastPlatform', '');
	vi.stubGlobal('checkTokenForNextPlans', vi.fn());
	vi.stubGlobal('scrumDateUtils', { formatLocalDate: () => '2026-01-01' });
	vi.stubGlobal('scrumDateRangeUtils', { normalizeDateRangeValues: () => false });
	const scheme = Object.assign(new EventTarget(), { matches: systemDark });
	vi.spyOn(window, 'matchMedia').mockReturnValue(scheme);
	browser.storage.local.get.mockImplementation(async (key) => (key === 'theme' ? { theme } : {}));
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

	it('keeps report edits and copies readable text, links and badges in dark mode', async () => {
		const { choose } = await openPopup();
		const report = document.getElementById('scrumReport');
		report.innerHTML =
			'Draft<br><p>Reviewed <a href="https://example.org/pull/12">#12</a></p>' +
			'<span class="State" style="color: white; background-color: purple">merged</span>';
		report.dispatchEvent(new Event('input'));
		const original = report.innerHTML;
		choose('dark');
		let copy;
		document.execCommand = vi.fn(() => {
			copy = document.querySelector('.report-copy');
			return true;
		});
		vi.stubGlobal('showPopupMessage', vi.fn());
		document.getElementById('copyReport').click();

		expect(document.execCommand).toHaveBeenCalledWith('copy');
		expect(copy.firstChild.textContent).toBe('Draft');
		expect(copy.firstChild.style.color).toBe('#000');
		expect(copy.firstChild.style.backgroundColor).toBe('transparent');
		expect(copy.querySelector('p').style.color).toBe('#000');
		expect(copy.querySelector('a').href).toBe('https://example.org/pull/12');
		expect(copy.querySelector('.State').style.backgroundColor).toBe('purple');
		expect(copy.isConnected).toBe(false);
		expect(report.innerHTML).toBe(original);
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
