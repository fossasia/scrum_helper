/* global chrome, browser */

// Platform Registry to support dynamic pluggable platforms (GitHub, GitLab, ........)
window.PlatformRegistry = {
	platforms: {},
	register(id, helper) {
		this.platforms[id] = helper;
	},
	get(id) {
		return this.platforms[id] || null;
	},
};

function debounce(func, wait) {
	let timeout;
	return function (...args) {
		clearTimeout(timeout);
		timeout = setTimeout(() => func.apply(this, args), wait);
	};
}

// Utility: Detect if the current OS is macOS
function isMacOS() {
	if (typeof navigator === 'undefined') {
		return false;
	}

	if (navigator.userAgentData && typeof navigator.userAgentData.platform === 'string') {
		return navigator.userAgentData.platform.toLowerCase().includes('mac');
	}

	const platform = navigator.platform || '';
	if (navigator.maxTouchPoints && navigator.maxTouchPoints > 2 && /MacIntel/.test(platform)) {
		return true;
	}

	return /Mac/.test(platform);
}

function showShortcutNotification(messageKey, variant = 'info') {
	if (typeof chrome === 'undefined' || !chrome.i18n) {
		return;
	}

	const message = chrome.i18n.getMessage(messageKey);
	if (!message) {
		return;
	}

	window.scrumHelperToast?.(message, { duration: 2200, variant });
}

function setupButtonTooltips() {
	const mac = isMacOS();

	const generateTooltipEl = document.getElementById('generateReportTooltipText');
	if (generateTooltipEl) {
		const text = chrome?.i18n.getMessage('generateReportTooltip') || 'Ctrl+G';
		generateTooltipEl.textContent = mac ? text.replace('Ctrl', 'Cmd') : text;
	}

	const copyTooltipEl = document.getElementById('copyReportTooltipText');
	if (copyTooltipEl) {
		const text = chrome?.i18n.getMessage('copyReportTooltip') || 'Ctrl+Shift+Y';
		copyTooltipEl.textContent = mac ? text.replace('Ctrl', 'Cmd') : text;
	}

	const insertEmailTooltipEl = document.getElementById('insertInEmailTooltipText');
	if (insertEmailTooltipEl) {
		const text = chrome?.i18n.getMessage('insertInEmailTooltip') || 'Ctrl+Shift+M';
		insertEmailTooltipEl.textContent = mac ? text.replace('Ctrl', 'Cmd') : text;
	}
}

// scrumDateUtils comes from scrumHelper.js, which loads after popup.js in
// popup.html, so these helpers must only be called after DOMContentLoaded.
function getToday() {
	const today = new Date();
	return window.scrumDateUtils.formatLocalDate(today);
}

function getYesterday() {
	const today = new Date();
	const yesterday = new Date(today);
	yesterday.setDate(today.getDate() - 1);
	return window.scrumDateUtils.formatLocalDate(yesterday);
}

function getWeekAgo() {
	const today = new Date();
	const weekAgo = new Date(today);
	weekAgo.setDate(today.getDate() - 7);
	return window.scrumDateUtils.formatLocalDate(weekAgo);
}

function applyI18n() {
	document.querySelectorAll('[data-i18n]').forEach((el) => {
		const key = el.getAttribute('data-i18n');
		const message = browser.i18n.getMessage(key);
		if (message) {
			// Use innerHTML to support simple formatting like <b> in tooltips
			if (el.classList.contains('tooltip-bubble') || el.classList.contains('cache-info')) {
				el.innerHTML = sanitizeHtml(message);
			} else {
				el.textContent = message;
			}
		}
	});

	document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
		const key = el.getAttribute('data-i18n-placeholder');
		const message = browser.i18n.getMessage(key);
		if (message) {
			el.placeholder = message;
		}
	});

	document.querySelectorAll('[data-i18n-title]').forEach((el) => {
		const key = el.getAttribute('data-i18n-title');
		const message = browser.i18n.getMessage(key);
		if (message) {
			el.title = message;
		}
	});
}

