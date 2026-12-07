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

	const reducedMotionQuery =
		typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

	/**
	 * Collects landing page elements eligible for scroll-reveal animations.
	 * @returns {Element[]} Unique list of target elements.
	 */
	function collectRevealTargets() {
		const targets = new Set();

		for (const el of document.querySelectorAll('.scroll-reveal')) {
			targets.add(el);
		}

		for (const section of document.querySelectorAll('section')) {
			const header = section.querySelector(':scope > div > .text-center');
			const grids = section.querySelectorAll('.grid');

			if (header) {
				targets.add(header);
			}

			if (grids.length > 0) {
				for (const grid of grids) {
					const items = Array.from(grid.children);
					items.forEach((item, index) => {
						const delayStep = index % 3;
						if (delayStep > 0) {
							item.classList.add(`scroll-reveal-delay-${delayStep}`);
						}
						targets.add(item);
					});
				}
			} else {
				const cards = section.querySelectorAll('.modern-card');
				if (cards.length > 0) {
					for (const card of cards) {
						targets.add(card);
					}
				} else {
					const badgeRow = section.querySelector(':scope > div > .flex');
					if (badgeRow) {
						if (header) {
							badgeRow.classList.add('scroll-reveal-delay-1');
						}
						targets.add(badgeRow);
					} else {
						const container = section.querySelector(':scope > div');
						if (container && !header) {
							targets.add(container);
						}
					}
				}
			}
		}

		const footerContainer = document.querySelector('footer > div');
		if (footerContainer) {
			targets.add(footerContainer);
		}

		return Array.from(targets);
	}

	/**
	 * Marks an element as visible and settles its transition classes after reveal completes.
	 * @param {Element} el - Target element to reveal.
	 */
	function revealElement(el) {
		if (el.classList.contains('is-visible')) return;
		el.classList.add('is-visible');

		let settled = false;
		const settle = () => {
			if (settled) return;
			settled = true;
			el.classList.add('is-settled');
			el.removeEventListener('transitionend', onTransitionEnd);
		};

		const onTransitionEnd = (event) => {
			if (event.target === el && event.propertyName === 'opacity') {
				settle();
			}
		};

		el.addEventListener('transitionend', onTransitionEnd);
		setTimeout(settle, 850);
	}

	/**
	 * Initializes lightweight IntersectionObserver scroll-reveal animations
	 * while respecting prefers-reduced-motion.
	 */
	function initScrollReveal() {
		const targets = collectRevealTargets();
		if (targets.length === 0) return;

		const showAllImmediately = () => {
			for (const el of targets) {
				el.classList.remove('scroll-reveal-delay-1', 'scroll-reveal-delay-2');
				if (el.classList.contains('scroll-reveal')) {
					el.classList.add('is-visible', 'is-settled');
				}
			}
		};

		if (reducedMotionQuery?.matches || !('IntersectionObserver' in window)) {
			showAllImmediately();
			return;
		}

		const viewportHeight = window.innerHeight || document.documentElement?.clientHeight || 0;
		const revealCutoff = viewportHeight * 0.92;
		const elementsToObserve = [];

		for (const el of targets) {
			const rect = el.getBoundingClientRect();
			if (rect.top < revealCutoff) {
				el.classList.remove('scroll-reveal-delay-1', 'scroll-reveal-delay-2');
				if (el.classList.contains('scroll-reveal')) {
					el.classList.add('is-visible', 'is-settled');
				}
			} else {
				el.classList.add('scroll-reveal');
				elementsToObserve.push(el);
			}
		}

		if (elementsToObserve.length === 0) return;

		const observer = new window.IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (!entry.isIntersecting) continue;
					revealElement(entry.target);
					observer.unobserve(entry.target);
				}
			},
			{
				threshold: 0.05,
				rootMargin: '0px 0px -24px 0px',
			},
		);

		for (const el of elementsToObserve) {
			observer.observe(el);
		}

		// Ensure anchor jumps reveal any elements scrolled past above the fold
		window.addEventListener('hashchange', () => {
			const currentViewportHeight = window.innerHeight || document.documentElement?.clientHeight || 0;
			for (const el of elementsToObserve) {
				if (el.classList.contains('is-visible')) continue;
				if (el.getBoundingClientRect().top < currentViewportHeight) {
					revealElement(el);
					observer.unobserve(el);
				}
			}
		});

		// Reveal hidden containers immediately if a keyboard user tabs into a focusable descendant
		document.addEventListener('focusin', (event) => {
			const target = event.target;
			if (!target || typeof target.closest !== 'function') return;
			let hiddenReveal = target.closest('.scroll-reveal:not(.is-visible)');
			while (hiddenReveal) {
				revealElement(hiddenReveal);
				observer.unobserve(hiddenReveal);
				hiddenReveal = hiddenReveal.parentElement
					? hiddenReveal.parentElement.closest('.scroll-reveal:not(.is-visible)')
					: null;
			}
		});

		if (typeof reducedMotionQuery?.addEventListener === 'function') {
			reducedMotionQuery.addEventListener('change', (event) => {
				if (!event.matches) return;
				observer.disconnect();
				showAllImmediately();
			});
		}
	}

	initScrollReveal();

	// Typewriter Effect for the Hero Badge (starts after 1 second of load)
	(() => {
		const words = ['seconds.', 'clicks.', 'one go.'];
		const badge = document.getElementById('hero-typing-badge');
		if (!badge || reducedMotionQuery?.matches) return;

		let typewriterTimerId = null;
		let typewriterStopped = false;

		if (typeof reducedMotionQuery?.addEventListener === 'function') {
			reducedMotionQuery.addEventListener('change', (event) => {
				if (!event.matches) return;
				typewriterStopped = true;
				if (typewriterTimerId !== null) {
					clearTimeout(typewriterTimerId);
					typewriterTimerId = null;
				}
				badge.textContent = words[0];
			});
		}

		typewriterTimerId = setTimeout(() => {
			typewriterTimerId = null;
			if (typewriterStopped || reducedMotionQuery?.matches) {
				badge.textContent = words[0];
				return;
			}

			let wordIndex = 0;
			let charIndex = badge.textContent.length;
			let isDeleting = true;

			/**
			 * Sequentially types and deletes phrases in the hero badge.
			 * @returns {void}
			 */
			function type() {
				if (typewriterStopped || reducedMotionQuery?.matches) {
					badge.textContent = words[0];
					return;
				}
				const currentWord = words[wordIndex];
				const fullText = badge.textContent;

				if (isDeleting) {
					badge.textContent = fullText.slice(0, -1);
					if (badge.textContent === '') {
						isDeleting = false;
						charIndex = 0;
						typewriterTimerId = setTimeout(type, 300); // pause before typing next word
					} else {
						typewriterTimerId = setTimeout(type, 80);
					}
				} else {
					badge.textContent = currentWord.slice(0, charIndex + 1);
					charIndex++;
					if (charIndex === currentWord.length) {
						// finished typing word
						isDeleting = true;
						wordIndex = (wordIndex + 1) % words.length;
						typewriterTimerId = setTimeout(type, 3000); // wait 3 seconds before deleting
					} else {
						typewriterTimerId = setTimeout(type, 100);
					}
				}
			}

			type();
		}, 1000);
	})();
});
