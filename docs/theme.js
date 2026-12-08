(() => {
	const THEME_STORAGE_KEY = 'scrumHelperLandingTheme';
	const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

	let manualThemePreference = null;
	let hasUnpersistedManualOverride = false;
	let activeTheme = 'light';
	let boundMediaQueryList = null;
	let boundMediaChangeHandler = null;
	let boundStorageHandler = null;
	let boundDomReadyHandler = null;
	let boundToggleBtn = null;
	let boundToggleClickHandler = null;

	function isValidTheme(value) {
		return value === 'light' || value === 'dark';
	}

	function getStorage() {
		try {
			return window.localStorage || null;
		} catch {
			return null;
		}
	}

	function readStoredTheme() {
		try {
			const stored = getStorage()?.getItem(THEME_STORAGE_KEY);
			return isValidTheme(stored) ? stored : null;
		} catch {
			return null;
		}
	}

	function writeStoredTheme(theme) {
		try {
			const storage = getStorage();
			if (!storage) return false;
			storage.setItem(THEME_STORAGE_KEY, theme);
			return true;
		} catch {
			return false;
		}
	}

	function getMediaQueryList() {
		if (typeof window.matchMedia !== 'function') return null;
		try {
			return window.matchMedia(DARK_MEDIA_QUERY) || null;
		} catch {
			return null;
		}
	}

	function getSystemTheme(mql = getMediaQueryList()) {
		return mql?.matches ? 'dark' : 'light';
	}

	function syncToggleButton(theme) {
		const toggleBtn = document.getElementById('theme-toggle');
		if (!toggleBtn) return;

		const isDark = theme === 'dark';
		toggleBtn.setAttribute('aria-pressed', isDark ? 'true' : 'false');

		const moonIcon = toggleBtn.querySelector('.theme-icon-moon');
		const sunIcon = toggleBtn.querySelector('.theme-icon-sun');
		if (moonIcon && sunIcon) {
			moonIcon.classList.toggle('hidden', isDark);
			sunIcon.classList.toggle('hidden', !isDark);
		}
	}

	function applyTheme(theme) {
		const normalized = isValidTheme(theme) ? theme : 'light';
		activeTheme = normalized;

		const root = document.documentElement;
		if (root) {
			if (root.dataset.theme !== normalized) {
				root.dataset.theme = normalized;
			}
			const isDark = normalized === 'dark';
			if (root.classList.contains('dark') !== isDark) {
				root.classList.toggle('dark', isDark);
			}
		}

		syncToggleButton(normalized);
		return normalized;
	}

	function detachSystemThemeListener() {
		if (!boundMediaQueryList || !boundMediaChangeHandler) return;
		if (typeof boundMediaQueryList.removeEventListener === 'function') {
			boundMediaQueryList.removeEventListener('change', boundMediaChangeHandler);
		} else if (typeof boundMediaQueryList.removeListener === 'function') {
			boundMediaQueryList.removeListener(boundMediaChangeHandler);
		}
		boundMediaQueryList = null;
		boundMediaChangeHandler = null;
	}

	function attachSystemThemeListener(mql) {
		detachSystemThemeListener();
		if (!mql) return;

		const handleChange = (event) => {
			if (manualThemePreference !== null) return;
			const nextTheme = event?.matches ? 'dark' : 'light';
			applyTheme(nextTheme);
		};

		if (typeof mql.addEventListener === 'function') {
			mql.addEventListener('change', handleChange);
			boundMediaQueryList = mql;
			boundMediaChangeHandler = handleChange;
		} else if (typeof mql.addListener === 'function') {
			mql.addListener(handleChange);
			boundMediaQueryList = mql;
			boundMediaChangeHandler = handleChange;
		}
	}

	function detachStorageListener() {
		if (!boundStorageHandler || typeof window === 'undefined') return;
		window.removeEventListener('storage', boundStorageHandler);
		boundStorageHandler = null;
	}

	function handleStorageChange(event) {
		if (!event) return;
		const storage = getStorage();
		if (!storage || event.storageArea !== storage) return;
		if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
		if (hasUnpersistedManualOverride) return;

		let currentRaw;
		try {
			currentRaw = storage.getItem(THEME_STORAGE_KEY) ?? null;
		} catch {
			return;
		}

		// Clear events (key === null) represent removal of stored keys
		const expectedRaw = event.key === null ? null : (event.newValue ?? null);
		if (expectedRaw !== currentRaw) return;

		if (event.key === THEME_STORAGE_KEY && isValidTheme(currentRaw)) {
			manualThemePreference = currentRaw;
			applyTheme(currentRaw);
			return;
		}

		// Removed, cleared (key === null), or invalid cross-tab value: revert to system preference without rewriting storage
		manualThemePreference = null;
		applyTheme(getSystemTheme());
	}

	function attachStorageListener() {
		detachStorageListener();
		if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
		boundStorageHandler = handleStorageChange;
		window.addEventListener('storage', boundStorageHandler);
	}

	function detachDomReadyListener() {
		if (!boundDomReadyHandler || typeof document === 'undefined') return;
		document.removeEventListener('DOMContentLoaded', boundDomReadyHandler);
		boundDomReadyHandler = null;
	}

	function detachToggleListener() {
		if (boundToggleBtn && boundToggleClickHandler) {
			boundToggleBtn.removeEventListener('click', boundToggleClickHandler);
			delete boundToggleBtn.dataset.themeBound;
		}
		boundToggleBtn = null;
		boundToggleClickHandler = null;
	}

	function detachListeners() {
		detachSystemThemeListener();
		detachStorageListener();
		detachDomReadyListener();
		detachToggleListener();
	}

	function setManualTheme(theme) {
		if (!isValidTheme(theme)) return activeTheme;
		manualThemePreference = theme;
		if (readStoredTheme() === theme) {
			hasUnpersistedManualOverride = false;
		} else {
			hasUnpersistedManualOverride = !writeStoredTheme(theme);
		}
		return applyTheme(theme);
	}

	function toggleTheme() {
		const nextTheme = activeTheme === 'dark' ? 'light' : 'dark';
		return setManualTheme(nextTheme);
	}

	function initToggle() {
		detachDomReadyListener();
		const toggleBtn = document.getElementById('theme-toggle');
		if (!toggleBtn) return;

		syncToggleButton(activeTheme);
		if (boundToggleBtn === toggleBtn && toggleBtn.dataset.themeBound === 'true') return;

		detachToggleListener();
		toggleBtn.dataset.themeBound = 'true';
		boundToggleBtn = toggleBtn;
		boundToggleClickHandler = () => {
			toggleTheme();
		};
		toggleBtn.addEventListener('click', boundToggleClickHandler);
	}

	function initializeTheme() {
		manualThemePreference = readStoredTheme();
		hasUnpersistedManualOverride = false;
		const mql = getMediaQueryList();
		const preRenderedTheme = document.documentElement?.dataset?.theme;
		const fallbackTheme = mql ? getSystemTheme(mql) : isValidTheme(preRenderedTheme) ? preRenderedTheme : 'light';
		const initialTheme = manualThemePreference ?? fallbackTheme;
		applyTheme(initialTheme);
		attachSystemThemeListener(mql);
		attachStorageListener();
		return activeTheme;
	}

	function bindToggleOnReady() {
		detachDomReadyListener();
		if (typeof document === 'undefined') return;
		if (document.readyState === 'loading') {
			boundDomReadyHandler = initToggle;
			document.addEventListener('DOMContentLoaded', boundDomReadyHandler, { once: true });
		} else {
			initToggle();
		}
	}

	initializeTheme();
	bindToggleOnReady();

	const api = {
		THEME_STORAGE_KEY,
		initializeTheme,
		initToggle,
		toggleTheme,
		setManualTheme,
		applyTheme,
		readStoredTheme,
		getSystemTheme,
		getActiveTheme: () => activeTheme,
		getManualPreference: () => manualThemePreference,
		detachSystemThemeListener,
		detachStorageListener,
		detachListeners,
	};

	if (typeof module !== 'undefined' && module.exports) {
		module.exports = api;
	}
})();