document.addEventListener('DOMContentLoaded', () => {
	// Hide extension-only settings in Tauri
	if (window.isTauri) {
		const displayModeSec = document.getElementById('displayModeSectionContainer');
		if (displayModeSec) {
			displayModeSec.style.display = 'none';
		}
		const insertInEmailBtn = document.getElementById('insertInEmail');
		if (insertInEmailBtn) {
			const container = insertInEmailBtn.closest('.tooltip-container');
			if (container) {
				container.style.display = 'none';
			}
		}
		// Show Tauri-only SMTP features
		const mailSettingsToggle = document.getElementById('mailSettingsToggle');
		if (mailSettingsToggle) {
			mailSettingsToggle.style.display = 'flex';
		}
		const sendReportEmailContainer = document.getElementById('sendReportEmailContainer');
		if (sendReportEmailContainer) {
			sendReportEmailContainer.style.display = 'inline-block';
		}
	}

	// Apply translations as soon as the DOM is ready
	applyI18n();
	setupButtonTooltips();

	const body = document.body;
	const homeButton = document.getElementById('homeButton');
	const scrumHelperHeading = document.getElementById('scrumHelperHeading');
	const settingsToggle = document.getElementById('settingsToggle');
	const settingsIcon = document.getElementById('settingsIcon');
	const reportSection = document.getElementById('reportSection');
	const settingsSection = document.getElementById('settingsSection');

	let isSettingsVisible = false;
	let isMailSettingsVisible = false;
	const mailSettingsSection = document.getElementById('mailSettingsSection');
	const mailSettingsToggle = document.getElementById('mailSettingsToggle');
	const mailSettingsBackBtn = document.getElementById('mailSettingsBackBtn');
	const githubTokenInput = document.getElementById('githubToken');
	const toggleTokenBtn = document.getElementById('toggleTokenVisibility');
	const tokenEyeIcon = document.getElementById('tokenEyeIcon');
	const tokenPreview = document.getElementById('tokenPreview');
	let tokenVisible = false;

	// GitLab token elements
	const gitlabTokenInput = document.getElementById('gitlabToken');
	const toggleGitlabTokenBtn = document.getElementById('toggleGitlabTokenVisibility');
	const gitlabTokenEyeIcon = document.getElementById('gitlabTokenEyeIcon');
	let gitlabTokenVisible = false;

	const gitlabBaseInput = document.getElementById('gitlabBaseUrl');
	const applyGitlabBase = document.getElementById('applyGitlabBaseUrl');
	const gitlabBaseStatus = document.getElementById('gitlabApiBaseStatus');

	function showGitLabSettings(items) {
		const { apiBaseUrl, token } = resolveGitLabAccount(items);
		const base = apiBaseUrl === DEFAULT_GITLAB_API_BASE_URL ? '' : (apiBaseUrl ?? items.gitlabBaseUrl ?? '');
		gitlabBaseInput.value = base;
		gitlabTokenInput.value = token;
		gitlabTokenInput.dataset.gitlabApiBase = apiBaseUrl ?? '';
		gitlabTokenInput.disabled = !apiBaseUrl;
	}

	if (gitlabBaseInput && applyGitlabBase && gitlabBaseStatus && gitlabTokenInput) {
		applyGitlabBase.disabled = true;
		gitlabTokenInput.disabled = true;
		browser.storage.local
			.get(GITLAB_ACCOUNT_STORAGE_KEYS)
			.then(showGitLabSettings)
			.catch(() => {
				gitlabBaseStatus.textContent = browser.i18n.getMessage('gitlabApiBaseSaveFailed');
			})
			.finally(() => {
				applyGitlabBase.disabled = false;
			});
		gitlabBaseInput.addEventListener('input', () => {
			gitlabBaseStatus.textContent = '';
			const draft = normalizeGitLabApiBaseUrl(gitlabBaseInput.value);
			gitlabTokenInput.disabled = !draft || draft !== gitlabTokenInput.dataset.gitlabApiBase;
		});
		gitlabTokenInput.addEventListener('change', async () => {
			const apiBaseUrl = gitlabTokenInput.dataset.gitlabApiBase;
			const token = gitlabTokenInput.value.trim();
			gitlabTokenInput.value = token;
			try {
				await window.saveGitLabToken(apiBaseUrl, token);
			} catch {
				gitlabBaseStatus.textContent = browser.i18n.getMessage('gitlabApiBaseSaveFailed');
			}
		});

		applyGitlabBase.addEventListener('click', async () => {
			const apiBaseUrl = normalizeGitLabApiBaseUrl(gitlabBaseInput.value);
			gitlabBaseStatus.textContent = '';
			if (!apiBaseUrl) {
				gitlabBaseStatus.textContent = browser.i18n.getMessage('gitlabApiBaseInvalid');
				return;
			}

			applyGitlabBase.disabled = true;
			gitlabBaseInput.disabled = true;
			try {
				if (apiBaseUrl !== DEFAULT_GITLAB_API_BASE_URL && !window.isTauri) {
					const granted = await browser.permissions?.request(gitLabHostPermission(apiBaseUrl));
					if (!granted) {
						gitlabBaseStatus.textContent = browser.i18n.getMessage('gitlabApiBasePermissionDenied');
						return;
					}
				}
				if (apiBaseUrl !== DEFAULT_GITLAB_API_BASE_URL) {
					gitlabBaseStatus.textContent = browser.i18n.getMessage('gitlabApiBaseChecking');
					if (!(await isGitLabInstanceReachable(apiBaseUrl))) {
						gitlabBaseStatus.textContent = browser.i18n.getMessage('gitlabApiBaseUnreachable');
						return;
					}
				}
				const current = await loadGitLabAccount();
				if (apiBaseUrl !== current.apiBaseUrl) {
					await browser.storage.local.set({
						gitlabBaseUrl: apiBaseUrl,
						gitlabToken: '',
						gitlabTokenInstance: apiBaseUrl,
						gitlabCache: null,
						gitlabRepoCache: null,
						gitlabGroupName: '',
						useGitlabRepoFilter: false,
						selectedGitlabRepos: [],
					});
				}
				showGitLabSettings(await browser.storage.local.get(GITLAB_ACCOUNT_STORAGE_KEYS));
				gitlabBaseStatus.textContent = browser.i18n.getMessage('gitlabApiBaseApplied');
			} catch (error) {
				console.error('GitLab settings update failed:', error);
				gitlabBaseStatus.textContent = browser.i18n.getMessage('gitlabApiBaseSaveFailed');
			} finally {
				gitlabBaseInput.disabled = false;
				applyGitlabBase.disabled = false;
			}
		});
		document.getElementById('configureGitlabInstance')?.addEventListener('click', (event) => {
			event.stopPropagation();
			showGitLabInstanceSettings();
		});
	}

	// Codeberg elements
	let lastPlatform = '';
	const codebergTokenInput = document.getElementById('codebergToken');
	const codebergApiBaseUrlInput = document.getElementById('codebergApiBaseUrl');
	const toggleCodebergTokenBtn = document.getElementById('toggleCodebergTokenVisibility');
	const codebergTokenEyeIcon = document.getElementById('codebergTokenEyeIcon');
	let codebergTokenVisible = false;

	const orgInput = document.getElementById('orgInput');

	const platformSelect = document.getElementById('platformSelect');
	const usernameLabel = document.getElementById('usernameLabel');
	const platformUsername = document.getElementById('platformUsername');

	function getActivePlatformHelper() {
		const platform = platformSelect?.value || 'github';
		return window.PlatformRegistry.get(platform);
	}

	function checkTokenForFilter() {
		const helper = getActivePlatformHelper();
		if (helper && helper.checkTokenForFilter) {
			helper.checkTokenForFilter();
		}
	}

	let onlyPrsWarningTimeout = null;
	function showOnlyPrsWarningForShowCommits({ animate = false, durationMs = 4000 } = {}) {
		const warningEl = document.getElementById('onlyPrsRequiredWarningForShowCommits');
		if (!warningEl) return;

		warningEl.classList.remove('hidden');
		if (animate) {
			window.shakeElement ? window.shakeElement(warningEl, 620) : warningEl.classList.add('shake-animation');
		}

		if (onlyPrsWarningTimeout) {
			clearTimeout(onlyPrsWarningTimeout);
		}
		onlyPrsWarningTimeout = setTimeout(() => {
			warningEl.classList.add('hidden');
		}, durationMs);
	}

	function checkOnlyPrsForShowCommits({ showWarning = false, animateWarning = false, warningDurationMs = 4000 } = {}) {
		const showCommits = document.getElementById('showCommits');
		const onlyPRs = document.getElementById('onlyPRs');
		if (!showCommits || !onlyPRs) return false;

		if (showCommits.checked && !onlyPRs.checked) {
			showCommits.checked = false;
			browser?.storage.local.set({ showCommits: false });
			if (showWarning) {
				showOnlyPrsWarningForShowCommits({
					animate: animateWarning,
					durationMs: warningDurationMs,
				});
			}
			return false;
		}

		// Hide the warning if conditions are met
		const warningEl = document.getElementById('onlyPrsRequiredWarningForShowCommits');
		if (warningEl) {
			if (onlyPrsWarningTimeout) {
				clearTimeout(onlyPrsWarningTimeout);
				onlyPrsWarningTimeout = null;
			}
			warningEl.classList.add('hidden');
		}
		return true;
	}

	function checkTokenForShowCommits(options) {
		const helper = getActivePlatformHelper();
		if (helper && helper.checkTokenForShowCommits) {
			helper.checkTokenForShowCommits(options);
		}
	}

	function checkTokenForMergedPRs(options) {
		const helper = getActivePlatformHelper();
		if (helper && helper.checkTokenForMergedPRs) {
			helper.checkTokenForMergedPRs(options);
		}
	}

	let nextPlansWarningTimeout = null;
	function showTokenWarningForNextPlans({
		animate = false,
		durationMs = 4000,
		msgKey = 'tokenRequiredNextPlansWarning',
	} = {}) {
		const tokenWarning = document.getElementById('tokenWarningForNextPlans');
		if (!tokenWarning) return;

		const span = tokenWarning.querySelector('span') || tokenWarning;
		const msg = chrome?.i18n.getMessage(msgKey);
		if (msg) span.textContent = msg;

		tokenWarning.classList.remove('hidden');
		if (animate) {
			window.shakeElement ? window.shakeElement(tokenWarning, 620) : tokenWarning.classList.add('shake-animation');
		}
		if (nextPlansWarningTimeout) {
			clearTimeout(nextPlansWarningTimeout);
		}
		nextPlansWarningTimeout = setTimeout(() => {
			tokenWarning.classList.add('hidden');
		}, durationMs);
	}

	function checkTokenForNextPlans({
		showWarning = false,
		animateWarning = false,
		warningDurationMs = 4000,
		persistState = false,
	} = {}) {
		const includeNextPlans = document.getElementById('includeNextPlans');
		if (!includeNextPlans) return;

		const githubCheck = document.getElementById('platformCheck-github');
		const gitlabCheck = document.getElementById('platformCheck-gitlab');
		const codebergCheck = document.getElementById('platformCheck-codeberg');
		const primaryPlatform = platformSelect?.value || 'github';

		const isGithubActive = githubCheck ? githubCheck.checked : primaryPlatform === 'github';
		const isGitlabActive = gitlabCheck ? gitlabCheck.checked : primaryPlatform === 'gitlab';
		const isCodebergActive = codebergCheck ? codebergCheck.checked : primaryPlatform === 'codeberg';

		const hasGithubToken = !!githubTokenInput?.value.trim();
		const hasGitlabToken = !!gitlabTokenInput?.value.trim();
		const hasCodebergToken = !!codebergTokenInput?.value.trim();

		const hasValidToken =
			(isGithubActive && hasGithubToken) ||
			(isGitlabActive && hasGitlabToken) ||
			(isCodebergActive && hasCodebergToken);
		const tokenWarning = document.getElementById('tokenWarningForNextPlans');

		if (includeNextPlans.checked && !hasValidToken) {
			includeNextPlans.checked = false;
			if (persistState) {
				browser.storage.local.set({ includeNextPlans: false });
			}
			const container = document.getElementById('assignedIssuesSelector');
			if (container) {
				container.style.display = 'none';
				container.classList.add('hidden');
			}
			if (showWarning) {
				const msgKey =
					isCodebergActive && !isGithubActive && !isGitlabActive
						? 'tokenRequiredNextPlansWarningCodeberg'
						: isGitlabActive && !isGithubActive
							? 'tokenRequiredNextPlansWarningGitLab'
							: 'tokenRequiredNextPlansWarning';
				showTokenWarningForNextPlans({
					animate: animateWarning,
					durationMs: warningDurationMs,
					msgKey,
				});
			}
			return;
		}

		if (hasValidToken && tokenWarning) {
			if (nextPlansWarningTimeout) {
				clearTimeout(nextPlansWarningTimeout);
				nextPlansWarningTimeout = null;
			}
			tokenWarning.classList.add('hidden');
		}

		if (persistState && includeNextPlans.checked) {
			browser.storage.local.set({ includeNextPlans: true });
		}
	}

	window.showRegenerateNotice = function () {
		const scrumReport = document.getElementById('scrumReport');
		const notice = document.getElementById('regenerateNotice');
		if (!scrumReport || !notice) return;

		// Check if a report is currently displayed (not empty and not a placeholder/cache cleared message)
		const hasReport = scrumReport.textContent.trim().length > 0 && scrumReport.dataset.copyPlaceholder !== 'true';
		if (hasReport) {
			notice.classList.remove('hidden');
		}
	};

	window.hideRegenerateNotice = function () {
		const notice = document.getElementById('regenerateNotice');
		if (notice) {
			notice.classList.add('hidden');
		}
	};

	function applyTheme(isDark) {
		body.classList.toggle('dark-mode', isDark);
		if (settingsIcon) {
			settingsIcon.src = isDark ? 'icons/settings-night.png' : 'icons/settings-light.png';
		}
		if (typeof renderTokenPreview === 'function') {
			renderTokenPreview();
		}
	}

	if (typeof window.matchMedia === 'function') {
		const colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
		applyTheme(colorSchemeQuery.matches);
		colorSchemeQuery.addEventListener('change', (e) => {
			applyTheme(e.matches);
		});
	}

	if (toggleTokenBtn && githubTokenInput) {
		toggleTokenBtn.addEventListener('click', () => {
			tokenVisible = !tokenVisible;
			githubTokenInput.type = tokenVisible ? 'text' : 'password';

			if (tokenEyeIcon) {
				tokenEyeIcon.className = tokenVisible ? 'fa fa-eye-slash text-gray-600' : 'fa fa-eye text-gray-600';
				tokenEyeIcon.classList.add('eye-animating');
				setTimeout(() => tokenEyeIcon.classList.remove('eye-animating'), 400);
			}

			githubTokenInput.classList.add('token-animating');
			setTimeout(() => githubTokenInput.classList.remove('token-animating'), 300);
		});
	}

	// GitLab token visibility toggle
	if (toggleGitlabTokenBtn && gitlabTokenInput) {
		toggleGitlabTokenBtn.addEventListener('click', () => {
			gitlabTokenVisible = !gitlabTokenVisible;
			gitlabTokenInput.type = gitlabTokenVisible ? 'text' : 'password';

			if (gitlabTokenEyeIcon) {
				gitlabTokenEyeIcon.className = gitlabTokenVisible ? 'fa fa-eye-slash text-gray-600' : 'fa fa-eye text-gray-600';
				gitlabTokenEyeIcon.classList.add('eye-animating');
				setTimeout(() => gitlabTokenEyeIcon.classList.remove('eye-animating'), 400);
			}

			gitlabTokenInput.classList.add('token-animating');
			setTimeout(() => gitlabTokenInput.classList.remove('token-animating'), 300);
		});
	}

	// SMTP password visibility toggle
	const smtpPasswordInput = document.getElementById('smtpPassword');
	const toggleSmtpPasswordBtn = document.getElementById('toggleSmtpPasswordVisibility');
	const smtpPasswordEyeIcon = document.getElementById('smtpPasswordEyeIcon');
	let smtpPasswordVisible = false;

	if (toggleSmtpPasswordBtn && smtpPasswordInput) {
		toggleSmtpPasswordBtn.addEventListener('click', () => {
			smtpPasswordVisible = !smtpPasswordVisible;
			smtpPasswordInput.type = smtpPasswordVisible ? 'text' : 'password';

			if (smtpPasswordEyeIcon) {
				smtpPasswordEyeIcon.className = smtpPasswordVisible
					? 'fa fa-eye-slash text-gray-600'
					: 'fa fa-eye text-gray-600';
				smtpPasswordEyeIcon.classList.add('eye-animating');
				setTimeout(() => smtpPasswordEyeIcon.classList.remove('eye-animating'), 400);
			}

			smtpPasswordInput.classList.add('token-animating');
			setTimeout(() => smtpPasswordInput.classList.remove('token-animating'), 300);
		});
	}

	// SMTP Preset button event listeners
	const presetGmailBtn = document.getElementById('presetGmail');
	const presetOutlookBtn = document.getElementById('presetOutlook');
	const presetYahooBtn = document.getElementById('presetYahoo');
	const smtpServerInput = document.getElementById('smtpServer');
	const smtpPortInput = document.getElementById('smtpPort');

	function setSmtpPreset(host, port) {
		if (smtpServerInput) {
			smtpServerInput.value = host;
		}
		if (smtpPortInput) {
			smtpPortInput.value = port;
		}
		browser.storage.local.set({
			smtpServer: host,
			smtpPort: String(port),
		});
	}

	if (presetGmailBtn) {
		presetGmailBtn.addEventListener('click', () => setSmtpPreset('smtp.gmail.com', 587));
	}
	if (presetOutlookBtn) {
		presetOutlookBtn.addEventListener('click', () => setSmtpPreset('smtp.office365.com', 587));
	}
	if (presetYahooBtn) {
		presetYahooBtn.addEventListener('click', () => setSmtpPreset('smtp.mail.yahoo.com', 587));
	}

	// Codeberg token visibility toggle
	if (toggleCodebergTokenBtn && codebergTokenInput) {
		toggleCodebergTokenBtn.addEventListener('click', () => {
			codebergTokenVisible = !codebergTokenVisible;
			codebergTokenInput.type = codebergTokenVisible ? 'text' : 'password';

			codebergTokenEyeIcon.classList.add('eye-animating');
			setTimeout(() => codebergTokenEyeIcon.classList.remove('eye-animating'), 400);
			codebergTokenEyeIcon.className = codebergTokenVisible
				? 'fa fa-eye-slash text-gray-600'
				: 'fa fa-eye text-gray-600';

			codebergTokenInput.classList.add('token-animating');
			setTimeout(() => codebergTokenInput.classList.remove('token-animating'), 300);
		});
	}

	githubTokenInput.addEventListener('input', () => checkTokenForFilter());
	githubTokenInput.addEventListener('input', () => checkTokenForShowCommits({ persistState: false }));
	githubTokenInput.addEventListener('input', () => checkTokenForMergedPRs({ persistState: false }));
	githubTokenInput.addEventListener('input', () => checkTokenForNextPlans({ persistState: false }));
	if (gitlabTokenInput) {
		gitlabTokenInput.addEventListener('input', () => {
			const warning = document.getElementById('tokenWarningForGitlabFilter');
			if (gitlabTokenInput.value.trim() !== '' && warning) {
				warning.classList.add('hidden');
			}
		});
		gitlabTokenInput.addEventListener('input', () => checkTokenForShowCommits({ persistState: false }));
		gitlabTokenInput.addEventListener('input', () => checkTokenForNextPlans({ persistState: false }));
	}
	if (codebergTokenInput) {
		codebergTokenInput.addEventListener('input', () => checkTokenForShowCommits({ persistState: false }));
		codebergTokenInput.addEventListener('input', () => checkTokenForNextPlans({ persistState: false }));
	}

	function renderTokenPreview() {
		if (!tokenPreview || !githubTokenInput) return;
		tokenPreview.textContent = '';
		const value = githubTokenInput.value;
		const isDark = document.body.classList.contains('dark-mode');
		for (let i = 0; i < value.length; i++) {
			const charBox = document.createElement('span');
			charBox.className = 'token-preview-char' + (isDark ? ' dark-mode' : '');
			if (tokenVisible) {
				charBox.textContent = value[i];
			} else {
				const dot = document.createElement('span');
				dot.className = 'token-preview-dot' + (isDark ? ' dark-mode' : '');
				charBox.appendChild(dot);
			}
			tokenPreview.appendChild(charBox);
			setTimeout(() => charBox.classList.add('flip'), 10 + i * 30);
		}
	}

	browser.storage.local.remove(['enableToggle']).then(() => {
		initializePopup();
		checkTokenForFilter();
		checkOnlyPrsForShowCommits({ showWarning: false });
		checkTokenForShowCommits();
		if (window.loadAssignedIssues) {
			window.loadAssignedIssues();
		}
	});

	browser.storage.onChanged.addListener((changes, namespace) => {
		console.log(
			'[DEBUG] Storage changed:',
			typeof logRedaction === 'function' ? logRedaction(changes) : changes,
			namespace,
		);
		if (namespace === 'local' && (changes.gitlabBaseUrl || changes.gitlabToken || changes.gitlabTokenInstance)) {
			if (window.gitlabHelper) window.gitlabHelper.invalidated = true;
			if (changes.gitlabBaseUrl && gitlabBaseInput && gitlabTokenInput) {
				browser.storage.local.get([...GITLAB_ACCOUNT_STORAGE_KEYS, 'gitlabGroupName']).then((items) => {
					showGitLabSettings(items);
					const group = document.getElementById('gitlabGroupInput');
					if (group) group.value = items.gitlabGroupName || '';
				});
			}
			browser.storage.local.get(['platform', 'selectedPlatforms']).then(({ platform, selectedPlatforms }) => {
				if (!(selectedPlatforms ?? [platform]).includes('gitlab')) return;
				const preview = document.getElementById('scrumReport');
				if (preview) preview.textContent = '';
				updateCopyButtonState();
				window.showRegenerateNotice?.();
			});
		}
		if (changes.startingDate || changes.endingDate) {
			console.log('[POPUP-DEBUG] Date changed in storage, triggering repo fetch.', {
				startingDate: changes.startingDate?.newValue,
				endingDate: changes.endingDate?.newValue,
			});
			if (window.triggerRepoFetchIfEnabled) {
				window.triggerRepoFetchIfEnabled();
			}
		}
		if (
			changes.useRepoFilter ||
			changes.selectedRepos ||
			changes.useGitlabRepoFilter ||
			changes.selectedGitlabRepos ||
			changes.githubToken ||
			changes.gitlabToken ||
			changes.gitlabTokenInstance ||
			changes.gitlabBaseUrl ||
			changes.codebergToken ||
			changes.githubUsername ||
			changes.gitlabUsername ||
			changes.codebergUsername ||
			changes.codebergApiBaseUrl ||
			changes.platformUsername
		) {
			if (window.loadAssignedIssues) {
				window.loadAssignedIssues();
			}
		}
	});

	function storageLocalGet(keys) {
		return browser.storage.local.get(keys).catch((err) => {
			console.error('Storage access failed:', err);
			return {};
		});
	}

	function parsePositiveInt(value) {
		const n = Number.parseInt(value, 10);
		return Number.isSafeInteger(n) && n > 0 ? n : null;
	}

	function setGenerateButtonLoading(generateBtn, isLoading) {
		if (!generateBtn) return;
		if (!isLoading) return;

		const icon = generateBtn.querySelector('i');
		const span = generateBtn.querySelector('span');
		if (icon) icon.className = 'fa fa-spinner fa-spin';
		if (span) span.textContent = browser.i18n.getMessage('generatingButton') || 'Generating...';
		generateBtn.disabled = true;
	}

	function setSendEmailButtonLoading(btn, isLoading) {
		if (!btn) return;
		btn.replaceChildren();
		if (isLoading) {
			const icon = document.createElement('i');
			icon.className = 'fa fa-spinner fa-spin';
			btn.appendChild(icon);

			const msg = browser.i18n.getMessage('sendingButton') || 'Sending...';
			btn.appendChild(document.createTextNode(' ' + msg));
			btn.disabled = true;
		} else {
			const icon = document.createElement('i');
			icon.className = 'fa fa-paper-plane';
			btn.appendChild(icon);

			const msg = browser.i18n.getMessage('sendEmailButton') || 'Send Email';
			const span = document.createElement('span');
			span.textContent = msg;
			btn.appendChild(document.createTextNode(' '));
			btn.appendChild(span);
			btn.disabled = false;
		}
	}

	function updateGenerateButtonState() {
		const generateBtn = document.getElementById('generateReport');
		if (!generateBtn) {
			return;
		}

		const platformUsername = document.getElementById('platformUsername');

		const applyGenerateButtonState = () => {
			if (!generateBtn.classList.contains('loading')) {
				generateBtn.disabled = false;
			}
		};

		const inputsToBind = [
			platformUsername,
			document.getElementById('githubUsername'),
			document.getElementById('gitlabUsername'),
			document.getElementById('codebergUsername'),
			document.getElementById('dropdown-githubUsername'),
			document.getElementById('dropdown-gitlabUsername'),
			document.getElementById('dropdown-codebergUsername'),
		].filter(Boolean);

		inputsToBind.forEach((inp) => {
			if (!inp.dataset.generateButtonStateBound) {
				inp.addEventListener('input', applyGenerateButtonState);
				inp.addEventListener('change', applyGenerateButtonState);
				inp.dataset.generateButtonStateBound = 'true';
			}
		});

		if (!generateBtn.dataset.generateButtonStateObserved && typeof MutationObserver !== 'undefined') {
			const observer = new MutationObserver(() => {
				applyGenerateButtonState();
			});

			observer.observe(generateBtn, {
				attributes: true,
				attributeFilter: ['disabled'],
			});

			generateBtn.dataset.generateButtonStateObserved = 'true';
		}

		applyGenerateButtonState();
	}

	window.updateGenerateButtonState = updateGenerateButtonState;
	window.updateCopyButtonState = updateCopyButtonState;

	function updateCopyButtonState() {
		const copyBtn = document.getElementById('copyReport');
		const scrumReport = document.getElementById('scrumReport');
		if (!copyBtn || !scrumReport) {
			return;
		}

		const textContent = scrumReport.textContent;
		const cacheClearedText =
			(typeof browser !== 'undefined' && browser.i18n ? browser.i18n.getMessage('cacheClearedMessage') : null) ||
			(typeof chrome !== 'undefined' && chrome.i18n ? chrome.i18n.getMessage('cacheClearedMessage') : null) ||
			'Cache cleared successfully. Click "Generate" to fetch fresh data.';

		if (textContent === cacheClearedText) {
			scrumReport.dataset.copyPlaceholder = 'true';
		}

		const isDisabled = scrumReport.dataset.copyPlaceholder === 'true' || !scrumReport.textContent.trim();
		copyBtn.disabled = isDisabled;
		const sendReportEmail = document.getElementById('sendReportEmail');
		if (sendReportEmail) {
			sendReportEmail.disabled = isDisabled;
		}
	}

	async function bootstrapScrumReportOnPopupLoad(generateBtn) {
		console.log('[BOOTSTRAP] bootstrapScrumReportOnPopupLoad called');

		if (typeof window.generateScrumReport !== 'function') {
			return;
		}

		const scrumReport = document.getElementById('scrumReport');
		if (!scrumReport) {
			return;
		}

		const storage = await storageLocalGet([
			'platform',
			'selectedPlatforms',
			'cacheInput',
			'githubCache',
			'gitlabCache',
			...GITLAB_ACCOUNT_STORAGE_KEYS,
			'codebergCache',
			'githubUsername',
			'gitlabUsername',
			'codebergUsername',
			'platformUsername',
			'useRepoFilter',
			'selectedRepos',
			'useGitlabRepoFilter',
			'selectedGitlabRepos',
			'orgName',
			'gitlabGroupName',
			'showCommits',
			'onlyIssues',
			'onlyPRs',
			'onlyRevPRs',
			'onlyMergedPRs',
			'includeUpdatedPRs',
			'includeUpdatedIssues',
			'includeNextPlans',
			'includeBlockers',
			'selectedTimeframe',
			'yesterdayContribution',
			'weeklyContribution',
			'startingDate',
			'endingDate',
			'lastScrumReportHtml',
			'lastScrumReportPlatform',
			'lastScrumReportCacheKey',
			'lastScrumReportUsername',
			'lastScrumReportIdentity',
			'githubLastScrumReportHtml',
			'gitlabLastScrumReportHtml',
			'codebergLastScrumReportHtml',
		]);

		const ttlMinutes = parsePositiveInt(storage.cacheInput) ?? 10;
		const ttlMs = ttlMinutes * 60 * 1000;

		const activePlatforms = (
			Array.isArray(storage.selectedPlatforms) ? storage.selectedPlatforms : storage.platform ? [storage.platform] : []
		)
			.slice()
			.sort();

		if (activePlatforms.length === 0) {
			if (generateBtn) generateBtn.disabled = false;
			return;
		}

		const hasAllUsernames = activePlatforms.every((p) => {
			const u = storage[`${p}Username`] || (p === storage.platform ? storage.platformUsername : '');
			return Boolean(u?.trim());
		});
		if (!hasAllUsernames) {
			if (generateBtn) generateBtn.disabled = false;
			return;
		}

		const platformCaches = {
			github: storage.githubCache,
			gitlab: storage.gitlabCache,
			codeberg: storage.codebergCache,
		};

		const gitlabAccount = activePlatforms.includes('gitlab') ? resolveGitLabAccount(storage) : null;
		const currentIdentity = window.reportIdentityUtils?.buildReportIdentity({
			...storage,
			gitlabAccountKey: gitlabAccount ? await getGitLabAccountKey(gitlabAccount) : null,
		});
		const persistedIdentity = storage.lastScrumReportIdentity;
		let lastScrumReportHtml = storage.lastScrumReportHtml;
		if (!lastScrumReportHtml && activePlatforms.length === 1) {
			const p = activePlatforms[0];
			lastScrumReportHtml = storage[`${p}LastScrumReportHtml`];
		}
		const reportEmpty = !scrumReport.innerHTML || !scrumReport.innerHTML.trim();

		let isMatch = false;
		if (persistedIdentity && currentIdentity) {
			isMatch = window.reportIdentityUtils.isIdentityMatch(persistedIdentity, currentIdentity);
		} else if (!gitlabAccount && (!storage.selectedPlatforms || storage.selectedPlatforms.length <= 1)) {
			// Legacy fallback for single-platform reports
			const activePlatform = storage.platform || 'github';
			const legacyExpectedUser = storage[`${activePlatform}Username`] || storage.platformUsername;
			const isLegacyUserMatch = storage.lastScrumReportUsername
				? storage.lastScrumReportUsername === legacyExpectedUser
				: storage.lastScrumReportCacheKey &&
					legacyExpectedUser &&
					storage.lastScrumReportCacheKey.startsWith(`${legacyExpectedUser}-`);
			const legacyCacheKey = platformCaches[activePlatform]?.cacheKey ?? null;
			const legacyUpdatedFiltersDisabled =
				activePlatform === 'github' && (storage.includeUpdatedPRs === false || storage.includeUpdatedIssues === false);
			isMatch =
				!legacyUpdatedFiltersDisabled &&
				(!storage.lastScrumReportCacheKey || storage.lastScrumReportCacheKey === legacyCacheKey) &&
				Boolean(isLegacyUserMatch);
		}

		const allCachesValid = window.reportIdentityUtils?.areActivePlatformCachesValid
			? window.reportIdentityUtils.areActivePlatformCachesValid(
					activePlatforms,
					platformCaches,
					ttlMs,
					currentIdentity?.usernames,
				)
			: false;

		if (isMatch && gitlabAccount) {
			try {
				await ensureGitLabAccess(gitlabAccount.apiBaseUrl);
				isMatch = await isGitLabAccountCurrent(gitlabAccount);
			} catch {
				isMatch = false;
			}
		}

		if (reportEmpty && lastScrumReportHtml && isMatch) {
			scrumReport.innerHTML = sanitizeHtml(lastScrumReportHtml);
			delete scrumReport.dataset.copyPlaceholder;
			updateCopyButtonState();

			if (allCachesValid) {
				if (generateBtn) generateBtn.disabled = false;
				return;
			}
		}

		if (generateBtn) setGenerateButtonLoading(generateBtn, true);
		window.generateScrumReport();
	}

	function initializePopup() {
		browser.storage.local.get(['platform', 'platformUsername']).then((result) => {
			if (result.platformUsername && result.platform) {
				const platformUsernameKey = `${result.platform}Username`;
				browser.storage.local.set({ [platformUsernameKey]: result.platformUsername });
				browser.storage.local.remove(['platformUsername']);
				console.log(`[MIGRATION] Migrated platformUsername to ${platformUsernameKey}`);
			}
		});

		// Restore all persistent fields immediately on DOMContentLoaded
		const projectNameInput = document.getElementById('projectName');
		const orgInput = document.getElementById('orgInput');
		const userReasonInput = document.getElementById('userReason');
		const showOpenLabelCheckbox = document.getElementById('showOpenLabel');
		const showCommitsCheckbox = document.getElementById('showCommits');
		const onlyIssuesCheckbox = document.getElementById('onlyIssues');
		const onlyPRsCheckbox = document.getElementById('onlyPRs');
		const onlyRevPRsCheckbox = document.getElementById('onlyRevPRs');
		const onlyMergedPRsCheckbox = document.getElementById('onlyMergedPRs');
		const includeUpdatedPRsCheckbox = document.getElementById('includeUpdatedPRs');
		const includeUpdatedIssuesCheckbox = document.getElementById('includeUpdatedIssues');
		const includeNextPlansCheckbox = document.getElementById('includeNextPlans');

		const githubTokenInput = document.getElementById('githubToken');
		const cacheInput = document.getElementById('cacheInput');
		const yesterdayRadio = document.getElementById('yesterdayContribution');
		const weeklyRadio = document.getElementById('weeklyContribution');
		const startingDateInput = document.getElementById('startingDate');
		const endingDateInput = document.getElementById('endingDate');
		const platformUsername = document.getElementById('platformUsername');
		const usernameError = document.getElementById('usernameError');
		const githubUsernameInput = document.getElementById('githubUsername');
		const gitlabUsernameInput = document.getElementById('gitlabUsername');
		const codebergUsernameInput = document.getElementById('codebergUsername');
		const gitlabGroupInput = document.getElementById('gitlabGroupInput');

		browser.storage.local
			.get([
				'projectName',
				'orgName',
				'gitlabGroupName',
				'userReason',
				'showOpenLabel',
				'showCommits',
				'githubToken',
				'cacheInput',
				'onlyIssues',
				'onlyPRs',
				'onlyRevPRs',
				'onlyMergedPRs',
				'includeUpdatedPRs',
				'includeUpdatedIssues',
				'includeNextPlans',
				'yesterdayContribution',
				'weeklyContribution',
				'startingDate',
				'endingDate',
				'selectedTimeframe',
				'selectedPlatforms',
				'platform',
				'githubUsername',
				'gitlabUsername',
				'codebergUsername',
				'codebergToken',
				'codebergApiBaseUrl',
			])
			.then((result) => {
				if (result.projectName) projectNameInput.value = result.projectName;
				if (result.orgName) orgInput.value = result.orgName;
				if (githubUsernameInput && result.githubUsername) githubUsernameInput.value = result.githubUsername;
				if (gitlabUsernameInput && result.gitlabUsername) gitlabUsernameInput.value = result.gitlabUsername;
				if (codebergUsernameInput && result.codebergUsername) codebergUsernameInput.value = result.codebergUsername;
				const dropdownGh = document.getElementById('dropdown-githubUsername');
				const dropdownGl = document.getElementById('dropdown-gitlabUsername');
				const dropdownCb = document.getElementById('dropdown-codebergUsername');
				if (dropdownGh && result.githubUsername) dropdownGh.value = result.githubUsername;
				if (dropdownGl && result.gitlabUsername) dropdownGl.value = result.gitlabUsername;
				if (dropdownCb && result.codebergUsername) dropdownCb.value = result.codebergUsername;
				if (gitlabGroupInput) {
					gitlabGroupInput.value = result.gitlabGroupName ?? (result.platform === 'gitlab' ? result.orgName : '') ?? '';
				}
				if (result.userReason) userReasonInput.value = result.userReason;
				if (typeof result.showOpenLabel !== 'undefined') {
					showOpenLabelCheckbox.checked = result.showOpenLabel;
				} else {
					showOpenLabelCheckbox.checked = true; // Default to true for new users
				}
				if (typeof result.showCommits !== 'undefined') showCommitsCheckbox.checked = result.showCommits;
				if (typeof result.onlyIssues !== 'undefined') {
					onlyIssuesCheckbox.checked = result.onlyIssues;
				} else {
					onlyIssuesCheckbox.checked = true;
				}
				if (typeof result.onlyPRs !== 'undefined') {
					onlyPRsCheckbox.checked = result.onlyPRs;
				} else {
					onlyPRsCheckbox.checked = true;
				}
				if (typeof result.onlyRevPRs !== 'undefined') {
					onlyRevPRsCheckbox.checked = result.onlyRevPRs;
				} else {
					onlyRevPRsCheckbox.checked = true;
				}
				if (typeof result.onlyMergedPRs !== 'undefined') {
					onlyMergedPRsCheckbox.checked = result.onlyMergedPRs;
				} else {
					onlyMergedPRsCheckbox.checked = true;
				}
				if (typeof result.includeUpdatedPRs !== 'undefined') {
					includeUpdatedPRsCheckbox.checked = result.includeUpdatedPRs;
				} else {
					includeUpdatedPRsCheckbox.checked = true;
				}
				if (typeof result.includeUpdatedIssues !== 'undefined') {
					includeUpdatedIssuesCheckbox.checked = result.includeUpdatedIssues;
				} else {
					includeUpdatedIssuesCheckbox.checked = true;
				}
				if (typeof result.includeNextPlans !== 'undefined') {
					includeNextPlansCheckbox.checked = result.includeNextPlans;
				} else {
					includeNextPlansCheckbox.checked = true;
				}
				if (result.githubToken) githubTokenInput.value = result.githubToken;
				if (result.cacheInput) cacheInput.value = result.cacheInput;
				if (typeof result.yesterdayContribution !== 'undefined') yesterdayRadio.checked = result.yesterdayContribution;
				if (typeof result.weeklyContribution !== 'undefined') weeklyRadio.checked = result.weeklyContribution;
				if (result.startingDate) startingDateInput.value = result.startingDate;
				if (result.endingDate) endingDateInput.value = result.endingDate;
				const wasNormalizedOnLoad = window.scrumDateRangeUtils.normalizeDateRangeValues(
					startingDateInput,
					endingDateInput,
				);
				if (wasNormalizedOnLoad) {
					window.scrumDateRangeUtils.persistDateRange(startingDateInput, endingDateInput);
				}

				if (codebergTokenInput && result.codebergToken) codebergTokenInput.value = result.codebergToken;
				if (codebergApiBaseUrlInput)
					codebergApiBaseUrlInput.value = result.codebergApiBaseUrl || 'https://codeberg.org/api/v1';

				// Load platform-specific username
				const platform = result.platform || 'github';
				lastPlatform = platform;
				const platformUsernameKey = `${platform}Username`;
				if (platformUsername) {
					platformUsername.value = result[platformUsernameKey] || result.githubUsername || '';
				}
				window.updateGenerateButtonState && window.updateGenerateButtonState();
				checkOnlyPrsForShowCommits({ showWarning: false });
				checkTokenForShowCommits();
				checkTokenForMergedPRs();
				checkTokenForNextPlans();
				if (includeNextPlansCheckbox && includeNextPlansCheckbox.checked && window.loadAssignedIssues) {
					window.loadAssignedIssues();
				}
			});

		function dismissShortcutTooltipFocus(el) {
			el?.blur?.();
		}

		// Button setup
		const generateBtn = document.getElementById('generateReport');
		const copyBtn = document.getElementById('copyReport');
		const insertBtn = document.getElementById('insertInEmail');

		updateCopyButtonState();

		const scrumReportEl = document.getElementById('scrumReport');
		if (scrumReportEl) {
			scrumReportEl.addEventListener('input', () => {
				if (scrumReportEl.dataset.copyPlaceholder === 'true') {
					delete scrumReportEl.dataset.copyPlaceholder;
				}
				updateCopyButtonState();
			});
		}

		if (insertBtn) {
			insertBtn.addEventListener('click', () => {
				if (!insertBtn._triggeredByShortcut) {
					showPopupMessage(browser.i18n.getMessage('insertingInEmailNotification'));
				}
				const scrumReport = document.getElementById('scrumReport');
				const content = scrumReport ? sanitizeHtml(scrumReport.innerHTML) : '';
				const subject = buildScrumSubjectFromPopup();

				if (!content) {
					insertBtn._triggeredByShortcut = false;
					dismissShortcutTooltipFocus(insertBtn);
					return;
				}

				// Helper to handle insert-to-email failures consistently
				const handleInsertFailure = (errorMsg) => {
					console.warn('Insert to Email failed:', errorMsg);
					const failureMessage =
						browser.i18n.getMessage('insertToEmailFailedError') || 'open an email tab to insert report';
					showPopupMessage(failureMessage, { variant: 'error' });
				};

				browser.tabs
					.query({ active: true, currentWindow: true })
					.then((tabs) => {
						const tabId = tabs?.[0]?.id;
						if (!tabId) {
							handleInsertFailure('No active tab found');
							return;
						}

						browser.tabs
							.sendMessage(tabId, { action: 'insertReportToEmail', content, subject })
							.then((response) => {
								if (!response?.success) {
									handleInsertFailure(response?.error);
								} else {
									if (response?.alreadyInserted) {
										showPopupMessage(browser.i18n.getMessage('reportAlreadyInserted') || 'Report already inserted!', {
											variant: 'info',
										});
									} else {
										if (insertBtn._triggeredByShortcut) {
											showShortcutNotification('insertedInEmailNotification');
										} else {
											showPopupMessage(browser.i18n.getMessage('insertedInEmailNotification'), { variant: 'success' });
										}
									}
								}
							})
							.catch((error) => {
								handleInsertFailure(error.message);
							});
					})
					.catch((error) => {
						handleInsertFailure('Failed to query tabs: ' + error.message);
					})
					.finally(() => {
						insertBtn._triggeredByShortcut = false;
						dismissShortcutTooltipFocus(insertBtn);
					});
			});
		}

		generateBtn.addEventListener('click', () => {
			window.hideRegenerateNotice();
			browser.storage.local
				.get([
					'platform',
					'selectedPlatforms',
					'githubUsername',
					'gitlabUsername',
					'codebergUsername',
					'codebergApiBaseUrl',
				])
				.then((result) => {
					const selectedPlatforms = Array.isArray(result.selectedPlatforms)
						? result.selectedPlatforms
						: result.platform
							? [result.platform]
							: [];

					if (selectedPlatforms.length === 0) {
						showPopupMessage(browser.i18n.getMessage('selectPlatformWarning') || 'Please select a platform first', {
							variant: 'error',
						});
						window.triggerInputError?.('platformDropdownBtn', {
							focus: true,
							clearOnInput: true,
						});
						generateBtn._triggeredByShortcut = false;
						return;
					}

					// Check if any selected platform has a missing username
					const platformDisplayNames = { github: 'GitHub', gitlab: 'GitLab', codeberg: 'Codeberg' };
					const missingPlatforms = [];
					for (const p of selectedPlatforms) {
						const inputEl = document.getElementById(`dropdown-${p}Username`) || document.getElementById(`${p}Username`);
						const val = inputEl?.value?.trim() || result[`${p}Username`]?.trim();
						if (!val) {
							missingPlatforms.push(p);
						}
					}

					if (missingPlatforms.length > 0) {
						if (customDropdown && dropdownList) {
							customDropdown.classList.add('open');
							dropdownList.classList.remove('hidden');
						}

						const errorMsgs = [];
						missingPlatforms.forEach((p, idx) => {
							const displayName = platformDisplayNames[p] || p;
							const errorMsg =
								browser.i18n.getMessage(`${p}UsernameRequiredError`) || `Please enter your ${displayName} username`;
							errorMsgs.push(errorMsg);

							const container = document.getElementById(`dropdown-${p}UsernameContainer`);
							if (container) {
								container.classList.remove('hidden');
							}

							const targetInputId = document.getElementById(`dropdown-${p}Username`)
								? `dropdown-${p}Username`
								: `${p}Username`;

							const isFirst = idx === 0;
							window.triggerInputError?.(targetInputId, {
								focus: isFirst,
								scroll: isFirst,
								clearOnInput: true,
							});
						});

						showPopupMessage(errorMsgs.join('\n'), { variant: 'error' });
						generateBtn._triggeredByShortcut = false;
						return;
					}

					if (!generateBtn._triggeredByShortcut) {
						showPopupMessage(browser.i18n.getMessage('generatingReportNotification'));
					}

					const platform = selectedPlatforms[0] || result.platform || '';
					const codebergApiBaseUrl = result.codebergApiBaseUrl || 'https://codeberg.org/api/v1';

					const proceedWithReport = () => {
						if (customDropdown && dropdownList) {
							customDropdown.classList.remove('open');
							dropdownList.classList.add('hidden');
						}
						platformUsername.classList.remove('input-error');
						[
							'githubUsername',
							'gitlabUsername',
							'codebergUsername',
							'dropdown-githubUsername',
							'dropdown-gitlabUsername',
							'dropdown-codebergUsername',
						].forEach((id) => {
							document.getElementById(id)?.classList.remove('input-error');
						});
						usernameError.classList.remove('errorMessage');
						usernameError.textContent = '';
						const platformUsernameKey = platform ? `${platform}Username` : '';

						const updates = {
							platform: platformSelect.value || platform,
						};
						['github', 'gitlab', 'codeberg'].forEach((p) => {
							const dropdownVal = document.getElementById(`dropdown-${p}Username`)?.value?.trim();
							const settingsVal = document.getElementById(`${p}Username`)?.value?.trim();
							const val = dropdownVal || settingsVal;
							if (val) {
								updates[`${p}Username`] = val;
							}
						});
						if (platformUsernameKey && platformUsername) {
							if (updates[platformUsernameKey]) {
								platformUsername.value = updates[platformUsernameKey];
							} else if (platformUsername.value?.trim()) {
								updates[platformUsernameKey] = platformUsername.value.trim();
							}
						}

						return browser.storage.local.set(updates).then(() => {
							// Reload platform from storage before generating report
							return browser.storage.local.get(['platform', 'selectedPlatforms']).then((res) => {
								platformSelect.value = res.platform || '';
								const platformsToUse = Array.isArray(res.selectedPlatforms)
									? res.selectedPlatforms
									: res.platform
										? [res.platform]
										: [];
								updatePlatformUI(platformsToUse);
								setGenerateButtonLoading(generateBtn, true);
								window.generateScrumReport && window.generateScrumReport();
								generateBtn._triggeredByShortcut = false;
							});
						});
					};

					const isCodebergSelected = selectedPlatforms.includes('codeberg') || platformSelect.value === 'codeberg';

					if (isCodebergSelected && !codebergApiBaseUrl.includes('codeberg.org')) {
						try {
							const parsedUrl = new URL(codebergApiBaseUrl);
							const originPattern = `${parsedUrl.protocol}//${parsedUrl.host}/*`;
							return browser.permissions
								.contains({
									origins: [originPattern],
								})
								.then((hasPerm) => {
									if (!hasPerm) {
										return browser.permissions
											.request({
												origins: [originPattern],
											})
											.then((granted) => {
												if (granted) {
													return proceedWithReport();
												} else {
													showPopupMessage(
														'Host permission is required to fetch data from self-hosted instance ' + parsedUrl.host,
														'error',
													);
												}
											});
									} else {
										return proceedWithReport();
									}
								});
						} catch (e) {
							console.error('Invalid Codeberg API URL:', e);
							return proceedWithReport();
						}
					} else {
						return proceedWithReport();
					}
				})
				.finally(() => {
					if (generateBtn._triggeredByShortcut) {
						dismissShortcutTooltipFocus(generateBtn);
						generateBtn._triggeredByShortcut = false;
					}
				});
		});

		copyBtn.addEventListener('click', function () {
			if (!this._triggeredByShortcut) {
				showPopupMessage(browser.i18n.getMessage('copyingReportNotification'));
			}
			const scrumReport = document.getElementById('scrumReport');
			if (!scrumReport) {
				this._triggeredByShortcut = false;
				return;
			}
			if (scrumReport.dataset.copyPlaceholder === 'true') {
				this._triggeredByShortcut = false;
				return;
			}
			const reportHtml = sanitizeHtml(scrumReport.innerHTML);
			const tempDiv = document.createElement('div');
			tempDiv.innerHTML = reportHtml;
			if (!(tempDiv.textContent || '').trim()) {
				this._triggeredByShortcut = false;
				return;
			}

			const darkMode = document.body.classList.contains('dark-mode');

			//remove background styles
			tempDiv.querySelectorAll('*').forEach((el) => {
				const text = el.textContent?.trim().toLowerCase();

				const isStatusBadge = el.classList.contains('State') || el.classList.contains('state');
				if (isStatusBadge || text === 'open' || text === 'closed' || text === 'merged' || text === 'draft') {
					return;
				}

				el.style.backgroundColor = 'transparent';
				el.style.background = 'transparent';
				el.style.backgroundImage = 'none';

				const inlineColor = (el.style.color || '').replace(/\s+/g, '').toLowerCase();
				const isCommitHeadline =
					el.classList.contains('commitMessageHeadline') ||
					inlineColor === '#2563eb' ||
					inlineColor === 'rgb(37,99,235)';
				const isLink = el.tagName === 'A';

				// Change color only if it is darkmode and not a commit headline and not a PR link
				if (darkMode && !isCommitHeadline && !isLink) {
					el.style.color = '#000';
				}
			});
			document.body.appendChild(tempDiv);
			tempDiv.style.position = 'absolute';
			tempDiv.style.left = '-9999px';

			const range = document.createRange();
			range.selectNode(tempDiv);
			const selection = window.getSelection();
			selection.removeAllRanges();
			selection.addRange(range);

			try {
				document.execCommand('copy');
				if (this._triggeredByShortcut) {
					const notificationKey =
						browser?.i18n && browser.i18n.getMessage('copiedReportNotification')
							? 'copiedReportNotification'
							: 'copiedButton';
					showShortcutNotification(notificationKey, 'success');
				} else {
					showPopupMessage(browser.i18n.getMessage('copiedReportNotification'), { variant: 'success' });
				}
				this.innerHTML = `<i class="fa fa-check"></i> ${browser?.i18n.getMessage('copiedButton')}`;
				setTimeout(() => {
					this.innerHTML = `<i class="fa fa-copy"></i> ${browser.i18n.getMessage('copyReportButton')}`;
				}, 2000);
			} catch (err) {
				console.error('Failed to copy: ', err);
			} finally {
				this._triggeredByShortcut = false;
				dismissShortcutTooltipFocus(this);
				selection.removeAllRanges();
				document.body.removeChild(tempDiv);
			}
		});

		const sendReportEmailBtn = document.getElementById('sendReportEmail');
		if (sendReportEmailBtn && window.isTauri) {
			sendReportEmailBtn.addEventListener('click', async () => {
				const scrumReport = document.getElementById('scrumReport');
				if (!scrumReport) return;
				const htmlBody = sanitizeHtml(scrumReport.innerHTML);
				if (!htmlBody.trim() || scrumReport.dataset.copyPlaceholder === 'true') {
					return;
				}

				// Show loading state
				setSendEmailButtonLoading(sendReportEmailBtn, true);

				// Retrieve settings from storage
				try {
					const settings = await browser.storage.local.get([
						'smtpSenderEmail',
						'smtpServer',
						'smtpPort',
						'smtpUsername',
						'smtpPassword',
						'smtpRecipients',
					]);

					const senderEmail = (settings.smtpSenderEmail || '').trim();
					const host = (settings.smtpServer || '').trim();
					const port = parseInt(settings.smtpPort, 10) || 587;
					const username = (settings.smtpUsername || '').trim();
					const password = settings.smtpPassword || '';
					const recipientsRaw = (settings.smtpRecipients || '').trim();

					if (!senderEmail || !host || !username || !password || !recipientsRaw) {
						showPopupMessage(
							browser.i18n.getMessage('smtpMissingFieldsError') ||
								'Please configure all SMTP settings in Mail Settings first.',
							{ variant: 'error' },
						);
						setSendEmailButtonLoading(sendReportEmailBtn, false);
						return;
					}

					// Split recipients by comma
					const recipients = recipientsRaw
						.split(',')
						.map((r) => r.trim())
						.filter(Boolean);
					if (recipients.length === 0) {
						showPopupMessage(
							browser.i18n.getMessage('smtpMissingFieldsError') || 'Please configure recipients first.',
							{ variant: 'error' },
						);
						setSendEmailButtonLoading(sendReportEmailBtn, false);
						return;
					}

					// Validate email formats
					const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
					if (!emailRegex.test(senderEmail)) {
						showPopupMessage(
							browser.i18n.getMessage('smtpInvalidEmailError', [senderEmail]) ||
								`Invalid email address: ${senderEmail}`,
							{ variant: 'error' },
						);
						setSendEmailButtonLoading(sendReportEmailBtn, false);
						return;
					}
					for (const recipient of recipients) {
						if (!emailRegex.test(recipient)) {
							showPopupMessage(
								browser.i18n.getMessage('smtpInvalidEmailError', [recipient]) || `Invalid email address: ${recipient}`,
								{ variant: 'error' },
							);
							setSendEmailButtonLoading(sendReportEmailBtn, false);
							return;
						}
					}

					// Build subject
					const subject = buildScrumSubjectFromPopup();

					// Call Tauri command
					const invoke = window.__TAURI__.core.invoke;
					const sentRecipients = [];
					const failedRecipients = [];
					let lastError = null;

					for (const toEmail of recipients) {
						try {
							await invoke('send_smtp_email', {
								host,
								port,
								username,
								password,
								fromEmail: senderEmail,
								toEmail,
								subject,
								body: htmlBody,
							});
							sentRecipients.push(toEmail);
						} catch (err) {
							console.error(`[SMTP] Error sending email to ${toEmail}:`, err);
							failedRecipients.push(toEmail);
							lastError = err;
						}
					}

					if (failedRecipients.length === 0) {
						showPopupMessage(browser.i18n.getMessage('smtpSendSuccess') || 'Report sent successfully via email!', {
							variant: 'success',
						});
						sendReportEmailBtn.replaceChildren();
						const checkIcon = document.createElement('i');
						checkIcon.className = 'fa fa-check';
						sendReportEmailBtn.appendChild(checkIcon);
						const sentMsg = browser.i18n.getMessage('sentButton') || 'Sent';
						sendReportEmailBtn.appendChild(document.createTextNode(' ' + sentMsg));
					} else if (sentRecipients.length === 0) {
						const errMsg = typeof lastError === 'string' ? lastError : lastError.message || String(lastError);
						showPopupMessage((browser.i18n.getMessage('smtpSendFailed') || 'Failed to send email: ') + errMsg, {
							variant: 'error',
						});
					} else {
						const partialMsg =
							browser.i18n.getMessage('smtpPartialSuccess', [
								String(sentRecipients.length),
								String(recipients.length),
								failedRecipients.join(', '),
							]) || `Sent to ${sentRecipients.length}/${recipients.length}; failed: ${failedRecipients.join(', ')}`;
						showPopupMessage(partialMsg, {
							variant: 'error',
						});
					}

					setTimeout(() => {
						setSendEmailButtonLoading(sendReportEmailBtn, false);
					}, 2000);
				} catch (err) {
					console.error('[SMTP] Error in email send handler:', err);
					const errMsg = typeof err === 'string' ? err : err.message || String(err);
					showPopupMessage((browser.i18n.getMessage('smtpSendFailed') || 'Failed to send email: ') + errMsg, {
						variant: 'error',
					});
					setSendEmailButtonLoading(sendReportEmailBtn, false);
				}
			});
		}

		// Custom date container click handler
		document.getElementById('customDateContainer').addEventListener('click', () => {
			document.querySelectorAll('input[name="timeframe"]').forEach((radio) => {
				radio.checked = false;
				radio.dataset.wasChecked = 'false';
			});

			const startDateInput = document.getElementById('startingDate');
			const endDateInput = document.getElementById('endingDate');
			startDateInput.readOnly = false;
			endDateInput.readOnly = false;

			browser.storage.local.set({
				yesterdayContribution: false,
				weeklyContribution: false,
				selectedTimeframe: null,
			});
		});

		browser.storage.local
			.get(['selectedTimeframe', 'yesterdayContribution', 'weeklyContribution', 'startingDate', 'endingDate'])
			.then((items) => {
				console.log('Restoring state:', typeof logRedaction === 'function' ? logRedaction(items) : items);

				if (items.startingDate && items.endingDate && !items.yesterdayContribution && !items.weeklyContribution) {
					const startDateInput = document.getElementById('startingDate');
					const endDateInput = document.getElementById('endingDate');

					if (startDateInput && endDateInput) {
						startDateInput.value = items.startingDate;
						endDateInput.value = items.endingDate;
						startDateInput.readOnly = false;
						endDateInput.readOnly = false;
					}
					document.querySelectorAll('input[name="timeframe"]').forEach((radio) => {
						radio.checked = false;
						radio.dataset.wasChecked = 'false';
					});
					return;
				}

				if (!items.selectedTimeframe) {
					items.selectedTimeframe = 'yesterdayContribution';
					items.yesterdayContribution = true;
				}

				const radio = document.getElementById(items.selectedTimeframe);
				if (radio) {
					radio.checked = true;
					radio.dataset.wasChecked = 'true';

					const startDateInput = document.getElementById('startingDate');
					const endDateInput = document.getElementById('endingDate');

					if (items.selectedTimeframe === 'yesterdayContribution') {
						startDateInput.value = getYesterday();
						endDateInput.value = getYesterday();
					} else if (items.selectedTimeframe === 'weeklyContribution') {
						startDateInput.value = getWeekAgo();
						endDateInput.value = getToday();
					}
					startDateInput.readOnly = endDateInput.readOnly = true;

					browser.storage.local.set({
						startingDate: startDateInput.value,
						endingDate: endDateInput.value,
						yesterdayContribution: items.selectedTimeframe === 'yesterdayContribution',
						weeklyContribution: items.selectedTimeframe === 'weeklyContribution',
						selectedTimeframe: items.selectedTimeframe,
					});
				}
			});

		// Save all fields to storage on input/change
		if (projectNameInput) {
			projectNameInput.addEventListener('input', () => {
				browser.storage.local.set({ projectName: projectNameInput.value });
			});
		}

		// Save to storage and validate ONLY when user clicks out (blur event)
		orgInput.addEventListener('blur', () => {
			const org = orgInput.value.trim().toLowerCase();
			browser.storage.local.set({ orgName: org });

			// Only validate if org name is not empty
			if (org) {
				handleOrgInputBlurValidation(org);
			} else {
				window.clearScrumHelperToast?.();
				orgInput.classList.remove('input-error', 'shake-animation');
			}
		});
		orgInput.addEventListener('input', () => {
			orgInput.classList.remove('input-error', 'shake-animation');
		});
		if (userReasonInput) {
			userReasonInput.addEventListener('input', () => {
				browser.storage.local.set({ userReason: userReasonInput.value });
			});
		}
		const advancedCheckboxes = [
			{ el: showOpenLabelCheckbox, key: 'showOpenLabel' },
			{ el: onlyIssuesCheckbox, key: 'onlyIssues' },
			{ el: onlyPRsCheckbox, key: 'onlyPRs', callback: () => checkOnlyPrsForShowCommits({ showWarning: false }) },
			{ el: onlyRevPRsCheckbox, key: 'onlyRevPRs' },
			{
				el: onlyMergedPRsCheckbox,
				key: 'onlyMergedPRs',
				callback: () =>
					checkTokenForMergedPRs({
						showWarning: true,
						animateWarning: true,
						warningDurationMs: 3000,
						persistState: true,
					}),
			},
			{ el: includeUpdatedPRsCheckbox, key: 'includeUpdatedPRs' },
			{ el: includeUpdatedIssuesCheckbox, key: 'includeUpdatedIssues' },
			{
				el: showCommitsCheckbox,
				key: 'showCommits',
				beforeSave: () =>
					checkOnlyPrsForShowCommits({ showWarning: true, animateWarning: true, warningDurationMs: 4000 }),
				callback: () =>
					checkTokenForShowCommits({
						showWarning: true,
						animateWarning: true,
						warningDurationMs: 3000,
						persistState: true,
					}),
			},
			{
				el: includeNextPlansCheckbox,
				key: 'includeNextPlans',
				callback: () => {
					checkTokenForNextPlans({
						showWarning: true,
						animateWarning: true,
						warningDurationMs: 3000,
						persistState: true,
					});
					if (includeNextPlansCheckbox.checked) {
						if (window.loadAssignedIssues) {
							window.loadAssignedIssues();
						}
					} else {
						const container = document.getElementById('assignedIssuesSelector');
						if (container) {
							container.style.display = 'none';
							container.classList.add('hidden');
						}
					}
				},
			},
		];

		for (const { el, key, beforeSave, callback } of advancedCheckboxes) {
			if (el) {
				el.addEventListener('change', () => {
					const originalValue = !el.checked;

					if (beforeSave && !beforeSave()) {
						if (el.checked !== originalValue) {
							window.showRegenerateNotice();
						}
						return;
					}

					browser.storage.local.set({ [key]: el.checked }, () => {
						if (callback) callback();
						if (el.checked !== originalValue) {
							window.showRegenerateNotice();
						}
					});
				});
			}
		}
		if (githubTokenInput) {
			githubTokenInput.addEventListener('input', () => {
				const trimmed = githubTokenInput.value.trim();
				browser.storage.local.get(['githubToken']).then((items) => {
					const currentStored = items.githubToken || '';
					if (trimmed !== currentStored) {
						browser.storage.local.set({ githubToken: trimmed });
					}
				});
			});
			githubTokenInput.addEventListener('change', () => {
				const trimmed = githubTokenInput.value.trim();
				githubTokenInput.value = trimmed;
				browser.storage.local.get(['githubToken']).then((items) => {
					const currentStored = items.githubToken || '';
					if (trimmed !== currentStored) {
						browser.storage.local.set({ githubToken: trimmed }).then(() => {
							triggerRepoFetchIfEnabled();
						});
					}
				});
			});
			githubTokenInput.addEventListener('blur', () => {
				githubTokenInput.value = githubTokenInput.value.trim();
			});
		}
		if (codebergTokenInput) {
			codebergTokenInput.addEventListener('input', () => {
				browser.storage.local.set({ codebergToken: codebergTokenInput.value });
				checkTokenForShowCommits({ persistState: false });
				checkTokenForNextPlans({ persistState: false });
			});
		}
		if (codebergApiBaseUrlInput) {
			codebergApiBaseUrlInput.addEventListener('input', () => {
				const val = codebergApiBaseUrlInput.value.trim() || 'https://codeberg.org/api/v1';
				browser.storage.local.set({ codebergApiBaseUrl: val });
			});
		}
		if (gitlabTokenInput) {
			gitlabTokenInput.addEventListener('input', () => {
				checkTokenForShowCommits({ persistState: false });
			});
		}
		if (cacheInput) {
			cacheInput.addEventListener('input', () => {
				browser.storage.local.set({ cacheInput: cacheInput.value });
			});
		}

		// Display mode (popup / sidepanel)
		// Apply the stored display mode class on next launch
		function applyDisplayModeClass(mode) {
			// If opened via Firefox sidebar_action, force sidepanel mode
			if (window.location.search.includes('view=sidebar')) {
				mode = 'sidepanel';
				document.documentElement.classList.add('firefox-sidebar');
				document.body.classList.add('firefox-sidebar');
			}

			const className = mode === 'popup' ? 'mode-popup' : 'mode-sidepanel';
			if (!document.documentElement.classList.contains(className)) {
				document.documentElement.classList.remove('mode-popup', 'mode-sidepanel');
				body.classList.remove('mode-popup', 'mode-sidepanel');
				document.documentElement.classList.add(className);
				body.classList.add(className);
			}
		}

		const defaultDisplayMode =
			window.isTauri || browser.sidebarAction?.toggle || browser.sidePanel?.open ? 'sidePanel' : 'popup';

		browser.storage.local.get({ displayMode: defaultDisplayMode }).then((result) => {
			applyDisplayModeClass(result.displayMode);
		});

		const displayModeSelect = document.getElementById('displayModeSelect');
		const displayModeNotice = document.getElementById('displayModeNotice');
		const displayModeNoticeText = document.getElementById('displayModeNoticeText');
		if (displayModeSelect) {
			browser.storage.local.get({ displayMode: defaultDisplayMode }).then((result) => {
				displayModeSelect.value = result.displayMode;
			});
			displayModeSelect.addEventListener('change', () => {
				const mode = displayModeSelect.value;
				browser.storage.local.set({ displayMode: mode });
				// Show notice instead of applying immediately
				const modeLabel = mode === 'popup' ? 'Popup' : 'Side Panel';
				if (displayModeNotice && displayModeNoticeText) {
					displayModeNoticeText.textContent =
						chrome?.i18n.getMessage('displayModeNotice', [modeLabel]) ||
						`The extension will open in ${modeLabel} mode on the next launch.`;
					displayModeNotice.classList.remove('hidden');
				}
			});
		}

		yesterdayRadio.addEventListener('change', () => {
			browser.storage.local.set({ yesterdayContribution: yesterdayRadio.checked });
		});
		weeklyRadio.addEventListener('change', () => {
			browser.storage.local.set({ weeklyContribution: weeklyRadio.checked });
		});
		startingDateInput.addEventListener('blur', () => {
			window.scrumDateRangeUtils.normalizeSyncAndPersistDateRange(startingDateInput, endingDateInput);
		});
		endingDateInput.addEventListener('blur', () => {
			window.scrumDateRangeUtils.normalizeSyncAndPersistDateRange(startingDateInput, endingDateInput);
		});

		// Save username to storage on input and update button state
		if (githubUsernameInput) {
			githubUsernameInput.addEventListener('input', () => {
				browser.storage.local.set({ githubUsername: githubUsernameInput.value });
				if (lastPlatform === 'github' && platformUsername) {
					platformUsername.value = githubUsernameInput.value;
				}
				window.updateGenerateButtonState && window.updateGenerateButtonState();
			});
		}
		if (gitlabUsernameInput) {
			gitlabUsernameInput.addEventListener('input', () => {
				browser.storage.local.set({ gitlabUsername: gitlabUsernameInput.value });
				if (lastPlatform === 'gitlab' && platformUsername) {
					platformUsername.value = gitlabUsernameInput.value;
				}
				window.updateGenerateButtonState && window.updateGenerateButtonState();
			});
		}
		if (codebergUsernameInput) {
			codebergUsernameInput.addEventListener('input', () => {
				browser.storage.local.set({ codebergUsername: codebergUsernameInput.value });
				if (lastPlatform === 'codeberg' && platformUsername) {
					platformUsername.value = codebergUsernameInput.value;
				}
				window.updateGenerateButtonState && window.updateGenerateButtonState();
			});
		}
		if (gitlabGroupInput) {
			gitlabGroupInput.addEventListener('blur', () => {
				const group = gitlabGroupInput.value.trim().toLowerCase();
				browser.storage.local.set({ gitlabGroupName: group });
				if (group) {
					const helper = window.PlatformRegistry?.get('gitlab');
					if (helper && helper.validateOrgOnBlur) {
						helper.validateOrgOnBlur(group);
					}
				} else {
					window.clearScrumHelperToast?.();
					gitlabGroupInput.classList.remove('input-error', 'shake-animation');
				}
			});
			gitlabGroupInput.addEventListener('input', () => {
				gitlabGroupInput.classList.remove('input-error', 'shake-animation');
			});
		}
		if (platformUsername) {
			platformUsername.addEventListener('input', () => {
				browser.storage.local.get(['platform']).then((result) => {
					const platform = result.platform || 'github';
					const platformUsernameKey = `${platform}Username`;
					browser.storage.local.set({ [platformUsernameKey]: platformUsername.value });
				});
				window.updateGenerateButtonState && window.updateGenerateButtonState();
			});
		}
		// Bootstrap report on popup open (restore cache / auto-generate / expired-cache toast)
		bootstrapScrumReportOnPopupLoad(generateBtn).catch((err) => {
			console.error('[POPUP] bootstrapScrumReportOnPopupLoad failed', err);
		});
	}

	function showReportView() {
		isSettingsVisible = false;
		isMailSettingsVisible = false;
		reportSection.classList.remove('hidden');
		settingsSection.classList.add('hidden');
		if (mailSettingsSection) mailSettingsSection.classList.add('hidden');
		settingsToggle.classList.remove('active');
		if (mailSettingsToggle) mailSettingsToggle.classList.remove('active');
	}

	function showSettingsView() {
		isSettingsVisible = true;
		isMailSettingsVisible = false;
		reportSection.classList.add('hidden');
		settingsSection.classList.remove('hidden');
		if (mailSettingsSection) mailSettingsSection.classList.add('hidden');
		settingsToggle.classList.add('active');
		if (mailSettingsToggle) mailSettingsToggle.classList.remove('active');
	}
	window.showSettingsView = showSettingsView;

	function showMailSettingsView() {
		isSettingsVisible = false;
		isMailSettingsVisible = true;
		reportSection.classList.add('hidden');
		settingsSection.classList.add('hidden');
		if (mailSettingsSection) mailSettingsSection.classList.remove('hidden');
		settingsToggle.classList.remove('active');
		if (mailSettingsToggle) mailSettingsToggle.classList.add('active');
	}

	if (settingsToggle) {
		settingsToggle.addEventListener('click', showSettingsView);
	}

	if (mailSettingsToggle) {
		mailSettingsToggle.addEventListener('click', () => {
			if (isMailSettingsVisible) {
				showReportView();
			} else {
				showMailSettingsView();
			}
		});
	}

	if (mailSettingsBackBtn) {
		mailSettingsBackBtn.addEventListener('click', showReportView);
	}

	if (homeButton) {
		homeButton.addEventListener('click', showReportView);
	}
	if (scrumHelperHeading) {
		scrumHelperHeading.addEventListener('click', showReportView);
	}

	showReportView();

	// Reusable repository filter setup for GitHub and GitLab
	function initRepoFilterSection({
		platform,
		tokenInput,
		tokenWarning,
		useFilter,
		container,
		searchInput,
		dropdown,
		tagsContainer,
		placeholder,
		countLabel,
		statusLabel,
		clearAllBtn,
		storageFilterKey,
		storageReposKey,
		storageCacheKey = platform === 'gitlab' ? 'gitlabRepoCache' : 'repoCache',
		contextKey,
		warningMsgKey,
	}) {
		if (!searchInput || !useFilter || !container) return;

		let availableRepos = [];
		let selectedRepos = [];
		let highlightedIndex = -1;

		const context = {
			useRepoFilter: useFilter,
			repoStatus: statusLabel,
			repoSearch: searchInput,
			filterAndDisplayRepos: (query) => filterAndDisplayRepos(query),
			hideDropdown: () => hideDropdown(),
			setAvailableRepos: (repos) => {
				availableRepos = repos;
			},
			getAvailableRepos: () => availableRepos,
		};
		window[contextKey] = context;

		if (platform === 'gitlab') {
			browser.storage.onChanged.addListener((changes, area) => {
				if (area !== 'local' || !changes.gitlabBaseUrl) return;
				availableRepos = [];
				selectedRepos = [];
				useFilter.checked = false;
				container.classList.add('hidden');
				hideDropdown();
				updateRepoDisplay();
			});
		}

		searchInput.addEventListener('click', () => {
			if (!useFilter.checked) {
				useFilter.checked = true;
				useFilter.dispatchEvent(new Event('change'));
			}
		});

		browser.storage.local.get([storageReposKey, storageFilterKey]).then((items) => {
			if (items[storageReposKey]) {
				selectedRepos = items[storageReposKey];
				updateRepoDisplay();
			}
			if (items[storageFilterKey]) {
				useFilter.checked = items[storageFilterKey];
				container.classList.toggle('hidden', !items[storageFilterKey]);
			}
		});

		useFilter.addEventListener(
			'change',
			debounce(async () => {
				const enabled = useFilter.checked;
				const gitlabAccount = platform === 'gitlab' ? await loadGitLabAccount() : null;
				if (gitlabAccount && enabled !== useFilter.checked) return;
				let rawToken = gitlabAccount?.token ?? tokenInput?.value.trim() ?? '';
				if (!gitlabAccount && !rawToken) {
					try {
						const stored = await browser.storage.local.get(['githubToken']);
						rawToken = stored.githubToken || '';
					} catch {}
				}
				const hasToken = rawToken.trim() !== '';
				container.classList.toggle('hidden', !enabled);

				if (enabled && !hasToken) {
					useFilter.checked = false;
					container.classList.add('hidden');
					hideDropdown();
					if (tokenWarning) {
						const warningMsg =
							chrome?.i18n.getMessage(warningMsgKey) ||
							(platform === 'gitlab'
								? 'A GitLab token is required for repository filtering. Please add one in settings.'
								: 'A GitHub token is required for repository filtering. Please add one in the settings.');
						tokenWarning.textContent = '';
						const span = document.createElement('span');
						span.textContent = warningMsg;
						tokenWarning.appendChild(span);
						tokenWarning.classList.remove('hidden');
						window.shakeElement
							? window.shakeElement(tokenWarning, 620)
							: tokenWarning.classList.add('shake-animation');
						setTimeout(() => {
							tokenWarning.classList.add('hidden');
						}, 3000);
					}
					return;
				}

				const helper = window.PlatformRegistry?.get(platform);

				// Validate token validity if enabled
				if (enabled && hasToken && helper?.validateToken) {
					if (statusLabel) {
						statusLabel.textContent =
							chrome?.i18n.getMessage('loadingReposAutomatically') || 'Loading repos automatically...';
					}
					const validation = await helper.validateToken(rawToken);
					if (gitlabAccount && (!(await isGitLabAccountCurrent(gitlabAccount)) || enabled !== useFilter.checked))
						return;
					if (!validation.valid && (validation.status === 401 || validation.reason === 'invalid')) {
						useFilter.checked = false;
						container.classList.add('hidden');
						hideDropdown();
						await browser.storage.local.set({ [storageFilterKey]: false });

						const invalidMsg =
							platform === 'gitlab'
								? browser.i18n.getMessage('repoTokenPrivate')
								: chrome?.i18n.getMessage('invalidTokenError') ||
									'Invalid or expired GitHub token. Please check your token in the Scrum Helper settings and try again.';

						if (tokenWarning) {
							tokenWarning.textContent = '';
							const span = document.createElement('span');
							span.textContent = invalidMsg;
							tokenWarning.appendChild(span);
							tokenWarning.classList.remove('hidden');
							window.shakeElement
								? window.shakeElement(tokenWarning, 620)
								: tokenWarning.classList.add('shake-animation');
							setTimeout(() => {
								tokenWarning.classList.add('hidden');
							}, 5000);
						}
						window.triggerInputError?.(tokenInput?.id || `${platform}Token`, { focus: true, scroll: true });
						window.scrumHelperToast?.(invalidMsg, { variant: 'error' });
						if (statusLabel) {
							statusLabel.textContent = invalidMsg;
						}
						return;
					}
					if (validation.rateLimited) {
						const platformLabel = platform === 'gitlab' ? 'GitLab' : platform === 'codeberg' ? 'Codeberg' : 'GitHub';
						window.showRateLimitWarning?.(validation.resetAt ?? null, platformLabel);
					}
				}

				if (tokenWarning) {
					tokenWarning.classList.add('hidden');
				}
				container.classList.toggle('hidden', !enabled);

				await browser.storage.local.set({
					[storageFilterKey]: enabled,
					[storageCacheKey]: null,
				});

				if (helper?.checkTokenForFilter) {
					helper.checkTokenForFilter();
				}

				if (enabled) {
					if (statusLabel) {
						statusLabel.textContent =
							chrome?.i18n.getMessage('loadingReposAutomatically') || 'Loading repos automatically...';
					}

					try {
						if (platform === 'gitlab') await waitForGitLabTokenSave();
						const cacheData = await browser.storage.local.get(
							platform === 'gitlab' ? [storageCacheKey, 'repoCache'] : [storageCacheKey],
						);
						const cached = cacheData[storageCacheKey] || (platform === 'gitlab' ? cacheData.repoCache : null);
						const items = await browser.storage.local.get([
							'platform',
							'githubUsername',
							'gitlabUsername',
							'githubToken',
							'orgName',
							'gitlabGroupName',
						]);

						const usernameKey = `${platform}Username`;
						const username = items[usernameKey];

						if (!username) {
							if (statusLabel) {
								statusLabel.textContent = chrome?.i18n.getMessage('usernameMissingError') || 'Username required';
							}
							return;
						}

						const org = platform === 'gitlab' ? items.gitlabGroupName || '' : items.orgName || '';
						if (gitlabAccount) {
							if (!(await isGitLabAccountCurrent(gitlabAccount)) || !useFilter.checked) return;
							await ensureGitLabAccess(gitlabAccount.apiBaseUrl);
						}
						const repoCacheKey = gitlabAccount
							? await getGitLabRepoCacheKey(username, org, gitlabAccount)
							: makeRepoCacheKey(username, org, platform, items);

						const now = Date.now();
						const cacheAge = cached?.timestamp ? now - cached.timestamp : Number.POSITIVE_INFINITY;
						const cacheTTL = 10 * 60 * 1000;

						if (cached && cached.cacheKey === repoCacheKey && cacheAge < cacheTTL) {
							if (gitlabAccount && !(await isGitLabAccountCurrent(gitlabAccount))) return;
							availableRepos = cached.data;
							if (statusLabel) {
								statusLabel.textContent = browser.i18n.getMessage('repoLoaded', [availableRepos.length]);
							}
							if (document.activeElement === searchInput) {
								filterAndDisplayRepos(searchInput.value.toLowerCase());
							}
							return;
						}

						if (helper && helper.fetchUserRepositories) {
							const repos = await helper.fetchUserRepositories(username, items.githubToken, org, gitlabAccount);
							if (gitlabAccount && !(await isGitLabAccountCurrent(gitlabAccount))) return;
							availableRepos = repos;
							if (statusLabel) {
								statusLabel.textContent = browser.i18n.getMessage('repoLoaded', [repos.length]);
							}
							browser.storage.local.set({
								[storageCacheKey]: {
									data: repos,
									cacheKey: repoCacheKey,
									timestamp: now,
								},
							});
							if (document.activeElement === searchInput) {
								filterAndDisplayRepos(searchInput.value.toLowerCase());
							}
						}
					} catch (err) {
						if (gitlabAccount && (!(await isGitLabAccountCurrent(gitlabAccount)) || !useFilter.checked)) return;
						console.error(`Auto load ${platform} repos failed`, err);
						const is401 =
							err.status === 401 ||
							err.isInvalidToken ||
							err.message?.includes('401') ||
							err.message?.toLowerCase().includes('bad credentials') ||
							err.message?.toLowerCase().includes('invalid or expired');

						if (is401) {
							const invalidMsg =
								platform === 'gitlab'
									? browser.i18n.getMessage('repoTokenPrivate')
									: chrome?.i18n.getMessage('invalidTokenError') ||
										'Invalid or expired GitHub token. Please check your token in the Scrum Helper settings and try again.';

							useFilter.checked = false;
							container.classList.add('hidden');
							hideDropdown();
							await browser.storage.local.set({ [storageFilterKey]: false });

							if (tokenWarning) {
								tokenWarning.textContent = '';
								const span = document.createElement('span');
								span.textContent = invalidMsg;
								tokenWarning.appendChild(span);
								tokenWarning.classList.remove('hidden');
								window.shakeElement
									? window.shakeElement(tokenWarning, 620)
									: tokenWarning.classList.add('shake-animation');
								setTimeout(() => {
									tokenWarning.classList.add('hidden');
								}, 5000);
							}
							window.triggerInputError?.(tokenInput?.id || `${platform}Token`, { focus: true, scroll: true });
							window.scrumHelperToast?.(invalidMsg, { variant: 'error' });
							if (statusLabel) {
								statusLabel.textContent = invalidMsg;
							}
							return;
						}

						if (statusLabel) {
							if (err.message?.includes('username')) {
								statusLabel.textContent =
									browser.i18n.getMessage(`${platform}UsernamePlaceholder`) || 'Username required';
							} else {
								statusLabel.textContent = `${browser.i18n.getMessage('errorLabel')}: ${err.message || browser.i18n.getMessage('repoLoadFailed')}`;
							}
						}
					}
				} else {
					selectedRepos = [];
					updateRepoDisplay();
					browser.storage.local.set({ [storageReposKey]: [] });
					if (statusLabel) statusLabel.textContent = '';
				}
			}, 300),
		);

		searchInput.addEventListener('keydown', (e) => {
			const items = dropdown.querySelectorAll('.repository-dropdown-item');
			switch (e.key) {
				case 'ArrowDown':
					e.preventDefault();
					highlightedIndex = Math.min(highlightedIndex + 1, items.length - 1);
					updateHighlight(items);
					break;
				case 'ArrowUp':
					e.preventDefault();
					highlightedIndex = Math.max(highlightedIndex - 1, 0);
					updateHighlight(items);
					break;
				case 'Enter':
					e.preventDefault();
					if (highlightedIndex >= 0 && items[highlightedIndex]) {
						fnSelectedRepos(items[highlightedIndex].dataset.repoName);
					}
					break;
				case 'Escape':
					hideDropdown();
					break;
			}
		});

		searchInput.addEventListener('input', (e) => {
			filterAndDisplayRepos(e.target.value.toLowerCase());
		});

		let programmaticFocus = false;
		searchInput.addEventListener('focus', () => {
			if (programmaticFocus) {
				programmaticFocus = false;
				return;
			}
			filterAndDisplayRepos(searchInput.value.toLowerCase());
		});

		document.addEventListener('click', (e) => {
			if (!e.target.closest(`#${searchInput.id}`) && !e.target.closest(`#${dropdown.id}`)) {
				hideDropdown();
			}
		});

		function groupReposByOwner(repos) {
			const groups = new Map();
			repos.forEach((repo) => {
				const owner = repo.fullName && repo.fullName.includes('/') ? repo.fullName.split('/')[0] : 'Unknown';
				if (!groups.has(owner)) {
					groups.set(owner, []);
				}
				groups.get(owner).push(repo);
			});
			return [...groups.keys()]
				.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
				.map((owner) => ({
					owner,
					repos: groups.get(owner).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
				}));
		}

		function createRepoDropdownItem(repo) {
			const item = document.createElement('div');
			item.className = 'repository-dropdown-item';
			item.dataset.repoName = repo.fullName;

			const header = document.createElement('div');
			header.className = 'repo-header';

			const main = document.createElement('div');
			main.className = 'repo-main';

			const nameSpan = document.createElement('span');
			nameSpan.className = 'repo-name-text';
			nameSpan.textContent = repo.name;
			main.appendChild(nameSpan);

			if (repo.language) {
				const langSpan = document.createElement('span');
				langSpan.className = 'repo-language';
				langSpan.textContent = repo.language;
				main.appendChild(langSpan);
			}

			if (repo.stars) {
				const starsSpan = document.createElement('span');
				starsSpan.className = 'repo-stars';
				const starIcon = document.createElement('i');
				starIcon.className = 'fa fa-star';
				starsSpan.appendChild(starIcon);
				starsSpan.appendChild(document.createTextNode(` ${repo.stars}`));
				main.appendChild(starsSpan);
			}

			header.appendChild(main);
			item.appendChild(header);

			if (repo.description) {
				const infoRow = document.createElement('div');
				infoRow.className = 'repo-info';
				const descSpan = document.createElement('span');
				descSpan.className = 'repo-desc';
				descSpan.textContent = repo.description;
				infoRow.appendChild(descSpan);
				item.appendChild(infoRow);
			}

			item.addEventListener('click', (e) => {
				e.stopPropagation();
				fnSelectedRepos(repo.fullName);
			});

			return item;
		}

		function filterAndDisplayRepos(query) {
			if (availableRepos.length === 0) {
				const loadingMsg = document.createElement('div');
				loadingMsg.className = 'p-3 text-center text-gray-500 text-sm';
				loadingMsg.textContent = browser.i18n.getMessage('repoLoading');
				dropdown.replaceChildren(loadingMsg);
				showDropdown();
				return;
			}

			const filtered = availableRepos.filter((repo) => {
				if (selectedRepos.includes(repo.fullName)) return false;
				if (!query) return true;
				const lowerQuery = query.toLowerCase();
				return (
					repo.name.toLowerCase().includes(lowerQuery) ||
					repo.description?.toLowerCase().includes(lowerQuery) ||
					repo.fullName.toLowerCase().includes(lowerQuery)
				);
			});

			dropdown.replaceChildren();

			if (filtered.length === 0) {
				const notFound = document.createElement('div');
				notFound.className = 'p-3 text-center text-gray-500 text-sm';
				notFound.style.paddingLeft = '10px';
				notFound.textContent = browser.i18n.getMessage('repoNotFound');
				dropdown.appendChild(notFound);
			} else {
				const fragment = document.createDocumentFragment();
				const grouped = groupReposByOwner(filtered);
				const REPO_DISPLAY_LIMIT = 25;
				let renderedCount = 0;

				for (const { owner, repos } of grouped) {
					if (renderedCount >= REPO_DISPLAY_LIMIT) break;
					const ownerHeader = document.createElement('div');
					ownerHeader.className = 'repository-group-header';
					ownerHeader.textContent = owner;
					fragment.appendChild(ownerHeader);

					for (const repo of repos) {
						if (renderedCount >= REPO_DISPLAY_LIMIT) break;
						fragment.appendChild(createRepoDropdownItem(repo));
						renderedCount++;
					}
				}
				dropdown.appendChild(fragment);
			}
			highlightedIndex = -1;
			showDropdown();
		}

		function fnSelectedRepos(repoFullName) {
			if (selectedRepos.includes(repoFullName)) return;
			selectedRepos.push(repoFullName);
			updateRepoDisplay();
			saveRepoSelection();
			filterAndDisplayRepos(searchInput.value.toLowerCase());
			programmaticFocus = true;
			searchInput.focus();
		}

		function removeRepo(repoFullName) {
			selectedRepos = selectedRepos.filter((name) => name !== repoFullName);
			updateRepoDisplay();
			saveRepoSelection();
			if (!dropdown.classList.contains('hidden')) {
				filterAndDisplayRepos(searchInput.value.toLowerCase());
			}
		}

		function updateRepoDisplay() {
			if (!tagsContainer) return;
			tagsContainer.replaceChildren();

			if (selectedRepos.length === 0) {
				const placeholderEl = document.createElement('span');
				placeholderEl.className = 'text-xs text-gray-500 select-none';
				placeholderEl.id = placeholder?.id || 'repoPlaceholder';
				placeholderEl.textContent = browser.i18n.getMessage('repoPlaceholder');
				tagsContainer.appendChild(placeholderEl);

				if (countLabel) {
					countLabel.textContent = browser.i18n.getMessage('repoCountNone');
				}
				if (clearAllBtn) {
					clearAllBtn.classList.add('hidden');
				}
			} else {
				const fragment = document.createDocumentFragment();
				selectedRepos.forEach((repoFullName) => {
					const repoName = repoFullName.includes('/') ? repoFullName.split('/')[1] : repoFullName;
					const tag = document.createElement('span');
					tag.className = 'repository-tag';

					const nameSpan = document.createElement('span');
					nameSpan.className = 'repo-name';
					nameSpan.textContent = repoName;
					nameSpan.title = repoFullName;

					const removeBtn = document.createElement('button');
					removeBtn.type = 'button';
					removeBtn.className = 'remove-tag remove-repo-btn';

					const removeIcon = document.createElement('i');
					removeIcon.className = 'fa fa-times';
					removeBtn.appendChild(removeIcon);

					removeBtn.addEventListener('click', (e) => {
						e.stopPropagation();
						removeRepo(repoFullName);
					});

					tag.appendChild(nameSpan);
					tag.appendChild(removeBtn);
					fragment.appendChild(tag);
				});
				tagsContainer.appendChild(fragment);

				if (countLabel) {
					countLabel.textContent = browser.i18n.getMessage('repoCount', [selectedRepos.length]);
				}
				if (clearAllBtn) {
					clearAllBtn.classList.remove('hidden');
				}
			}
		}

		if (clearAllBtn) {
			clearAllBtn.addEventListener('click', (e) => {
				e.stopPropagation();
				selectedRepos = [];
				updateRepoDisplay();
				saveRepoSelection();
				filterAndDisplayRepos(searchInput.value.toLowerCase());
			});
		}

		function saveRepoSelection() {
			const cleanedRepos = selectedRepos.filter((repo) => repo !== null);
			browser.storage.local.set({
				[storageReposKey]: cleanedRepos,
				...(platform === 'github' ? { githubCache: null } : { gitlabCache: null }),
			});
		}

		function showDropdown() {
			dropdown.classList.remove('hidden');
		}

		function hideDropdown() {
			dropdown.classList.add('hidden');
			highlightedIndex = -1;
		}

		function updateHighlight(items) {
			items.forEach((item, index) => {
				item.classList.toggle('highlighted', index === highlightedIndex);
			});
			if (highlightedIndex >= 0 && items[highlightedIndex]) {
				items[highlightedIndex].scrollIntoView({ block: 'nearest' });
			}
		}

		if (platform === 'github') {
			window.removeRepo = removeRepo;
		}

		browser.storage.local.get([`${platform}Username`]).then((items) => {
			const username = items[`${platform}Username`];
			if (username && useFilter.checked && availableRepos.length === 0) {
				setTimeout(() => {
					const helper = window.PlatformRegistry?.get(platform);
					if (helper?.loadRepos) helper.loadRepos();
				}, 1000);
			}
		});
	}

	// Initialize GitHub Repo Filter
	initRepoFilterSection({
		platform: 'github',
		tokenInput: githubTokenInput,
		tokenWarning: document.getElementById('tokenWarningForFilter'),
		useFilter: document.getElementById('useRepoFilter'),
		container: document.getElementById('repoFilterContainer'),
		searchInput: document.getElementById('repoSearch'),
		dropdown: document.getElementById('repoDropdown'),
		tagsContainer: document.getElementById('repoTags'),
		placeholder: document.getElementById('repoPlaceholder'),
		countLabel: document.getElementById('repoCount'),
		statusLabel: document.getElementById('repoStatus'),
		clearAllBtn: document.getElementById('clearAllReposBtn'),
		storageFilterKey: 'useRepoFilter',
		storageReposKey: 'selectedRepos',
		storageCacheKey: 'repoCache',
		contextKey: 'githubRepoFilterContext',
		warningMsgKey: 'tokenRequiredWarning',
	});

	// Initialize GitLab Repo Filter
	initRepoFilterSection({
		platform: 'gitlab',
		tokenInput: document.getElementById('gitlabToken'),
		tokenWarning: document.getElementById('tokenWarningForGitlabFilter'),
		useFilter: document.getElementById('useGitlabRepoFilter'),
		container: document.getElementById('gitlabRepoFilterContainer'),
		searchInput: document.getElementById('gitlabRepoSearch'),
		dropdown: document.getElementById('gitlabRepoDropdown'),
		tagsContainer: document.getElementById('gitlabRepoTags'),
		placeholder: document.getElementById('gitlabRepoPlaceholder'),
		countLabel: document.getElementById('gitlabRepoCount'),
		statusLabel: document.getElementById('gitlabRepoStatus'),
		clearAllBtn: document.getElementById('clearAllGitlabReposBtn'),
		storageFilterKey: 'useGitlabRepoFilter',
		storageReposKey: 'selectedGitlabRepos',
		storageCacheKey: 'gitlabRepoCache',
		contextKey: 'gitlabRepoFilterContext',
		warningMsgKey: 'tokenRequiredGitlabWarning',
	});
});

