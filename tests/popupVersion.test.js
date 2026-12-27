import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const html = readFileSync('src/popup.html', 'utf8');
const script = readFileSync('src/scripts/popup.js', 'utf8');

function getVersionElement() {
	const template = document.createElement('template');
	template.innerHTML = html;
	return template.content.querySelector('#popupVersion');
}

function setupPopup(isTauri) {
	// Use a separate DOM with only the real footer element.
	const popupDocument = document.implementation.createHTMLDocument('');
	const versionElement = getVersionElement();
	popupDocument.body.appendChild(versionElement);

	const getManifest = vi.fn().mockReturnValue({ version: '3.5.7' });
	const getVersion = vi.fn().mockResolvedValue('1.2.3');

	const browser = {
		...globalThis.browser,
		runtime: {
			...globalThis.browser.runtime,
			getManifest,
		},
	};

	const context = {
		window: {
			isTauri,
			__TAURI__: {
				app: { getVersion },
			},
		},
		document: popupDocument,
		browser,
		chrome: browser,
		checkTokenForNextPlans: vi.fn().mockResolvedValue(false),
		console,
	};

	runInNewContext(script, context, {
		filename: 'src/scripts/popup.js',
	});

	return {
		updatePopupVersion: context.updatePopupVersion,
		getManifest,
		getVersion,
		versionElement,
	};
}

describe('Popup version', () => {
	it('should provide an empty element for the dynamic version', () => {
		const versionElement = getVersionElement();

		expect(versionElement).not.toBeNull();
		expect(versionElement.textContent.trim()).toBe('');
	});

	it('should display the browser manifest version', async () => {
		const { updatePopupVersion, getManifest, getVersion, versionElement } = setupPopup(false);

		await updatePopupVersion();

		expect(getManifest).toHaveBeenCalledOnce();
		expect(getVersion).not.toHaveBeenCalled();
		expect(versionElement.textContent).toBe('v3.5.7');
	});

	it('should display the Tauri application version', async () => {
		const { updatePopupVersion, getManifest, getVersion, versionElement } = setupPopup(true);

		await updatePopupVersion();

		expect(getVersion).toHaveBeenCalledOnce();
		expect(getManifest).not.toHaveBeenCalled();
		expect(versionElement.textContent).toBe('v1.2.3');
	});
});
