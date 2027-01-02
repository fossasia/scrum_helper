import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

function readTemplate(path) {
	const template = document.createElement('template');
	template.innerHTML = readFileSync(path, 'utf8');
	return template.content;
}

const popup = readTemplate('src/popup.html');
const script = readFileSync('src/scripts/popupVersion.js', 'utf8');

function setupPopup(isTauri) {
	const popupDocument = document.implementation.createHTMLDocument('');
	const versionElement = popup.querySelector('#popupVersion').cloneNode(true);
	popupDocument.body.appendChild(versionElement);

	const getManifest = vi.fn().mockReturnValue({ version: '3.5.7' });
	const getVersion = vi.fn().mockResolvedValue('1.2.3');
	const warn = vi.fn();

	runInNewContext(script, {
		window: { isTauri, __TAURI__: { app: { getVersion } } },
		document: popupDocument,
		browser: { runtime: { getManifest } },
		console: { warn },
	});

	return {
		start: () => popupDocument.dispatchEvent(new Event('DOMContentLoaded')),
		getManifest,
		getVersion,
		versionElement,
		warn,
	};
}

describe('Popup version', () => {
	it('loads the version script and starts with an empty footer version', () => {
		expect(popup.querySelector('script[src="scripts/popupVersion.js"]')).not.toBeNull();
		expect(popup.querySelector('#popupVersion').textContent.trim()).toBe('');
	});

	it('displays the manifest version on browser startup', () => {
		const { start, getManifest, getVersion, versionElement } = setupPopup(false);
		expect(getManifest).not.toHaveBeenCalled();
		start();

		expect(getManifest).toHaveBeenCalledOnce();
		expect(getVersion).not.toHaveBeenCalled();
		expect(versionElement.textContent).toBe('v3.5.7');
	});

	it('displays the app version on Tauri startup', async () => {
		const { start, getManifest, getVersion, versionElement } = setupPopup(true);
		expect(getVersion).not.toHaveBeenCalled();
		start();

		await vi.waitFor(() => expect(versionElement.textContent).toBe('v1.2.3'));
		expect(getVersion).toHaveBeenCalledOnce();
		expect(getManifest).not.toHaveBeenCalled();
	});

	it('leaves the footer version empty when Tauri rejects the lookup', async () => {
		const { start, getVersion, versionElement, warn } = setupPopup(true);
		const error = new Error('Version unavailable');
		getVersion.mockRejectedValueOnce(error);
		start();

		await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.any(String), error));
		expect(versionElement.textContent).toBe('');
	});

	it('keeps the Tauri app version in sync with the Chrome manifest', () => {
		const tauriConfig = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
		const manifest = JSON.parse(readFileSync('src/manifests/chrome.json', 'utf8'));
		const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));

		const tauriVersion =
			tauriConfig.version === '../package.json'
				? packageJson.version
				: tauriConfig.version;

		expect(tauriVersion).toBe(manifest.version);
	});

	it('keeps the static website preview in sync with the Chrome manifest', () => {
		const demo = readTemplate('docs/demo.html');
		const manifest = JSON.parse(readFileSync('src/manifests/chrome.json', 'utf8'));
		expect(demo.querySelector('#popupVersion').textContent.trim()).toBe(`v${manifest.version}`);
	});
});