const cacheInput = document.getElementById('cacheInput');
if (cacheInput) {
	browser.storage.local.get(['cacheInput']).then((result) => {
		if (result.cacheInput) {
			cacheInput.value = result.cacheInput;
		} else {
			cacheInput.value = 10;
		}
	});

	cacheInput.addEventListener('blur', function () {
		let ttlValue = Number.parseInt(this.value, 10);
		if (Number.isNaN(ttlValue) || ttlValue <= 0 || this.value.trim() === '') {
			ttlValue = 10;
			this.value = ttlValue;
			this.style.borderColor = '#ef4444';
		} else if (ttlValue > 1440) {
			ttlValue = 1440;
			this.value = ttlValue;
			this.style.borderColor = '#f59e0b';
		} else {
			this.style.borderColor = '#10b981';
		}

		browser.storage.local.set({ cacheInput: ttlValue }).then(() => {
			console.log('Cache TTL saved:', ttlValue, 'minutes');
		});
	});
}

function triggerNextPlansReload() {
	const includeNextPlansCheckbox = document.getElementById('includeNextPlans');
	if (includeNextPlansCheckbox) {
		const container = document.getElementById('assignedIssuesSelector');
		if (container) {
			container.textContent = '';
			container.style.display = 'none';
			container.classList.add('hidden');
		}
		if (includeNextPlansCheckbox.checked && window.loadAssignedIssues) {
			window.loadAssignedIssues();
		}
	}
}

