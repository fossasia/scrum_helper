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

	async function bootLinux(userAgent, filenames, platform = 'Linux') {
		Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true });
		Object.defineProperty(navigator, 'platform', { value: platform, configurable: true });
		const assets = filenames.map((name) => ({ name, browser_download_url: `https://example.com/${name}` }));
		vi.stubGlobal('fetch', vi.fn(async () => Response.json({ assets })));
		await bootLandingScript();
		return [document.getElementById('download-button'), document.getElementById('linux-download')];
	}

	it('shows release options on ARM64 Linux when only AMD64 packages are published', async () => {
		const links = await bootLinux('Mozilla/5.0 (X11; Linux aarch64)', ['helper_amd64.deb', 'helper_amd64.AppImage']);

		for (const link of links) {
			expect(link.href).toBe('https://github.com/fossasia/scrum_helper/releases/latest');
			expect(link.hasAttribute('download')).toBe(false);
			expect(link.textContent).toMatch(/releases/i);
		}
		const description = document.getElementById('download-description').innerText;
		expect(description).toContain('ARM64');
		expect(description).toContain('AMD64');
	});

	it.each([
		['Linux arm64', 'Linux', 'helper_aarch64.AppImage'],
		['Linux', 'Linux aarch64', 'helper_aarch64.AppImage'],
		['Linux x86-64', 'Linux', 'helper_amd64.deb'],
	])('matches architecture before package format for %s on %s', async (userAgent, platform, expected) => {
		const links = await bootLinux(userAgent, ['helper_amd64.deb', 'helper_aarch64.AppImage'], platform);
		for (const link of links) {
			expect(link.href).toBe(`https://example.com/${expected}`);
			expect(link.hasAttribute('download')).toBe(true);
		}
	});

	function expectLinuxReleaseLinks(links) {
		for (const link of links) {
			expect(link.href).toBe('https://github.com/fossasia/scrum_helper/releases/latest');
			expect(link.hasAttribute('download')).toBe(false);
		}
		expect(document.getElementById('download-description').innerText).toContain('Could not detect');
	}

	it.each(['Linux', 'Linux x86_64'])('avoids guessing a package for %s without client hints', async (userAgent) => {
		const links = await bootLinux(userAgent, ['helper_arm64.deb', 'helper_x64.deb']);
		expectLinuxReleaseLinks(links);
	});

	it.each([
		['arm', 'helper_arm64.deb'],
		['x86', 'helper_linux_x86-64.tar.gz'],
	])('uses %s client hints when the reduced Linux user agent reports x86_64', async (architecture, expected) => {
		const getHighEntropyValues = vi.fn().mockResolvedValue({ architecture, bitness: '64' });
		vi.stubGlobal('navigator', { userAgentData: { getHighEntropyValues } });
		const links = await bootLinux('Linux x86_64', ['helper_linux_x86-64.tar.gz', 'helper_arm64.deb']);
		expect(getHighEntropyValues).toHaveBeenCalledWith(['architecture', 'bitness']);
		for (const link of links) {
			expect(link.href).toBe(`https://example.com/${expected}`);
			expect(link.hasAttribute('download')).toBe(true);
		}
	});

	it.each([{ architecture: 'x86' }, { bitness: '64' }])('falls back for incomplete client hints %j', async (hints) => {
		const getHighEntropyValues = vi.fn().mockResolvedValue(hints);
		vi.stubGlobal('navigator', { userAgentData: { getHighEntropyValues } });
		const links = await bootLinux('Linux x86_64', ['helper_amd64.deb']);
		expect(getHighEntropyValues).toHaveBeenCalledWith(['architecture', 'bitness']);
		expectLinuxReleaseLinks(links);
	});

	it('shows releases when the browser blocks client hints', async () => {
		const getHighEntropyValues = vi.fn().mockRejectedValue(new Error('Permission denied'));
		vi.stubGlobal('navigator', { userAgentData: { getHighEntropyValues } });
		const links = await bootLinux('Linux x86_64', ['helper_arm64.deb', 'helper_linux_x64.tar.gz']);
		expect(getHighEntropyValues).toHaveBeenCalledWith(['architecture', 'bitness']);
		expectLinuxReleaseLinks(links);
	});

	const GITHUB_RELEASES_API_URL = 'https://api.github.com/repos/fossasia/scrum_helper/releases?per_page=15';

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
			if (url === GITHUB_RELEASES_API_URL) {
				return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403 });
			}
			throw new Error(`Unexpected fetch to ${url}`);
		});
		vi.stubGlobal('fetch', fetchMock);

		await bootLandingScript();

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock).toHaveBeenNthCalledWith(1, './releases.json', { cache: 'no-cache' });
		expect(fetchMock).toHaveBeenNthCalledWith(2, GITHUB_RELEASES_API_URL);
		expect(document.getElementById('download-button').getAttribute('href')).toContain('x64-setup.exe');
		expect(document.getElementById('linux-download').getAttribute('href')).toContain('amd64.deb');
	});

	it('skips draft, prerelease, and empty releases and caches live GitHub API fallback when manifest is unavailable', async () => {
		const draftAssets = [
			{
				name: 'scrum-helper_9.9.9_x64-setup.exe',
				browser_download_url: 'https://github.com/fossasia/scrum_helper/releases/download/v9.9.9-draft/scrum-helper_9.9.9_x64-setup.exe',
			},
		];
		const prereleaseAssets = [
			{
				name: 'scrum-helper_9.9.8-rc1_x64-setup.exe',
				browser_download_url: 'https://github.com/fossasia/scrum_helper/releases/download/v9.9.8-rc1/scrum-helper_9.9.8-rc1_x64-setup.exe',
			},
		];

		const fetchMock = vi.fn(async (url) => {
			if (url === './releases.json') {
				throw new Error('Manifest unavailable');
			}
			if (url === GITHUB_RELEASES_API_URL) {
				return new Response(
					JSON.stringify([
						{ tag_name: 'v9.9.9-draft', draft: true, prerelease: false, assets: draftAssets },
						{ tag_name: 'v9.9.8-rc1', draft: false, prerelease: true, assets: prereleaseAssets },
						{ tag_name: 'v2.1.6-empty', draft: false, prerelease: false, assets: [] },
						{ tag_name: 'v2.1.5', draft: false, prerelease: false, assets: releasesManifest.assets },
					]),
					{ status: 200, headers: { 'Content-Type': 'application/json' } },
				);
			}
			throw new Error(`Unexpected fetch to ${url}`);
		});
		vi.stubGlobal('fetch', fetchMock);

		await bootLandingScript();

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock).toHaveBeenNthCalledWith(2, GITHUB_RELEASES_API_URL);

		const ctaHref = document.getElementById('download-button').getAttribute('href');
		expect(ctaHref).toContain('/releases/download/v2.1.5/scrum-helper_0.1.0_x64-setup.exe');
		expect(ctaHref).not.toContain('9.9.9');
		expect(ctaHref).not.toContain('9.9.8');

		const cached = JSON.parse(localStorage.getItem('scrumHelperReleaseCache'));
		expect(cached.assets).toEqual(releasesManifest.assets);
	});

	it('directs primary CTA to #download instead of /releases/latest on unrecognized platforms', async () => {
		Object.defineProperty(navigator, 'userAgent', { value: 'CustomOS/1.0', configurable: true });
		Object.defineProperty(navigator, 'platform', { value: 'Unknown', configurable: true });

		vi.stubGlobal(
			'fetch',
			vi.fn(async (url) => {
				if (url === './releases.json') {
					return new Response(JSON.stringify(releasesManifest), {
						status: 200,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				throw new Error(`Unexpected fetch to ${url}`);
			}),
		);

		await bootLandingScript();

		const cta = document.getElementById('download-button');
		expect(cta.getAttribute('href')).toBe('#download');
		expect(cta.hasAttribute('target')).toBe(false);
		expect(document.getElementById('win-download').getAttribute('href')).toContain('x64-setup.exe');
	});
});
