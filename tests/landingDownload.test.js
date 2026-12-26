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

	it.each([
		['aarch64', 'mac-arm-download', 'mac-intel-download', 'macOS Intel (.dmg)'],
		['x64', 'mac-intel-download', 'mac-arm-download', 'macOS Apple Silicon (.dmg)'],
		['amd64', 'mac-intel-download', 'mac-arm-download', 'macOS Apple Silicon (.dmg)'],
	])(
		'does not offer a %s-only macOS build under the other architecture link',
		async (arch, presentId, missingId, missingLabel) => {
			const assets = [
				{
					name: `scrum-helper_0.1.0_${arch}.dmg`,
					browser_download_url: `https://github.com/fossasia/scrum_helper/releases/download/v2.1.5/scrum-helper_0.1.0_${arch}.dmg`,
				},
			];
			vi.stubGlobal(
				'fetch',
				vi.fn(async (url) => {
					if (url === './releases.json') {
						return new Response(JSON.stringify({ assets }), {
							status: 200,
							headers: { 'Content-Type': 'application/json' },
						});
					}
					throw new Error(`Unexpected fetch to ${url}`);
				}),
			);

			await bootLandingScript();

			const presentLink = document.getElementById(presentId);
			expect(presentLink.getAttribute('href')).toContain(`_${arch}.dmg`);
			expect(presentLink.hasAttribute('download')).toBe(true);

			const missingLink = document.getElementById(missingId);
			expect(missingLink.getAttribute('href')).toBe('https://github.com/fossasia/scrum_helper/releases/latest');
			expect(missingLink.hasAttribute('download')).toBe(false);
			expect(document.getElementById(`${missingId}-label`).textContent).toBe(missingLabel);
		},
	);

	it('still offers a macOS build with no architecture marker under both links', async () => {
		const assets = [
			{
				name: 'scrum-helper_0.1.0_universal.dmg',
				browser_download_url:
					'https://github.com/fossasia/scrum_helper/releases/download/v2.1.5/scrum-helper_0.1.0_universal.dmg',
			},
		];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url) => {
				if (url === './releases.json') {
					return new Response(JSON.stringify({ assets }), {
						status: 200,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				throw new Error(`Unexpected fetch to ${url}`);
			}),
		);

		await bootLandingScript();

		expect(document.getElementById('mac-arm-download').getAttribute('href')).toContain('_universal.dmg');
		expect(document.getElementById('mac-intel-download').getAttribute('href')).toContain('_universal.dmg');
	});

	it('offers architecture-marked macOS archives under their matching links when no DMG is present', async () => {
		const assets = [
			{
				name: 'scrum-helper_0.1.0_darwin_arm64.tar.gz',
				browser_download_url:
					'https://github.com/fossasia/scrum_helper/releases/download/v2.1.5/scrum-helper_0.1.0_darwin_arm64.tar.gz',
			},
			{
				name: 'scrum-helper_0.1.0_mac_amd64.zip',
				browser_download_url:
					'https://github.com/fossasia/scrum_helper/releases/download/v2.1.5/scrum-helper_0.1.0_mac_amd64.zip',
			},
		];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url) => {
				if (url === './releases.json') {
					return new Response(JSON.stringify({ assets }), {
						status: 200,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				throw new Error(`Unexpected fetch to ${url}`);
			}),
		);

		await bootLandingScript();

		const armLink = document.getElementById('mac-arm-download');
		expect(armLink.getAttribute('href')).toContain('_darwin_arm64.tar.gz');
		expect(armLink.hasAttribute('download')).toBe(true);
		expect(document.getElementById('mac-arm-download-label').textContent).toBe(
			'macOS Apple Silicon (.tar.gz)',
		);

		const intelLink = document.getElementById('mac-intel-download');
		expect(intelLink.getAttribute('href')).toContain('_mac_amd64.zip');
		expect(intelLink.hasAttribute('download')).toBe(true);
		expect(document.getElementById('mac-intel-download-label').textContent).toBe('macOS Intel (.zip)');
	});

	it('does not offer a single-architecture macOS archive under the other architecture link', async () => {
		const assets = [
			{
				name: 'scrum-helper_0.1.0_darwin_arm64.tar.gz',
				browser_download_url:
					'https://github.com/fossasia/scrum_helper/releases/download/v2.1.5/scrum-helper_0.1.0_darwin_arm64.tar.gz',
			},
		];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url) => {
				if (url === './releases.json') {
					return new Response(JSON.stringify({ assets }), {
						status: 200,
						headers: { 'Content-Type': 'application/json' },
					});
				}
				throw new Error(`Unexpected fetch to ${url}`);
			}),
		);

		await bootLandingScript();

		expect(document.getElementById('mac-arm-download').getAttribute('href')).toContain(
			'_darwin_arm64.tar.gz',
		);
		const intelLink = document.getElementById('mac-intel-download');
		expect(intelLink.getAttribute('href')).toBe('https://github.com/fossasia/scrum_helper/releases/latest');
		expect(intelLink.hasAttribute('download')).toBe(false);
		expect(document.getElementById('mac-intel-download-label').textContent).toBe('macOS Intel (.dmg)');
	});
});