// Update UI for platform (supports single platform string or array of platforms)
function updatePlatformUI(platformArg) {
	let platforms = [];
	if (Array.isArray(platformArg)) {
		platforms = platformArg;
	} else if (typeof platformArg === 'string' && platformArg) {
		platforms = [platformArg];
	} else {
		platforms = [];
	}
	const primaryPlatform = platforms[0] || '';

	// Keep all platform settings sections always visible in fixed order: GitHub -> GitLab -> Codeberg
	const githubSection = document.getElementById('githubPlatformSection');
	if (githubSection) {
		githubSection.classList.remove('hidden');
		githubSection.classList.remove('platform-block-subsequent');
		githubSection.classList.add('platform-block-first');
	}
	const gitlabSection = document.getElementById('gitlabPlatformSection');
	if (gitlabSection) {
		gitlabSection.classList.remove('hidden');
		gitlabSection.classList.remove('platform-block-first');
		gitlabSection.classList.add('platform-block-subsequent');
	}
	const codebergSection = document.getElementById('codebergPlatformSection');
	if (codebergSection) {
		codebergSection.classList.remove('hidden');
		codebergSection.classList.remove('platform-block-first');
		codebergSection.classList.add('platform-block-subsequent');
	}

	const orgSection = document.querySelector('.orgSection');
	if (orgSection) {
		orgSection.classList.remove('hidden');
	}
	const githubOnlySections = document.querySelectorAll('.githubOnlySection');
	githubOnlySections.forEach((el) => {
		if (platforms.includes('github')) {
			el.classList.remove('hidden');
		} else {
			el.classList.add('hidden');
		}
	});
	const gitlabOnlySections = document.querySelectorAll('.gitlabOnlySection');
	gitlabOnlySections.forEach((el) => {
		if (platforms.includes('gitlab')) {
			el.classList.remove('hidden');
		} else {
			el.classList.add('hidden');
		}
	});
	const codebergOnlySections = document.querySelectorAll('.codebergOnlySection');
	codebergOnlySections.forEach((el) => {
		if (platforms.includes('codeberg')) {
			el.classList.remove('hidden');
		} else {
			el.classList.add('hidden');
		}
	});

	const githubGitlabOnlySections = document.querySelectorAll('.githubGitlabOnlySection');
	githubGitlabOnlySections.forEach((el) => {
		if (platforms.includes('github') || platforms.includes('gitlab')) {
			el.classList.remove('hidden');
		} else {
			el.classList.add('hidden');
		}
	});

	const githubGitlabCodebergOnlySections = document.querySelectorAll('.githubGitlabCodebergOnlySection');
	githubGitlabCodebergOnlySections.forEach((el) => {
		if (platforms.includes('github') || platforms.includes('gitlab') || platforms.includes('codeberg')) {
			el.classList.remove('hidden');
		} else {
			el.classList.add('hidden');
		}
	});

	const tokenWarningShowCommits = document.getElementById('tokenWarningForShowCommits');
	if (tokenWarningShowCommits) {
		const span = tokenWarningShowCommits.querySelector('span');
		if (span) {
			if (primaryPlatform === 'gitlab') {
				span.setAttribute('data-i18n', 'tokenRequiredShowCommitsWarningGitLab');
			} else if (primaryPlatform === 'codeberg') {
				span.setAttribute('data-i18n', 'tokenRequiredShowCommitsWarningCodeberg');
			} else {
				span.setAttribute('data-i18n', 'tokenRequiredShowCommitsWarning');
			}
			const key = span.getAttribute('data-i18n');
			const message = browser.i18n.getMessage(key);
			if (message) {
				span.textContent = message;
			}
		}
	}

	const showCommitsTooltip = document.querySelector(
		'[data-i18n="showCommitsTooltip"], [data-i18n="showCommitsTooltipGitLab"], [data-i18n="showCommitsTooltipCodeberg"]',
	);
	if (showCommitsTooltip) {
		if (primaryPlatform === 'gitlab') {
			showCommitsTooltip.setAttribute('data-i18n', 'showCommitsTooltipGitLab');
		} else if (primaryPlatform === 'codeberg') {
			showCommitsTooltip.setAttribute('data-i18n', 'showCommitsTooltipCodeberg');
		} else {
			showCommitsTooltip.setAttribute('data-i18n', 'showCommitsTooltip');
		}
		const key = showCommitsTooltip.getAttribute('data-i18n');
		const message = browser.i18n.getMessage(key);
		if (message) {
			showCommitsTooltip.textContent = message;
		}
	}

	const nextPlansTooltip = document.querySelector(
		'[data-i18n="includeNextPlansTooltip"], [data-i18n="includeNextPlansTooltipCodeberg"], [data-i18n="includeNextPlansTooltipGitLab"]',
	);
	if (nextPlansTooltip) {
		if (primaryPlatform === 'codeberg') {
			nextPlansTooltip.setAttribute('data-i18n', 'includeNextPlansTooltipCodeberg');
		} else if (primaryPlatform === 'gitlab') {
			nextPlansTooltip.setAttribute('data-i18n', 'includeNextPlansTooltipGitLab');
		} else {
			nextPlansTooltip.setAttribute('data-i18n', 'includeNextPlansTooltip');
		}
		const key = nextPlansTooltip.getAttribute('data-i18n');
		const message = browser.i18n.getMessage(key);
		if (message) {
			nextPlansTooltip.textContent = message;
		}
	}

	const tokenWarningForNextPlans = document.getElementById('tokenWarningForNextPlans');
	if (tokenWarningForNextPlans) {
		const span = tokenWarningForNextPlans.querySelector('span');
		if (span) {
			if (primaryPlatform === 'codeberg') {
				span.setAttribute('data-i18n', 'tokenRequiredNextPlansWarningCodeberg');
			} else if (primaryPlatform === 'gitlab') {
				span.setAttribute('data-i18n', 'tokenRequiredNextPlansWarningGitLab');
			} else {
				span.setAttribute('data-i18n', 'tokenRequiredNextPlansWarning');
			}
			const key = span.getAttribute('data-i18n');
			const message = browser.i18n.getMessage(key);
			if (message) {
				span.textContent = message;
			}
		}
	}
	checkTokenForNextPlans({ showWarning: false, persistState: true });
	triggerNextPlansReload();
	const repoFilterTooltip = document.querySelector(
		'[data-i18n="repoFilterTooltip"], [data-i18n="repoFilterTooltipGitLab"]',
	);
	if (repoFilterTooltip) {
		if (primaryPlatform === 'gitlab') {
			repoFilterTooltip.setAttribute('data-i18n', 'repoFilterTooltipGitLab');
		} else {
			repoFilterTooltip.setAttribute('data-i18n', 'repoFilterTooltip');
		}
		const key = repoFilterTooltip.getAttribute('data-i18n');
		const message = browser.i18n.getMessage(key);
		if (message) {
			repoFilterTooltip.innerHTML = sanitizeHtml(message);
		}
	}
}

