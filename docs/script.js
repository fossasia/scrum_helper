// Tailwind CSS Configuration
if (typeof tailwind !== 'undefined') {
	tailwind.config = {
		theme: {
			extend: {
				colors: {
					brand: {
						50: '#eff6ff',
						100: '#dbeafe',
						200: '#bfdbfe',
						300: '#93c5fd',
						400: '#60a5fa',
						500: '#3b82f6',
						600: '#2563eb',
						700: '#1d4ed8',
						800: '#1e40af',
						900: '#1e3a8a',
					},
				},
				fontFamily: {
					sans: ['Inter', 'sans-serif'],
					display: ['Outfit', 'sans-serif'],
				},
			},
		},
	};
}

document.addEventListener('DOMContentLoaded', () => {
	const osName = document.getElementById('os-name');
	const osIcon = document.getElementById('os-icon');
	const downloadTitle = document.getElementById('download-title');
	const downloadDescription = document.getElementById('download-description');
	const downloadButton = document.getElementById('download-button');

	const userAgent = navigator.userAgent ? navigator.userAgent.toLowerCase() : '';
	const platform = navigator.platform ? navigator.platform.toLowerCase() : '';

	// Detect mobile platforms first to avoid misclassifying iOS as macOS or Android as Linux
	const isMobile =
		/android|iphone|ipad|ipod|windows phone|mobile/i.test(userAgent) ||
		(navigator.maxTouchPoints > 1 && (platform.includes('mac') || userAgent.includes('macintosh')));

	let detectedOS = 'other';
	if (!isMobile) {
		if (userAgent.includes('windows')) {
			detectedOS = 'windows';
		} else if (userAgent.includes('mac') || platform.includes('mac')) {
			detectedOS = 'mac';
		} else if (userAgent.includes('linux')) {
			detectedOS = 'linux';
		}
	}

	if (detectedOS === 'windows') {
		if (osName) osName.innerText = 'Windows Detected';
		if (osIcon) osIcon.className = 'fab fa-windows text-blue-500';
		if (downloadTitle) downloadTitle.innerText = 'Download for Windows';
		if (downloadDescription) {
			downloadDescription.innerText = 'Compatible with Windows 10, Windows 11, and modern 64-bit architectures.';
		}
	} else if (detectedOS === 'mac') {
		if (osName) osName.innerText = 'macOS Detected';
		if (osIcon) osIcon.className = 'fab fa-apple text-slate-700';
		if (downloadTitle) downloadTitle.innerText = 'Download for macOS';
		if (downloadDescription) {
			downloadDescription.innerText = 'Available for Apple Silicon (M1/M2/M3) and Intel Macs.';
		}
	} else if (detectedOS === 'linux') {
		if (osName) osName.innerText = 'Linux Detected';
		if (osIcon) osIcon.className = 'fab fa-linux text-amber-500';
		if (downloadTitle) downloadTitle.innerText = 'Download for Linux';
		if (downloadDescription) {
			downloadDescription.innerText = 'Packaged as Debian (.deb) packages for Linux distributions.';
		}
	} else {
		if (osName) osName.innerText = isMobile ? 'Mobile Device' : 'Universal Builds';
		if (osIcon)
			osIcon.className = isMobile ? 'fa-solid fa-mobile-screen text-brand-600' : 'fa-solid fa-laptop text-brand-600';
		if (downloadTitle) downloadTitle.innerText = 'Download Scrum Helper';
		if (downloadDescription) {
			downloadDescription.innerText = isMobile
				? 'Scrum Helper desktop app is available for Windows, macOS, and Linux. Choose a desktop installer below or use a browser extension.'
				: 'Choose the installer package tailored for your operating system below.';
		}
	}

	const LATEST_RELEASE_URL = 'https://github.com/fossasia/scrum_helper/releases/latest';
	const RELEASE_MANIFEST_URL = './releases.json';
	const GITHUB_RELEASES_API_URL = 'https://api.github.com/repos/fossasia/scrum_helper/releases?per_page=15';
	const RELEASE_CACHE_KEY = 'scrumHelperReleaseCache';
	const RELEASE_CACHE_TTL_MS = 60 * 60 * 1000;

	// Explicit asset selection helpers with priority and format derivation
	/**
	 * Selects the best Windows installer asset from GitHub release assets.
	 * @param {Array<{name: string, browser_download_url: string}>} assets - Release assets array.
	 * @returns {{url: string, format: string, label: string}|null} Selected asset descriptor or null.
	 */
	function getWindowsAsset(assets) {
		const exe = assets.find((a) => a.name.toLowerCase().endsWith('.exe'));
		if (exe) return { url: exe.browser_download_url, format: '.exe', label: 'Windows (.exe)' };
		const msi = assets.find((a) => a.name.toLowerCase().endsWith('.msi'));
		if (msi) return { url: msi.browser_download_url, format: '.msi', label: 'Windows (.msi)' };
		return null;
	}

	/**
	 * Selects macOS Apple Silicon and Intel installer assets from GitHub release assets.
	 * @param {Array<{name: string, browser_download_url: string}>} assets - Release assets array.
	 * @returns {{arm: {url: string, format: string, label: string}|null, intel: {url: string, format: string, label: string}|null}|null} Selected macOS assets or null.
	 */
	function getMacAsset(assets) {
		const dmgArm = assets.find((a) => {
			const n = a.name.toLowerCase();
			return n.endsWith('.dmg') && (n.includes('arm64') || n.includes('aarch64'));
		});
		const dmgIntel = assets.find((a) => {
			const n = a.name.toLowerCase();
			return n.endsWith('.dmg') && (n.includes('x64') || n.includes('x86_64') || n.includes('intel'));
		});
		const dmg = assets.find((a) => a.name.toLowerCase().endsWith('.dmg'));
		const tar = assets.find((a) => {
			const n = a.name.toLowerCase();
			return (
				(n.endsWith('.tar.gz') || n.endsWith('.zip')) &&
				(n.includes('darwin') || n.includes('mac') || n.includes('apple'))
			);
		});

		const armItem = dmgArm
			? { url: dmgArm.browser_download_url, format: '.dmg', label: 'macOS Apple Silicon (.dmg)' }
			: null;
		const intelItem = dmgIntel
			? { url: dmgIntel.browser_download_url, format: '.dmg', label: 'macOS Intel (.dmg)' }
			: null;
		const fallbackFormat = tar ? (tar.name.toLowerCase().endsWith('.zip') ? '.zip' : '.tar.gz') : '.dmg';
		const fallbackItem = dmg
			? { url: dmg.browser_download_url, format: '.dmg', label: 'macOS (.dmg)' }
			: tar
				? {
						url: tar.browser_download_url,
						format: fallbackFormat,
						label: `macOS (${fallbackFormat})`,
					}
				: null;

		if (!armItem && !intelItem && !fallbackItem) return null;
		return {
			arm: armItem || fallbackItem,
			intel: intelItem || fallbackItem,
		};
	}

	/**
	 * Selects the Linux package asset from GitHub release assets.
	 * @param {Array<{name: string, browser_download_url: string}>} assets - Release assets array.
	 * @returns {{url: string, format: string, label: string}|null} Selected Linux asset or null.
	 */
	function getLinuxAsset(assets) {
		const deb = assets.find((a) => a.name.toLowerCase().endsWith('.deb'));
		if (deb) return { url: deb.browser_download_url, format: '.deb', label: 'Linux (.deb)' };
		const appImage = assets.find((a) => a.name.toLowerCase().endsWith('.appimage'));
		if (appImage) return { url: appImage.browser_download_url, format: '.AppImage', label: 'Linux (.AppImage)' };
		const tar = assets.find((a) => {
			const n = a.name.toLowerCase();
			return n.endsWith('.tar.gz') && n.includes('linux');
		});
		if (tar) return { url: tar.browser_download_url, format: '.tar.gz', label: 'Linux (.tar.gz)' };
		return null;
	}

	/**
	 * Extracts resolved platform download descriptors from a release assets array.
	 * @param {Array<{name: string, browser_download_url: string}>} assets - Release assets array.
	 * @returns {{winAsset: object|null, macAsset: object|null, linuxAsset: object|null}|null} Resolved assets or null.
	 */
	function selectPlatformAssets(assets) {
		if (!Array.isArray(assets) || assets.length === 0) return null;
		const winAsset = getWindowsAsset(assets);
		const macAsset = getMacAsset(assets);
		const linuxAsset = getLinuxAsset(assets);
		if (!winAsset && !macAsset && !linuxAsset) return null;
		return { winAsset, macAsset, linuxAsset };
	}

	/**
	 * Updates a secondary platform link element to trigger a direct download.
	 * @param {HTMLAnchorElement|null} linkEl - Anchor element to configure.
	 * @param {HTMLElement|null} labelEl - Label element to update.
	 * @param {{url: string, label: string}|null} asset - Selected asset descriptor.
	 */
	function setDirectDownloadLink(linkEl, labelEl, asset) {
		if (!asset) return;
		if (linkEl) {
			linkEl.href = asset.url;
			linkEl.setAttribute('download', '');
			linkEl.removeAttribute('target');
			linkEl.removeAttribute('rel');
		}
		if (labelEl) labelEl.textContent = asset.label;
	}

	/**
	 * Applies resolved platform assets to the primary CTA and secondary platform links.
	 * @param {{winAsset: object|null, macAsset: object|null, linuxAsset: object|null}} resolved - Resolved assets.
	 */
	function applyResolvedAssets({ winAsset, macAsset, linuxAsset }) {
		if (winAsset) {
			setDirectDownloadLink(
				document.getElementById('win-download'),
				document.getElementById('win-download-label'),
				winAsset,
			);
			if (detectedOS === 'windows') {
				updateDownloadButton(winAsset.url, 'fab fa-windows', `Download for Windows (${winAsset.format})`, true);
			}
		}

		if (macAsset) {
			setDirectDownloadLink(
				document.getElementById('mac-arm-download'),
				document.getElementById('mac-arm-download-label'),
				macAsset.arm,
			);
			setDirectDownloadLink(
				document.getElementById('mac-intel-download'),
				document.getElementById('mac-intel-download-label'),
				macAsset.intel,
			);
			if (detectedOS === 'mac') {
				// Don't default to Apple Silicon over Intel; prompt user to pick architecture below
				updateDownloadButton('#download', 'fab fa-apple', 'Download for macOS (Select Architecture Below)', false);
			}
		}

		if (linuxAsset) {
			setDirectDownloadLink(
				document.getElementById('linux-download'),
				document.getElementById('linux-download-label'),
				linuxAsset,
			);
			if (detectedOS === 'linux') {
				updateDownloadButton(linuxAsset.url, 'fab fa-linux', `Download for Linux (${linuxAsset.format})`, true);
			}
		}

		if (detectedOS === 'other' && (winAsset || macAsset || linuxAsset)) {
			updateDownloadButton('#download', 'fa-solid fa-download', 'Choose Your Platform Below', false);
		}
	}

	function readReleaseCache() {
		try {
			const raw = window.localStorage?.getItem(RELEASE_CACHE_KEY);
			if (!raw) return null;
			const parsed = JSON.parse(raw);
			if (!parsed || !Array.isArray(parsed.assets)) return null;
			return parsed;
		} catch {
			return null;
		}
	}

	function writeReleaseCache(assets) {
		try {
			window.localStorage?.setItem(RELEASE_CACHE_KEY, JSON.stringify({ timestamp: Date.now(), assets }));
		} catch {
			// Ignore storage quota/privacy-mode errors
		}
	}

	/**
	 * Updates the primary download CTA button attributes, icon, and label.
	 * @param {string} href - Destination URL or anchor.
	 * @param {string} iconClass - FontAwesome icon class name.
	 * @param {string} text - Button display text.
	 * @param {boolean} [isDirectDownload=false] - Whether the link points to a direct downloadable asset file.
	 */
	function updateDownloadButton(href, iconClass, text, isDirectDownload = false) {
		if (!downloadButton) return;
		downloadButton.href = href;
		if (isDirectDownload) {
			downloadButton.setAttribute('download', '');
			downloadButton.removeAttribute('target');
			downloadButton.removeAttribute('rel');
		} else if (href.startsWith('#')) {
			downloadButton.removeAttribute('download');
			downloadButton.removeAttribute('target');
			downloadButton.removeAttribute('rel');
		} else {
			downloadButton.removeAttribute('download');
			downloadButton.setAttribute('target', '_blank');
			downloadButton.setAttribute('rel', 'noopener noreferrer');
		}
		downloadButton.textContent = '';
		const icon = document.createElement('i');
		icon.className = `${iconClass} mr-2 text-xs`;
		downloadButton.appendChild(icon);
		downloadButton.appendChild(document.createTextNode(` ${text}`));
	}

	// Immediately configure primary 1-click download based on detected OS pointing to GitHub Releases
	if (detectedOS === 'windows') {
		updateDownloadButton(LATEST_RELEASE_URL, 'fab fa-windows', 'Download for Windows', false);
	} else if (detectedOS === 'mac') {
		// Do not default to Apple Silicon; let user select their architecture in the options below or view releases
		updateDownloadButton('#download', 'fab fa-apple', 'Download for macOS', false);
	} else if (detectedOS === 'linux') {
		updateDownloadButton(LATEST_RELEASE_URL, 'fab fa-linux', 'Download for Linux', false);
	} else {
		updateDownloadButton(LATEST_RELEASE_URL, 'fa-solid fa-download', 'Download Desktop App', false);
	}

	/**
	 * Resolves direct installer links from the static Pages manifest first,
	 * falling back to cached or live GitHub Releases API data only when needed.
	 * @returns {Promise<void>}
	 */
	async function fetchLatestRelease() {
		try {
			const manifestRes = await fetch(RELEASE_MANIFEST_URL, { cache: 'no-cache' });
			if (manifestRes.ok) {
				const manifest = await manifestRes.json();
				const resolved = selectPlatformAssets(manifest?.assets);
				if (resolved) {
					applyResolvedAssets(resolved);
					return;
				}
			}
		} catch {
			// Fall through to cached/API lookup when static manifest is unavailable (e.g. file://)
		}

		const cached = readReleaseCache();
		if (cached && Date.now() - cached.timestamp < RELEASE_CACHE_TTL_MS) {
			const resolved = selectPlatformAssets(cached.assets);
			if (resolved) {
				applyResolvedAssets(resolved);
				return;
			}
		}

		try {
			const res = await fetch(GITHUB_RELEASES_API_URL);
			if (res.ok) {
				const releases = await res.json();
				if (Array.isArray(releases)) {
					for (const rel of releases) {
						if (rel.draft || rel.prerelease) continue;
						const resolved = selectPlatformAssets(rel.assets);
						if (resolved) {
							writeReleaseCache(rel.assets);
							applyResolvedAssets(resolved);
							return;
						}
					}
				}
			}
		} catch (err) {
			console.warn('Could not fetch release assets from GitHub Releases:', err);
		}

		if (cached) {
			const resolved = selectPlatformAssets(cached.assets);
			if (resolved) {
				applyResolvedAssets(resolved);
			}
		}
	}
	fetchLatestRelease();

	// Typewriter Effect for the Hero Badge (starts after 1 second of load)
	setTimeout(() => {
		const words = ['seconds.', 'clicks.', 'one go.'];
		const badge = document.getElementById('hero-typing-badge');
		if (!badge) return;
		if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

		let wordIndex = 0;
		let charIndex = badge.textContent.length;
		let isDeleting = true;

		/**
		 * Sequentially types and deletes phrases in the hero badge.
		 * @returns {void}
		 */
		function type() {
			const currentWord = words[wordIndex];
			const fullText = badge.textContent;

			if (isDeleting) {
				badge.textContent = fullText.slice(0, -1);
				if (badge.textContent === '') {
					isDeleting = false;
					charIndex = 0;
					setTimeout(type, 300); // pause before typing next word
				} else {
					setTimeout(type, 80);
				}
			} else {
				badge.textContent = currentWord.slice(0, charIndex + 1);
				charIndex++;
				if (charIndex === currentWord.length) {
					// finished typing word
					isDeleting = true;
					wordIndex = (wordIndex + 1) % words.length;
					setTimeout(type, 3000); // wait 3 seconds before deleting
				} else {
					setTimeout(type, 100);
				}
			}
		}

		type();
	}, 1000);

	// Interactive Hero Scrum Preview
	const HERO_PREVIEWS = {
		github: {
			iconClass: 'fab fa-github text-slate-900',
			source: 'fossasia/scrum_helper',
			meta: '3 PRs · 5 commits',
			yesterday: [
				'Merged PR #998: Fix end-to-end installer release pipeline',
				'Reviewed #995: Automate thank-you comment on merged PRs',
			],
			today: ['Refine landing page hero layout and run Biome checks'],
			blockers: 'None',
		},
		gitlab: {
			iconClass: 'fab fa-gitlab text-[#fc6d26]',
			source: 'fossasia/open-event-server',
			meta: '2 MRs · 4 commits',
			yesterday: [
				'Merged MR !412: Speed up event schedule export query',
				'Resolved review comments on !418 authentication tests',
			],
			today: ['Add integration coverage for OAuth token refresh'],
			blockers: 'None',
		},
		codeberg: {
			iconClass: 'fa-solid fa-code-branch text-[#2185d0]',
			source: 'fossasia/scrum-helper-mirror',
			meta: '2 PRs · 3 issues',
			yesterday: [
				'Fixed pagination cursor handling in Codeberg helper (#891)',
				'Closed issue #884: Normalize open PR commit fetching',
			],
			today: ['Verify rate-limit countdown display across providers'],
			blockers: 'None',
		},
	};

	function initHeroPreview() {
		const tabs = Array.from(document.querySelectorAll('[data-hero-platform]'));
		const panelEl = document.getElementById('hero-preview-panel');
		const sourceEl = document.getElementById('hero-preview-source');
		const metaEl = document.getElementById('hero-preview-meta');
		const yesterdayEl = document.getElementById('hero-preview-yesterday');
		const todayEl = document.getElementById('hero-preview-today');
		const blockersEl = document.getElementById('hero-preview-blockers');
		const copyBtn = document.getElementById('hero-copy-preview');

		if (tabs.length === 0 || !sourceEl || !metaEl || !yesterdayEl || !todayEl || !blockersEl) return;

		let activePlatform = 'github';
		let copyResetTimerId = null;
		let copyRequestId = 0;

		function renderList(listEl, items) {
			listEl.textContent = '';
			for (const item of items) {
				const li = document.createElement('li');
				li.textContent = item;
				listEl.appendChild(li);
			}
		}

		function setPlatform(platformKey) {
			const data = HERO_PREVIEWS[platformKey];
			if (!data) return;
			activePlatform = platformKey;

			let activeTabId = '';
			for (const tab of tabs) {
				const isSelected = tab.dataset.heroPlatform === platformKey;
				tab.setAttribute('aria-selected', String(isSelected));
				tab.setAttribute('tabindex', isSelected ? '0' : '-1');
				if (isSelected && tab.id) {
					activeTabId = tab.id;
				}
			}

			if (panelEl && activeTabId) {
				panelEl.setAttribute('aria-labelledby', activeTabId);
			}

			sourceEl.textContent = '';
			const icon = document.createElement('i');
			icon.className = data.iconClass;
			const label = document.createElement('span');
			label.textContent = data.source;
			sourceEl.appendChild(icon);
			sourceEl.appendChild(label);

			metaEl.textContent = data.meta;
			renderList(yesterdayEl, data.yesterday);
			renderList(todayEl, data.today);
			blockersEl.textContent = data.blockers;
		}

		tabs.forEach((tab, index) => {
			tab.addEventListener('click', () => {
				setPlatform(tab.dataset.heroPlatform);
			});

			tab.addEventListener('keydown', (event) => {
				let nextIndex = null;
				if (event.key === 'ArrowRight') {
					nextIndex = (index + 1) % tabs.length;
				} else if (event.key === 'ArrowLeft') {
					nextIndex = (index - 1 + tabs.length) % tabs.length;
				} else if (event.key === 'Home') {
					nextIndex = 0;
				} else if (event.key === 'End') {
					nextIndex = tabs.length - 1;
				}
				if (nextIndex === null) return;
				event.preventDefault();
				const nextTab = tabs[nextIndex];
				setPlatform(nextTab.dataset.heroPlatform);
				nextTab.focus();
			});
		});

		if (copyBtn) {
			copyBtn.addEventListener('click', async () => {
				const currentRequestId = ++copyRequestId;
				const data = HERO_PREVIEWS[activePlatform] || HERO_PREVIEWS.github;
				const reportText = [
					'1. What did I do yesterday?',
					...data.yesterday.map((item) => `- ${item}`),
					'',
					'2. What will I do today?',
					...data.today.map((item) => `- ${item}`),
					'',
					'3. Any blockers?',
					data.blockers,
				].join('\n');

				let copied = false;
				try {
					if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
						await navigator.clipboard.writeText(reportText);
						copied = true;
					}
				} catch {
					copied = false;
				}

				if (currentRequestId !== copyRequestId) return;

				const btnLabel = copyBtn.querySelector('span');
				const btnIcon = copyBtn.querySelector('i');
				if (btnLabel) btnLabel.textContent = copied ? 'Copied!' : 'Copy failed';
				if (btnIcon) {
					btnIcon.className = copied ? 'fa-solid fa-check text-[11px]' : 'fa-solid fa-circle-exclamation text-[11px]';
				}

				if (copyResetTimerId !== null) clearTimeout(copyResetTimerId);
				copyResetTimerId = setTimeout(() => {
					if (btnLabel) btnLabel.textContent = 'Copy Report';
					if (btnIcon) btnIcon.className = 'fa-regular fa-copy text-[11px]';
					copyResetTimerId = null;
				}, 1800);
			});
		}
	}

	initHeroPreview();
});
