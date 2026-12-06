import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const releasesManifest = JSON.parse(readFileSync(resolve('docs/releases.json'), 'utf8'));

function renderDownloadDom() {
	document.body.innerHTML = `
		<span id="os-icon"></span>
		<span id="os-name"></span>
		<h3 id="download-title"></h3>
		<p id="download-description"></p>
		<a id="download-button" href="https://github.com/fossasia/scrum_helper/releases/latest" target="_blank" rel="noopener noreferrer">Download Desktop App</a>
		<a id="win-download" href="https://github.com/fossasia/scrum_helper/releases/latest" target="_blank" rel="noopener noreferrer">
			<span id="win-download-label">Windows (.exe)</span>
		</a>
		<a id="mac-arm-download" href="https://github.com/fossasia/scrum_helper/releases/latest" target="_blank" rel="noopener noreferrer">
			<span id="mac-arm-download-label">macOS Apple Silicon (.dmg)</span>
		</a>
		<a id="mac-intel-download" href="https://github.com/fossasia/scrum_helper/releases/latest" target="_blank" rel="noopener noreferrer">
			<span id="mac-intel-download-label">macOS Intel (.dmg)</span>
		</a>
		<a id="linux-download" href="https://github.com/fossasia/scrum_helper/releases/latest" target="_blank" rel="noopener noreferrer">
			<span id="linux-download-label">Linux (.deb)</span>
		</a>
	`;
}

async function bootLandingScript() {
	vi.resetModules();
	let domLoadedHandler = null;
	const addListenerSpy = vi.spyOn(document, 'addEventListener').mockImplementation((event, handler) => {
		if (event === 'DOMContentLoaded') {
			domLoadedHandler = handler;
		}
	});
	try {
		await import('../docs/script.js');
	} finally {
		addListenerSpy.mockRestore();
	}
	await domLoadedHandler?.();
	await new Promise((resolveTick) => setTimeout(resolveTick, 0));
}

describe('Landing page desktop download resolution', () => {
	const originalUserAgent = navigator.userAgent;
	const originalPlatform = navigator.platform;

	beforeEach(() => {
		localStorage.clear();
		renderDownloadDom();
		Object.defineProperty(navigator, 'userAgent', {
			value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
			configurable: true,
		});
		Object.defineProperty(navigator, 'platform', {
			value: 'Win32',
			configurable: true,
		});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
		localStorage.clear();
		Object.defineProperty(navigator, 'userAgent', { value: originalUserAgent, configurable: true });
		Object.defineProperty(navigator, 'platform', { value: originalPlatform, configurable: true });
	});

	it('resolves direct downloads from ./releases.json without calling api.github.com', async () => {
		const fetchMock = vi.fn(async (url) => {
			if (url === './releases.json') {
				return new Response(JSON.stringify(releasesManifest), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				});
			}
			throw new Error(`Unexpected fetch to ${url}`);
		});
		vi.stubGlobal('fetch', fetchMock);

		await bootLandingScript();

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledWith('./releases.json', { cache: 'no-cache' });

		const cta = document.getElementById('download-button');
		expect(cta.getAttribute('href')).toContain('scrum-helper_0.1.0_x64-setup.exe');
		expect(cta.hasAttribute('download')).toBe(true);
		expect(cta.hasAttribute('target')).toBe(false);

		const winLink = document.getElementById('win-download');
		const macArmLink = document.getElementById('mac-arm-download');
		const macIntelLink = document.getElementById('mac-intel-download');
		const linuxLink = document.getElementById('linux-download');

		expect(winLink.getAttribute('href')).toContain('x64-setup.exe');
		expect(macArmLink.getAttribute('href')).toContain('aarch64.dmg');
		expect(macIntelLink.getAttribute('href')).toContain('x64.dmg');
		expect(linuxLink.getAttribute('href')).toContain('amd64.deb');

		for (const link of [winLink, macArmLink, macIntelLink, linuxLink]) {
			expect(link.hasAttribute('download')).toBe(true);
			expect(link.hasAttribute('target')).toBe(false);
		}
	});

	it('falls back to cached release assets when manifest fails and GitHub API is rate-limited (403)', async () => {
		localStorage.setItem(
			'scrumHelperReleaseCache',
			JSON.stringify({
				timestamp: Date.now() - 2 * 60 * 60 * 1000, // stale cache
				assets: releasesManifest.assets,
			}),
		);

		const fetchMock = vi.fn(async (url) => {
			if (url === './releases.json') {
				return new Response('Not found', { status: 404 });
			}
			return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403 });
		});
		vi.stubGlobal('fetch', fetchMock);

		await bootLandingScript();

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(document.getElementById('download-button').getAttribute('href')).toContain('x64-setup.exe');
		expect(document.getElementById('linux-download').getAttribute('href')).toContain('amd64.deb');
	});

	it('skips draft/empty releases and caches live GitHub API fallback when manifest is unavailable', async () => {
		const fetchMock = vi.fn(async (url) => {
			if (url === './releases.json') {
				throw new Error('Manifest unavailable');
			}
			return new Response(
				JSON.stringify([
					{ tag_name: 'v2.1.6', draft: true, prerelease: false, assets: releasesManifest.assets },
					{ tag_name: 'v2.1.6-empty', draft: false, prerelease: false, assets: [] },
					{ tag_name: 'v2.1.5', draft: false, prerelease: false, assets: releasesManifest.assets },
				]),
				{ status: 200, headers: { 'Content-Type': 'application/json' } },
			);
		});
		vi.stubGlobal('fetch', fetchMock);

		await bootLandingScript();

		expect(document.getElementById('download-button').getAttribute('href')).toContain('x64-setup.exe');
		const cached = JSON.parse(localStorage.getItem('scrumHelperReleaseCache'));
		expect(cached.assets).toHaveLength(releasesManifest.assets.length);
	});
});