const customDropdown = document.getElementById('customPlatformDropdown');
const dropdownBtn = document.getElementById('platformDropdownBtn');
const dropdownList = document.getElementById('platformDropdownList');
const dropdownSelected = document.getElementById('platformDropdownSelected');
const platformSelectHidden = document.getElementById('platformSelect');

function buildScrumSubjectFromPopup() {
	const projectName = document.getElementById('projectName')?.value?.trim() || '';
	const now = new Date();
	const dateCode =
		String(now.getFullYear()) + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0');

	return `[Scrum]${projectName ? ' - ' + projectName : ''} - ${dateCode}`;
}
function renderPlatformDropdownSelected(platforms) {
	if (!dropdownSelected) return;
	const platformList = Array.isArray(platforms) ? platforms : [];

	dropdownSelected.replaceChildren();

	if (platformList.length === 0) {
		const placeholder = document.createElement('span');
		placeholder.className = 'text-gray-500 text-sm';
		placeholder.setAttribute('data-i18n', 'selectPlatformPlaceholder');
		placeholder.textContent = browser?.i18n?.getMessage?.('selectPlatformPlaceholder') || 'Select Platform';
		dropdownSelected.appendChild(placeholder);
		return;
	}

	const wrapper = document.createElement('span');
	wrapper.className = 'flex items-center flex-wrap gap-2';

	platformList.forEach((p) => {
		const tag = document.createElement('span');
		tag.className = 'platform-selected-tag inline-flex items-center gap-2';

		if (p === 'gitlab') {
			const icon = document.createElement('i');
			icon.className = 'fab fa-gitlab text-sm';
			const label = document.createElement('span');
			label.textContent = 'GitLab';
			tag.appendChild(icon);
			tag.appendChild(label);
		} else if (p === 'codeberg') {
			const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
			svg.setAttribute('role', 'img');
			svg.setAttribute('viewBox', '0 0 24 24');
			svg.style.width = '14px';
			svg.style.height = '14px';
			svg.style.display = 'inline-block';
			svg.style.verticalAlign = 'middle';
			svg.style.fill = 'currentColor';
			svg.style.flexShrink = '0';

			const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
			title.textContent = 'Codeberg';
			svg.appendChild(title);

			const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
			path.setAttribute(
				'd',
				'M11.999.747A11.974 11.974 0 0 0 0 12.75c0 2.254.635 4.465 1.833 6.376L11.837 6.19c.072-.092.251-.092.323 0l4.178 5.402h-2.992l.065.239h3.113l.882 1.138h-3.674l.103.374h3.86l.777 1.003h-4.358l.135.483h4.593l.695.894h-5.038l.165.589h5.326l.609.785h-5.717l.182.65h6.038l.562.727h-6.397l.183.65h6.717A12.003 12.003 0 0 0 24 12.75 11.977 11.977 0 0 0 11.999.747zm3.654 19.104.182.65h5.326c.173-.204.353-.433.513-.65zm.385 1.377.18.65h3.563c.233-.198.485-.428.712-.65zm.383 1.377.182.648h1.203c.356-.204.685-.412 1.042-.648z',
			);
			svg.appendChild(path);

			const label = document.createElement('span');
			label.textContent = 'Codeberg';
			tag.appendChild(svg);
			tag.appendChild(label);
		} else if (p === 'github') {
			const icon = document.createElement('i');
			icon.className = 'fab fa-github text-sm';
			const label = document.createElement('span');
			label.textContent = 'GitHub';
			tag.appendChild(icon);
			tag.appendChild(label);
		}

		wrapper.appendChild(tag);
	});

	dropdownSelected.appendChild(wrapper);
}

