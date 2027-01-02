document.addEventListener('DOMContentLoaded', async () => {
	const popupVersion = document.getElementById('popupVersion');
	if (!popupVersion) return;

	try {
		let version;

		if (window.isTauri) {
			version = await window.__TAURI__.app.getVersion();
		} else {
			version = browser.runtime.getManifest().version;
		}

		if (version) {
			popupVersion.textContent = `v${version}`;
		}
	} catch (error) {
		console.warn('Failed to retrieve application version:', error);
	}
});