function updateDropdownCheckboxes(platforms) {
	const platformList = Array.isArray(platforms) ? platforms : [];
	['github', 'gitlab', 'codeberg'].forEach((p) => {
		const cb = document.getElementById(`platformCheck-${p}`);
		if (cb) {
			cb.checked = platformList.includes(p);
		}
	});
}

function updateSettingsPlatformCheckboxes(platforms) {
	const platformList = Array.isArray(platforms) ? platforms : [];
	['github', 'gitlab', 'codeberg'].forEach((p) => {
		const cb = document.getElementById(`settingsPlatformCheck-${p}`);
		if (cb) {
			cb.checked = platformList.includes(p);
		}
	});
}

function updateDropdownUsernameVisibility(platforms) {
	const platformList = Array.isArray(platforms) ? platforms : [];
	['github', 'gitlab', 'codeberg'].forEach((p) => {
		const container = document.getElementById(`dropdown-${p}UsernameContainer`);
		if (container) {
			if (platformList.includes(p)) {
				container.classList.remove('hidden');
			} else {
				container.classList.add('hidden');
			}
		}
	});
}

function setupDropdownUsernameSync() {
	['github', 'gitlab', 'codeberg'].forEach((platform) => {
		const dropdownInput = document.getElementById(`dropdown-${platform}Username`);
		const settingsInput = document.getElementById(`${platform}Username`);
		const container = document.getElementById(`dropdown-${platform}UsernameContainer`);

		if (!dropdownInput) return;

		// Prevent clicking or typing inside the dropdown input/container from toggling platform selection
		dropdownInput.addEventListener('click', (e) => e.stopPropagation());
		dropdownInput.addEventListener('mousedown', (e) => e.stopPropagation());
		dropdownInput.addEventListener('keydown', (e) => {
			e.stopPropagation();
			if (e.key === 'Enter') {
				e.preventDefault();
				const genBtn = document.getElementById('generateReport');
				if (genBtn && !genBtn.disabled) {
					genBtn.click();
				}
			}
		});

		if (container) {
			container.addEventListener('click', (e) => e.stopPropagation());
			container.addEventListener('mousedown', (e) => e.stopPropagation());
		}

		// Sync from dropdown input to settings input and storage
		dropdownInput.addEventListener('input', () => {
			const val = dropdownInput.value;
			if (settingsInput) {
				settingsInput.value = val;
				settingsInput.classList.remove('input-error');
			}
			dropdownInput.classList.remove('input-error');
			browser.storage.local.set({ [`${platform}Username`]: val });

			const platformUsername = document.getElementById('platformUsername');
			if (platformUsername && (lastPlatform === platform || platformSelectHidden?.value === platform)) {
				platformUsername.value = val;
			}
			window.updateGenerateButtonState && window.updateGenerateButtonState();
		});

		// Sync from settings input to dropdown input
		if (settingsInput && !settingsInput.dataset.dropdownSyncBound) {
			settingsInput.addEventListener('input', () => {
				const val = settingsInput.value;
				dropdownInput.value = val;
				dropdownInput.classList.remove('input-error');
				browser.storage.local.set({ [`${platform}Username`]: val });
				const platformUsername = document.getElementById('platformUsername');
				if (platformUsername && (lastPlatform === platform || platformSelectHidden?.value === platform)) {
					platformUsername.value = val;
				}
				window.updateGenerateButtonState && window.updateGenerateButtonState();
			});
			settingsInput.dataset.dropdownSyncBound = 'true';
		}
	});
}

function showGitLabInstanceSettings() {
	customDropdown?.classList.remove('open');
	dropdownList?.classList.add('hidden');
	window.showSettingsView?.();
	document.getElementById('gitlabBaseUrl')?.focus();
}

function promptGitLabInstanceOnSelection() {
	const baseInput = document.getElementById('gitlabBaseUrl');
	const currentValue = baseInput?.value || '';
	const label = browser.i18n.getMessage('gitlabApiBaseLabel') || 'GitLab API base URL';
	const help = browser.i18n.getMessage('gitlabApiBaseHelp') || 'Leave blank for GitLab.com.';
	const value = window.prompt(`${label}\n${help}`, currentValue);

	showGitLabInstanceSettings();
	if (value !== null && baseInput) {
		baseInput.value = value.trim();
		baseInput.dispatchEvent(new Event('input', { bubbles: true }));
	}
}

function setSelectedPlatforms(platforms) {
	const platformList = Array.isArray(platforms) ? platforms : [];
	const primaryPlatform = platformList[0] || '';

	if (platformSelectHidden) {
		platformSelectHidden.value = primaryPlatform;
	}
	lastPlatform = primaryPlatform;

	const dropdownBtn = document.getElementById('platformDropdownBtn');
	if (dropdownBtn && platformList.length > 0) {
		dropdownBtn.classList.remove('input-error');
	}

	renderPlatformDropdownSelected(platformList);
	updateDropdownCheckboxes(platformList);
	updateSettingsPlatformCheckboxes(platformList);
	updateDropdownUsernameVisibility(platformList);
	updatePlatformUI(platformList);

	browser.storage.local
		.set({
			selectedPlatforms: platformList,
			platform: primaryPlatform,
		})
		.then(() => {
			const scrumReport = document.getElementById('scrumReport');
			if (scrumReport) scrumReport.textContent = '';
			window.updateCopyButtonState?.();

			const generateBtn = document.getElementById('generateReport');
			if (typeof bootstrapScrumReportOnPopupLoad === 'function') {
				bootstrapScrumReportOnPopupLoad(generateBtn);
			}
			window.updateGenerateButtonState && window.updateGenerateButtonState();
		});
}

if (dropdownBtn && customDropdown && dropdownList) {
	dropdownBtn.addEventListener('click', (e) => {
		e.stopPropagation();
		dropdownBtn.classList.remove('input-error');
		customDropdown.classList.toggle('open');
		dropdownList.classList.toggle('hidden');
	});
}

if (dropdownList) {
	dropdownList.querySelectorAll('li').forEach((item) => {
		item.addEventListener('click', (e) => {
			e.stopPropagation();
			const platformClicked = item.getAttribute('data-value');
			browser.storage.local.get(['selectedPlatforms', 'platform']).then((result) => {
				let currentPlatforms = result.selectedPlatforms;
				if (!Array.isArray(currentPlatforms)) {
					currentPlatforms = result.platform ? [result.platform] : [];
				}

				const isSelecting = !currentPlatforms.includes(platformClicked);
				let nextPlatforms;
				if (currentPlatforms.includes(platformClicked)) {
					nextPlatforms = currentPlatforms.filter((p) => p !== platformClicked);
				} else {
					nextPlatforms = [...currentPlatforms, platformClicked];
				}

				setSelectedPlatforms(nextPlatforms);

				if (isSelecting && platformClicked === 'gitlab') {
					promptGitLabInstanceOnSelection();
				} else if (isSelecting) {
					setTimeout(() => {
						const inp = document.getElementById(`dropdown-${platformClicked}Username`);
						if (inp && !inp.value.trim()) {
							inp.focus();
						}
					}, 50);
				}
			});
		});
	});
	setupDropdownUsernameSync();
}

document.addEventListener('click', (e) => {
	if (customDropdown && dropdownList && !customDropdown.contains(e.target)) {
		customDropdown.classList.remove('open');
		dropdownList.classList.add('hidden');
	}
});

// Keyboard navigation
const platformDropdownBtn = document.getElementById('platformDropdownBtn');
if (platformDropdownBtn && customDropdown && dropdownList) {
	platformDropdownBtn.addEventListener('keydown', (e) => {
		if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			customDropdown.classList.add('open');
			dropdownList.classList.remove('hidden');
			const firstLi = dropdownList.querySelector('li');
			if (firstLi) firstLi.focus();
		}
	});
}
if (dropdownList && customDropdown && dropdownBtn) {
	dropdownList.querySelectorAll('li').forEach((item, idx, arr) => {
		item.setAttribute('tabindex', '0');
		item.addEventListener('keydown', (e) => {
			if (e.target !== item) return;
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				(arr[idx + 1] || arr[0]).focus();
			} else if (e.key === 'ArrowUp') {
				e.preventDefault();
				(arr[idx - 1] || arr[arr.length - 1]).focus();
			} else if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				item.click();
			} else if (e.key === 'Escape') {
				customDropdown.classList.remove('open');
				dropdownList.classList.add('hidden');
				dropdownBtn.focus();
			}
		});
	});
}

// On load, restore platforms from storage
browser.storage.local.get(['selectedPlatforms', 'platform']).then((result) => {
	let platforms = result.selectedPlatforms;
	if (!Array.isArray(platforms)) {
		platforms = result.platform ? [result.platform] : [];
	}
	const primaryPlatform = platforms[0] || '';
	if (platformSelectHidden) {
		platformSelectHidden.value = primaryPlatform;
	}
	lastPlatform = primaryPlatform;
	renderPlatformDropdownSelected(platforms);
	updateDropdownCheckboxes(platforms);
	updateSettingsPlatformCheckboxes(platforms);
	updateDropdownUsernameVisibility(platforms);
	updatePlatformUI(platforms);
});

// Settings page circular platform checkboxes change listeners
['github', 'gitlab', 'codeberg'].forEach((platform) => {
	const cb = document.getElementById(`settingsPlatformCheck-${platform}`);
	if (cb) {
		cb.addEventListener('change', () => {
			browser.storage.local.get(['selectedPlatforms', 'platform']).then((result) => {
				let currentPlatforms = result.selectedPlatforms;
				if (!Array.isArray(currentPlatforms)) {
					currentPlatforms = result.platform ? [result.platform] : [];
				}

				let nextPlatforms;
				if (cb.checked) {
					nextPlatforms = currentPlatforms.includes(platform) ? currentPlatforms : [...currentPlatforms, platform];
				} else {
					nextPlatforms = currentPlatforms.filter((p) => p !== platform);
				}

				setSelectedPlatforms(nextPlatforms);
				if (cb.checked && platform === 'gitlab' && !currentPlatforms.includes(platform)) {
					promptGitLabInstanceOnSelection();
				}
			});
		});
	}
});

// Tooltip bubble
const popupRoot = document.getElementById('popupRoot');
document.querySelectorAll('.tooltip-container').forEach((container) => {
	const bubble = container.querySelector('.tooltip-bubble');
	if (!bubble) return;

	function clearTooltipPosition() {
		bubble.style.left = '';
		bubble.style.top = '';
	}

	function positionTooltip() {
		const icon = container.querySelector('.question-icon') || container;
		const rect = icon.getBoundingClientRect();
		const bubbleRect = bubble.getBoundingClientRect();
		const padding = 8;

		let top = rect.top + window.scrollY;
		let left = rect.right + padding + window.scrollX;

		if (left + bubbleRect.width > window.innerWidth - 10) {
			left = rect.left - bubbleRect.width - padding + window.scrollX;
		}
		if (left < 8) left = 8;
		if (top + bubbleRect.height > window.innerHeight - 10) {
			top = rect.top - bubbleRect.height - padding + window.scrollY;
		}
		if (top < 8) top = 8;

		bubble.style.left = left + 'px';
		bubble.style.top = top + 'px';
	}

	container.addEventListener('mouseenter', positionTooltip);
	container.addEventListener('focusin', positionTooltip);
	container.addEventListener('mousemove', positionTooltip);
	container.addEventListener('mouseleave', clearTooltipPosition);
	container.addEventListener('focusout', clearTooltipPosition);
	popupRoot?.addEventListener('scroll', clearTooltipPosition, { passive: true });
});

// Radio button click handlers with toggle functionality
document.querySelectorAll('input[name="timeframe"]').forEach((radio) => {
	radio.addEventListener('click', function () {
		if (this.dataset.wasChecked === 'true') {
			this.checked = false;
			this.dataset.wasChecked = 'false';

			const startDateInput = document.getElementById('startingDate');
			const endDateInput = document.getElementById('endingDate');
			if (startDateInput) startDateInput.readOnly = false;
			if (endDateInput) endDateInput.readOnly = false;

			browser.storage.local.set({
				yesterdayContribution: false,
				weeklyContribution: false,
				selectedTimeframe: null,
			});
		} else {
			document.querySelectorAll('input[name="timeframe"]').forEach((r) => {
				r.dataset.wasChecked = 'false';
			});
			this.dataset.wasChecked = 'true';
			toggleRadio(this);
		}
	});

	// Handle clicks on links within scrumReport to open in new tabs
	document.addEventListener(
		'click',
		(e) => {
			const target = e.target.closest('a');
			if (target && target.closest('#scrumReport')) {
				e.preventDefault();
				e.stopPropagation();
				e.stopImmediatePropagation();
				const href = target.getAttribute('href');
				if (href && href.startsWith('http')) {
					browser.tabs.create({ url: href });
				}
				return false;
			}
		},
		true,
	); // Use capture phase to handle before contentEditable
});

// refresh cache button

{
	const localRefreshCacheBtn = document.getElementById('refreshCache');
	if (localRefreshCacheBtn) {
		localRefreshCacheBtn.addEventListener('click', async function () {
			const originalText = this.innerHTML;

			this.classList.add('loading');
			this.innerHTML = `<i class="fa fa-refresh fa-spin"></i><span>${browser.i18n.getMessage('refreshingButton')}</span>`;
			this.disabled = true;

			try {
				// Clear all caches
				const keysToRemove = ['githubCache', 'repoCache', 'gitlabRepoCache', 'gitlabCache', 'codebergCache'];
				await browser.storage.local.remove(keysToRemove);

				// Clear in-memory cache for all active platforms
				const items = await browser.storage.local.get(['platform', 'selectedPlatforms']);
				const platforms = Array.isArray(items.selectedPlatforms)
					? items.selectedPlatforms
					: items.platform
						? [items.platform]
						: [];
				for (const p of platforms) {
					const helper = window.PlatformRegistry?.get(p);
					if (helper && typeof helper.forceDataRefresh === 'function') {
						await helper.forceDataRefresh();
					} else {
						const fallbackFn =
							p === 'gitlab'
								? window.forceGitlabDataRefresh
								: p === 'codeberg'
									? window.forceCodebergDataRefresh
									: window.forceGithubDataRefresh;
						if (typeof fallbackFn === 'function') {
							await fallbackFn();
						}
					}
				}

				// Clear Next Plans cache and fetch them again
				localStorage.removeItem('nextPlansCache');
				if (window.loadAssignedIssues) {
					window.loadAssignedIssues();
				}

				// Clear the scrum report
				const scrumReport = document.getElementById('scrumReport');
				if (scrumReport) {
					scrumReport.dataset.copyPlaceholder = 'true';
					scrumReport.innerHTML = `<p style="text-align: center; color: #666; padding: 20px;">${browser.i18n.getMessage('cacheClearedMessage')}</p>`;
					window.updateCopyButtonState?.();
				}

				if (typeof availableRepos !== 'undefined') {
					availableRepos = [];
				}

				const repoStatus = document.getElementById('repoStatus');
				if (repoStatus) {
					repoStatus.textContent = '';
				}

				this.innerHTML = `<i class="fa fa-check"></i><span>${browser.i18n.getMessage('cacheClearedButton')}</span>`;
				this.classList.remove('loading');

				// Do NOT trigger report generation automatically

				setTimeout(() => {
					this.innerHTML = originalText;
					this.disabled = false;
				}, 2000);
			} catch (error) {
				console.error('Cache clear failed:', error);
				this.innerHTML = `<i class="fa fa-exclamation-triangle"></i><span>${browser.i18n.getMessage('cacheClearFailed')}</span>`;
				this.classList.remove('loading');

				setTimeout(() => {
					this.innerHTML = originalText;
					this.disabled = false;
				}, 3000);
			}
		});
	}
}

function toggleRadio(radio) {
	const startDateInput = document.getElementById('startingDate');
	const endDateInput = document.getElementById('endingDate');

	console.log('Toggling radio:', radio.id);

	if (radio.id === 'yesterdayContribution') {
		if (startDateInput) startDateInput.value = getYesterday();
		if (endDateInput) endDateInput.value = getToday();
	} else if (radio.id === 'weeklyContribution') {
		if (startDateInput) startDateInput.value = getWeekAgo();
		if (endDateInput) endDateInput.value = getToday();
	}

	if (startDateInput) startDateInput.readOnly = true;
	if (endDateInput) endDateInput.readOnly = true;

	if (startDateInput && endDateInput) {
		browser.storage.local
			.set({
				startingDate: startDateInput.value,
				endingDate: endDateInput.value,
				yesterdayContribution: radio.id === 'yesterdayContribution',
				weeklyContribution: radio.id === 'weeklyContribution',
				selectedTimeframe: radio.id,
				githubCache: null, // Clear cache to force new fetch
			})
			.then(() => {
				console.log('State saved, dates:', {
					start: startDateInput.value,
					end: endDateInput.value,
				});

				triggerRepoFetchIfEnabled();
			});
	} else {
		browser.storage.local
			.set({
				yesterdayContribution: radio.id === 'yesterdayContribution',
				weeklyContribution: radio.id === 'weeklyContribution',
				selectedTimeframe: radio.id,
				githubCache: null,
			})
			.then(() => {
				triggerRepoFetchIfEnabled();
			});
	}
}

async function triggerRepoFetchIfEnabled() {
	const storage = await browser.storage.local.get(['selectedPlatforms', 'platform']);
	const platforms = Array.isArray(storage.selectedPlatforms)
		? storage.selectedPlatforms
		: storage.platform
			? [storage.platform]
			: [];
	for (const p of platforms) {
		const helper = window.PlatformRegistry?.get(p);
		if (helper && helper.triggerRepoFetchIfEnabled) {
			await helper.triggerRepoFetchIfEnabled();
		}
	}
}

// Keyboard shortcuts: Ctrl+G / Cmd+G to generate, Ctrl+Shift+Y / Cmd+Shift+Y to copy, Ctrl+Shift+M / Cmd+Shift+M to insert in email
document.addEventListener('keydown', (e) => {
	if (!document.hasFocus()) {
		return;
	}

	const target = e.target;
	const tagName = target?.tagName;
	const editableAncestor = typeof target?.closest === 'function' ? target.closest('[contenteditable="true"]') : null;
	const isFormField = tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT';
	const isContentEditable = !!(editableAncestor || (target && target.isContentEditable));

	if (isFormField || isContentEditable) {
		return;
	}

	const key = (e.key || '').toLowerCase();
	const modifier = isMacOS() ? e.metaKey : e.ctrlKey;

	const generateBtn = document.getElementById('generateReport');
	const copyBtn = document.getElementById('copyReport');
	const insertEmailBtn = document.getElementById('insertInEmail');

	if (modifier && !e.shiftKey && !e.altKey && key === 'g' && !e.repeat && generateBtn && !generateBtn.disabled) {
		e.preventDefault();
		showShortcutNotification('generatingReportNotification');
		generateBtn._triggeredByShortcut = true;
		generateBtn.click();
	}

	if (modifier && e.shiftKey && !e.altKey && key === 'y' && !e.repeat && copyBtn && !copyBtn.disabled) {
		e.preventDefault();
		showShortcutNotification('copyingReportNotification');
		copyBtn._triggeredByShortcut = true;
		copyBtn.click();
	}

	if (modifier && e.shiftKey && !e.altKey && key === 'm' && !e.repeat && insertEmailBtn && !insertEmailBtn.disabled) {
		e.preventDefault();
		showShortcutNotification('insertingInEmailNotification');
		insertEmailBtn._triggeredByShortcut = true;
		insertEmailBtn.click();
	}
});

// Validate organization only when user is done typing (on blur)
function handleOrgInputBlurValidation(org) {
	const helper = window.PlatformRegistry?.get('github');
	if (helper && helper.validateOrgOnBlur) {
		helper.validateOrgOnBlur(org);
	}
}

// Rate Limit Warning banner management
(function () {
	let rateLimitTimeout;
	const rateLimitWarning = document.getElementById('rateLimitWarning');
	const closeRateLimitWarning = document.getElementById('closeRateLimitWarning');

	if (rateLimitWarning && closeRateLimitWarning) {
		closeRateLimitWarning.addEventListener('click', () => {
			rateLimitWarning.classList.add('hidden');
			if (rateLimitTimeout) {
				clearTimeout(rateLimitTimeout);
			}
		});
	}

	window.showRateLimitWarning = function (resetTimestamp = null, platformName = 'GitHub') {
		const banner = document.getElementById('rateLimitWarning');
		const textEl = document.getElementById('rateLimitWarningText');
		if (textEl && window.rateLimitUtils?.buildRateLimitMessage) {
			textEl.textContent = window.rateLimitUtils.buildRateLimitMessage({
				platform: platformName || 'GitHub',
				resetTimestamp,
				variant: 'warning',
			});
		}
		if (banner) {
			banner.classList.remove('hidden');
			if (rateLimitTimeout) {
				clearTimeout(rateLimitTimeout);
			}
			rateLimitTimeout = setTimeout(() => {
				banner.classList.add('hidden');
			}, 8000);
		}
	};
})();
