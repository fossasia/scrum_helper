const platformUsernameElement = document.getElementById('platformUsername');
const githubTokenElement = document.getElementById('githubToken');
const gitlabTokenElement = document.getElementById('gitlabToken');
const cacheInputElement = document.getElementById('cacheInput');
const projectNameElement = document.getElementById('projectName');
const yesterdayContributionElement = document.getElementById('yesterdayContribution');
const weeklyContributionElement = document.getElementById('weeklyContribution');
const startingDateElement = document.getElementById('startingDate');
const endingDateElement = document.getElementById('endingDate');
const showOpenLabelElement = document.getElementById('showOpenLabel');

const userReasonElement = null;

const showCommitsElement = document.getElementById('showCommits');
const codebergTokenElement = document.getElementById('codebergToken');
const codebergApiBaseUrlElement = document.getElementById('codebergApiBaseUrl');
const includeNextPlansElement = document.getElementById('includeNextPlans');

const smtpSenderEmailElement = document.getElementById('smtpSenderEmail');
const smtpServerElement = document.getElementById('smtpServer');
const smtpPortElement = document.getElementById('smtpPort');
const smtpUsernameElement = document.getElementById('smtpUsername');
const smtpPasswordElement = document.getElementById('smtpPassword');
const smtpRecipientsElement = document.getElementById('smtpRecipients');

if (!window.scrumDateRangeUtils) {
	window.scrumDateRangeUtils = {
		formatLocalDate(date) {
			// scrumDateUtils comes from scrumHelper.js, which loads after
			// main.js in popup.html, so this must only be called after
			// DOMContentLoaded.
			return window.scrumDateUtils.formatLocalDate(date);
		},
		getLocalTodayString() {
			return this.formatLocalDate(new Date());
		},
		getLocalYesterdayString() {
			const yesterday = new Date();
			yesterday.setDate(yesterday.getDate() - 1);

			return this.formatLocalDate(yesterday);
		},
		getLocalWeekAgoString() {
			const weekAgo = new Date();
			weekAgo.setDate(weekAgo.getDate() - 7);

			return this.formatLocalDate(weekAgo);
		},
		normalizeAndSync(startDateInput, endDateInput) {
			if (!startDateInput || !endDateInput) return false;
			const today = this.getLocalTodayString();
			const originalStartDate = startDateInput.value;
			const originalEndDate = endDateInput.value;

			let normalizedStartDate = originalStartDate;
			let normalizedEndDate = originalEndDate;

			if (normalizedStartDate && normalizedStartDate > today) {
				normalizedStartDate = today;
			}
			if (normalizedEndDate && normalizedEndDate > today) {
				normalizedEndDate = today;
			}
			if (normalizedStartDate && normalizedEndDate && normalizedStartDate > normalizedEndDate) {
				normalizedEndDate = '';
			}

			const didChange = normalizedStartDate !== originalStartDate || normalizedEndDate !== originalEndDate;

			if (didChange) {
				startDateInput.value = normalizedStartDate;
				endDateInput.value = normalizedEndDate;
			}

			const startDate = startDateInput.value;
			startDateInput.max = today;
			endDateInput.min = startDate || '';
			endDateInput.max = today;

			return didChange;
		},
		normalizeDateRangeValues(startDateInput, endDateInput) {
			if (!startDateInput || !endDateInput) return false;
			const originalStartDate = startDateInput.value;
			const originalEndDate = endDateInput.value;

			this.normalizeAndSync(startDateInput, endDateInput);

			return startDateInput.value !== originalStartDate || endDateInput.value !== originalEndDate;
		},
		persistDateRange(startDateInput, endDateInput) {
			if (!startDateInput || !endDateInput) return;
			browser.storage.local.set({
				startingDate: startDateInput.value,
				endingDate: endDateInput.value,
			});
		},
		normalizeSyncAndPersistDateRange(startDateInput, endDateInput) {
			if (!startDateInput || !endDateInput) return;
			this.normalizeDateRangeValues(startDateInput, endDateInput);
			this.persistDateRange(startDateInput, endDateInput);
		},
	};
}

if (!window.reportIdentityUtils) {
	window.reportIdentityUtils = {
		normalizePlatforms(platforms, fallback = '') {
			if (Array.isArray(platforms)) {
				return Array.from(new Set(platforms)).sort();
			}
			const list = fallback ? [fallback] : [];
			return Array.from(new Set(list)).sort();
		},

		// Same hashed marker the platform cache keys use; raw tokens are
		// never written into a persisted identity.
		tokenMarker(token) {
			if (!token) return 'noauth';
			let hash = 0;
			for (let i = 0; i < token.length; i++) {
				hash = (hash << 5) - hash + token.charCodeAt(i);
				hash |= 0;
			}
			return `auth-${Math.abs(hash).toString(16)}`;
		},

		normalizeBaseUrl(value, fallback) {
			const raw = (typeof value === 'string' && value.trim() ? value.trim() : fallback).replace(/\/+$/, '');
			try {
				const parsed = new URL(raw);
				return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}`;
			} catch {
				return raw.toLowerCase();
			}
		},

		buildReportIdentity(source = {}) {
			const platforms = this.normalizePlatforms(source.platforms ?? source.selectedPlatforms, source.platform ?? '');

			const srcUsernames = source.usernames || {};
			const usernames = {
				github: (
					srcUsernames.github ??
					source.githubUsername ??
					(source.platform === 'github' ? source.platformUsername : '') ??
					''
				).trim(),
				gitlab: (
					srcUsernames.gitlab ??
					source.gitlabUsername ??
					(source.platform === 'gitlab' ? source.platformUsername : '') ??
					''
				).trim(),
				codeberg: (
					srcUsernames.codeberg ??
					source.codebergUsername ??
					(source.platform === 'codeberg' ? source.platformUsername : '') ??
					''
				).trim(),
			};

			const srcFilters = source.filters || {};
			const rawSelectedRepos = srcFilters.selectedRepos ?? source.selectedRepos;
			const selectedRepos = Array.isArray(rawSelectedRepos) ? Array.from(new Set(rawSelectedRepos)).sort() : [];

			const rawSelectedGitlabRepos = srcFilters.selectedGitlabRepos ?? source.selectedGitlabRepos;
			const selectedGitlabRepos = Array.isArray(rawSelectedGitlabRepos)
				? Array.from(new Set(rawSelectedGitlabRepos)).sort()
				: [];

			const filters = {
				useRepoFilter: Boolean(srcFilters.useRepoFilter ?? source.useRepoFilter),
				selectedRepos,
				useGitlabRepoFilter: Boolean(srcFilters.useGitlabRepoFilter ?? source.useGitlabRepoFilter),
				selectedGitlabRepos,
				orgName: (srcFilters.orgName ?? source.orgName ?? '').trim(),
				gitlabGroupName: (srcFilters.gitlabGroupName ?? source.gitlabGroupName ?? '').trim(),
				showCommits: Boolean(srcFilters.showCommits ?? source.showCommits),
				onlyIssues: Boolean(srcFilters.onlyIssues ?? source.onlyIssues),
				onlyPRs: Boolean(srcFilters.onlyPRs ?? source.onlyPRs),
				onlyRevPRs: Boolean(srcFilters.onlyRevPRs ?? source.onlyRevPRs),
				onlyMergedPRs: Boolean(srcFilters.onlyMergedPRs ?? source.onlyMergedPRs),
				includeUpdatedPRs: (srcFilters.includeUpdatedPRs ?? source.includeUpdatedPRs) !== false,
				includeUpdatedIssues: (srcFilters.includeUpdatedIssues ?? source.includeUpdatedIssues) !== false,
				includeNextPlans: Boolean(srcFilters.includeNextPlans ?? source.includeNextPlans),
				includeBlockers: Boolean(srcFilters.includeBlockers ?? source.includeBlockers),
				selectedTimeframe: srcFilters.selectedTimeframe ?? source.selectedTimeframe ?? '',
				yesterdayContribution: Boolean(srcFilters.yesterdayContribution ?? source.yesterdayContribution),
				weeklyContribution: Boolean(srcFilters.weeklyContribution ?? source.weeklyContribution),
				startingDate: srcFilters.startingDate ?? source.startingDate ?? '',
				endingDate: srcFilters.endingDate ?? source.endingDate ?? '',
				projectName: (srcFilters.projectName ?? source.projectName ?? '').trim(),
				showOpenLabel: (srcFilters.showOpenLabel ?? source.showOpenLabel) !== false,
			};

			// A report fetched with one account's token (or from one
			// instance) must not be restored as another's, so the identity
			// carries hashed token markers and normalized instance URLs.
			const srcAuthMarkers = source.authMarkers || {};
			const authMarkers = {
				github: srcAuthMarkers.github ?? this.tokenMarker(source.githubToken),
				gitlab: srcAuthMarkers.gitlab ?? this.tokenMarker(source.gitlabToken),
				codeberg: srcAuthMarkers.codeberg ?? this.tokenMarker(source.codebergToken),
			};

			const srcBaseUrls = source.baseUrls || {};
			const baseUrls = {
				gitlab: this.normalizeBaseUrl(srcBaseUrls.gitlab ?? source.gitlabBaseUrl, 'https://gitlab.com/api/v4'),
				codeberg: this.normalizeBaseUrl(
					srcBaseUrls.codeberg ?? source.codebergApiBaseUrl,
					'https://codeberg.org/api/v1',
				),
			};

			const srcCacheKeys = source.cacheKeys || {};
			const cacheKeys = {
				github: srcCacheKeys.github ?? source.githubCache?.cacheKey ?? null,
				gitlab: srcCacheKeys.gitlab ?? source.gitlabCache?.cacheKey ?? null,
				codeberg: srcCacheKeys.codeberg ?? source.codebergCache?.cacheKey ?? null,
			};

			return {
				platforms,
				usernames,
				filters,
				cacheKeys,
				authMarkers,
				baseUrls,
			};
		},

		isIdentityMatch(persisted, current) {
			if (!persisted || !current) return false;

			const pPlatforms = Array.isArray(persisted.platforms) ? persisted.platforms : [];
			const cPlatforms = Array.isArray(current.platforms) ? current.platforms : [];
			if (pPlatforms.length !== cPlatforms.length) return false;
			for (let i = 0; i < cPlatforms.length; i++) {
				if (pPlatforms[i] !== cPlatforms[i]) return false;
			}

			for (const p of cPlatforms) {
				const pUser = (persisted.usernames?.[p] || '').trim();
				const cUser = (current.usernames?.[p] || '').trim();
				if (pUser !== cUser) return false;
			}

			const pf = persisted.filters || {};
			const cf = current.filters || {};

			if (Boolean(pf.useRepoFilter) !== Boolean(cf.useRepoFilter)) return false;
			if (Boolean(pf.useGitlabRepoFilter) !== Boolean(cf.useGitlabRepoFilter)) return false;

			const pRepos = Array.isArray(pf.selectedRepos) ? pf.selectedRepos : [];
			const cRepos = Array.isArray(cf.selectedRepos) ? cf.selectedRepos : [];
			if (pRepos.length !== cRepos.length || !pRepos.every((r, idx) => r === cRepos[idx])) return false;

			const pGlRepos = Array.isArray(pf.selectedGitlabRepos) ? pf.selectedGitlabRepos : [];
			const cGlRepos = Array.isArray(cf.selectedGitlabRepos) ? cf.selectedGitlabRepos : [];
			if (pGlRepos.length !== cGlRepos.length || !pGlRepos.every((r, idx) => r === cGlRepos[idx])) return false;

			if ((pf.orgName || '').trim() !== (cf.orgName || '').trim()) return false;
			if ((pf.gitlabGroupName || '').trim() !== (cf.gitlabGroupName || '').trim()) return false;
			if (Boolean(pf.showCommits) !== Boolean(cf.showCommits)) return false;
			if (Boolean(pf.onlyIssues) !== Boolean(cf.onlyIssues)) return false;
			if (Boolean(pf.onlyPRs) !== Boolean(cf.onlyPRs)) return false;
			if (Boolean(pf.onlyRevPRs) !== Boolean(cf.onlyRevPRs)) return false;
			if (Boolean(pf.onlyMergedPRs) !== Boolean(cf.onlyMergedPRs)) return false;
			if (cPlatforms.includes('github')) {
				if ((pf.includeUpdatedPRs !== false) !== (cf.includeUpdatedPRs !== false)) return false;
				if ((pf.includeUpdatedIssues !== false) !== (cf.includeUpdatedIssues !== false)) return false;
			}
			if (Boolean(pf.includeNextPlans) !== Boolean(cf.includeNextPlans)) return false;
			if (Boolean(pf.includeBlockers) !== Boolean(cf.includeBlockers)) return false;
			if ((pf.selectedTimeframe || '') !== (cf.selectedTimeframe || '')) return false;
			if (Boolean(pf.yesterdayContribution) !== Boolean(cf.yesterdayContribution)) return false;
			if (Boolean(pf.weeklyContribution) !== Boolean(cf.weeklyContribution)) return false;
			if ((pf.startingDate || '') !== (cf.startingDate || '')) return false;
			if ((pf.endingDate || '') !== (cf.endingDate || '')) return false;
			if ((pf.projectName || '').trim() !== (cf.projectName || '').trim()) return false;
			if ((pf.showOpenLabel !== false) !== (cf.showOpenLabel !== false)) return false;

			for (const p of cPlatforms) {
				const pKey = persisted.cacheKeys?.[p] ?? null;
				const cKey = current.cacheKeys?.[p] ?? null;
				if (pKey !== cKey) return false;
				// Identities saved before auth markers existed cannot prove
				// which account fetched the report, so they never match.
				if (!persisted.authMarkers?.[p] || persisted.authMarkers[p] !== current.authMarkers?.[p]) return false;
				if (p === 'gitlab' || p === 'codeberg') {
					if (!persisted.baseUrls?.[p] || persisted.baseUrls[p] !== current.baseUrls?.[p]) return false;
				}
			}

			return true;
		},

		areActivePlatformCachesValid(platforms, platformCaches = {}, ttlMs = 600000, usernames = null) {
			if (!Array.isArray(platforms) || platforms.length === 0) return false;
			const targetPlatforms = usernames ? platforms.filter((p) => Boolean(usernames[p])) : platforms;
			if (targetPlatforms.length === 0) return false;
			const now = Date.now();
			for (const p of targetPlatforms) {
				const cache = platformCaches[p];
				if (!cache || !cache.data) return false;
				const ts = typeof cache.timestamp === 'number' ? cache.timestamp : 0;
				if (ts <= 0 || now - ts >= ttlMs) return false;
			}
			return true;
		},
	};
}

if (!window.scrumHelperToast) {
	window.SCRUM_TOAST_ANIM_MS = window.SCRUM_TOAST_ANIM_MS || 200;
	window.scrumHelperToast = function scrumHelperToast(message, options = {}) {
		if (!message || typeof document === 'undefined') return null;

		const { duration = 2000, variant = 'info' } = options;

		const toastId = 'scrum-helper-toast';
		const existingToast = document.getElementById(toastId);
		if (existingToast) existingToast.remove();

		const toast = document.createElement('div');
		toast.id = toastId;
		toast.className = `scrum-toast scrum-toast--${variant}`;
		toast.textContent = message;

		// Accessibility: announce via screen readers
		if (variant === 'error') {
			toast.setAttribute('role', 'alert');
			toast.setAttribute('aria-live', 'assertive');
		} else {
			toast.setAttribute('role', 'status');
			toast.setAttribute('aria-live', 'polite');
		}
		toast.setAttribute('aria-atomic', 'true');

		const container = document.getElementById('scrumHelperToastContainer') || document.body;
		container.appendChild(toast);

		requestAnimationFrame(() => {
			toast.classList.add('scrum-toast--visible');
		});

		window.setTimeout(() => {
			toast.classList.remove('scrum-toast--visible');
			window.setTimeout(() => {
				if (toast.parentNode) toast.parentNode.removeChild(toast);
			}, window.SCRUM_TOAST_ANIM_MS);
		}, duration);

		return toast;
	};
}

if (!window.clearScrumHelperToast) {
	window.clearScrumHelperToast = function clearScrumHelperToast() {
		const toast = document.getElementById('scrum-helper-toast');
		if (toast) toast.remove();
		const container = document.getElementById('scrumHelperToastContainer');
		if (container) {
			container.querySelectorAll('.scrum-toast').forEach((t) => t.remove());
		}
	};
}

// Backwards-compatible wrapper used across the codebase
if (!window.showPopupMessage) {
	window.showPopupMessage = function showPopupMessage(message, options = {}) {
		const opts = Object.assign({ duration: 2000, variant: 'info' }, options || {});
		return window.scrumHelperToast?.(message, opts);
	};
}

/**
 * Triggers a shake animation and single-border error styling on a target input or element.
 * Reusable utility across all inputs, dropdowns, and containers.
 */
if (!window.triggerInputError) {
	window.triggerInputError = function triggerInputError(target, options = {}) {
		const el = typeof target === 'string' ? document.getElementById(target) : target;
		if (!el) return null;

		const { error = true, focus = false, scroll = false, clearOnInput = true, duration = 820 } = options;

		if (error) {
			el.classList.add('input-error');
		}

		// Restart shake animation cleanly if already running
		el.classList.remove('shake-animation');
		void el.offsetWidth; // Force reflow to restart CSS animation
		el.classList.add('shake-animation');

		if (focus && typeof el.focus === 'function') {
			el.focus();
		}

		if (scroll && typeof el.scrollIntoView === 'function') {
			el.scrollIntoView({ behavior: 'smooth', block: 'center' });
		}

		if (el._shakeTimeout) {
			clearTimeout(el._shakeTimeout);
		}
		el._shakeTimeout = setTimeout(() => {
			el.classList.remove('shake-animation');
			el._shakeTimeout = null;
		}, duration);

		if (error && clearOnInput && !el._inputErrorClearBound) {
			const removeError = () => {
				el.classList.remove('input-error');
				el.removeEventListener('input', removeError);
				el.removeEventListener('change', removeError);
				el._inputErrorClearBound = false;
			};
			el.addEventListener('input', removeError);
			el.addEventListener('change', removeError);
			el._inputErrorClearBound = true;
		}

		return el;
	};
}

if (!window.shakeElement) {
	window.shakeElement = function shakeElement(target, duration = 820) {
		return window.triggerInputError ? window.triggerInputError(target, { error: false, duration }) : null;
	};
}

function handleBodyOnLoad() {
	// Migration: Handle existing users with old platformUsername storage
	browser.storage.local.get(['platform', 'platformUsername']).then((result) => {
		if (result.platformUsername && result.platform) {
			// Migrate old platformUsername to platform-specific storage
			const platformUsernameKey = `${result.platform}Username`;
			browser.storage.local.set({ [platformUsernameKey]: result.platformUsername });
			// Remove the old key
			browser.storage.local.remove(['platformUsername']);
			console.log(`[MIGRATION] Migrated platformUsername to ${platformUsernameKey}`);
		}
	});

	browser.storage.local
		.get([
			'platform',
			'githubUsername',
			'gitlabUsername',
			'projectName',
			'startingDate',
			'endingDate',
			'showOpenLabel',
			'userReason',
			'yesterdayContribution',
			'weeklyContribution',
			'selectedTimeframe',
			'cacheInput',
			'githubToken',
			'gitlabToken',
			'codebergUsername',
			'codebergToken',
			'codebergApiBaseUrl',
			'showCommits',
			'includeNextPlans',
			'smtpSenderEmail',
			'smtpServer',
			'smtpPort',
			'smtpUsername',
			'smtpPassword',
			'smtpRecipients',
		])
		.then((items) => {
			// Load platform-specific username
			const platform = items.platform || 'github';
			const platformUsernameKey = `${platform}Username`;
			if (items[platformUsernameKey] && platformUsernameElement) {
				platformUsernameElement.value = items[platformUsernameKey];
			}

			if (items.githubToken && githubTokenElement) {
				githubTokenElement.value = items.githubToken;
			}
			if (items.gitlabToken && gitlabTokenElement) {
				gitlabTokenElement.value = items.gitlabToken;
			}
			if (codebergTokenElement && items.codebergToken) {
				codebergTokenElement.value = items.codebergToken;
			}
			if (codebergApiBaseUrlElement) {
				codebergApiBaseUrlElement.value = items.codebergApiBaseUrl || 'https://codeberg.org/api/v1';
			}
			if (items.projectName && projectNameElement) {
				projectNameElement.value = items.projectName;
			}
			if (items.cacheInput && cacheInputElement) {
				cacheInputElement.value = items.cacheInput;
			}
			if (items.smtpSenderEmail && smtpSenderEmailElement) {
				smtpSenderEmailElement.value = items.smtpSenderEmail;
			}
			if (items.smtpServer && smtpServerElement) {
				smtpServerElement.value = items.smtpServer;
			}
			if (items.smtpPort && smtpPortElement) {
				smtpPortElement.value = items.smtpPort;
			}
			if (items.smtpUsername && smtpUsernameElement) {
				smtpUsernameElement.value = items.smtpUsername;
			}
			if (items.smtpPassword && smtpPasswordElement) {
				smtpPasswordElement.value = items.smtpPassword;
			}
			if (items.smtpRecipients && smtpRecipientsElement) {
				smtpRecipientsElement.value = items.smtpRecipients;
			}
			if (items.endingDate && endingDateElement) {
				endingDateElement.value = items.endingDate;
			}
			if (items.startingDate && startingDateElement) {
				startingDateElement.value = items.startingDate;
			}
			if (startingDateElement && endingDateElement) {
				const wasNormalizedOnLoad = window.scrumDateRangeUtils.normalizeDateRangeValues(
					startingDateElement,
					endingDateElement,
				);
				if (wasNormalizedOnLoad) {
					window.scrumDateRangeUtils.persistDateRange(startingDateElement, endingDateElement);
				}
			}
			if (showOpenLabelElement) {
				if (items.showOpenLabel) {
					showOpenLabelElement.checked = items.showOpenLabel;
				} else if (items.showOpenLabel !== false) {
					// undefined
					showOpenLabelElement.checked = true;
					handleOpenLabelChange();
				}
			}

			let selectedTimeframe = items.selectedTimeframe;
			if (!selectedTimeframe) {
				if (items.yesterdayContribution) {
					selectedTimeframe = 'yesterdayContribution';
				} else if (items.weeklyContribution) {
					selectedTimeframe = 'weeklyContribution';
				} else if (items.yesterdayContribution !== false) {
					selectedTimeframe = 'yesterdayContribution';
				}
			}

			if (yesterdayContributionElement && weeklyContributionElement) {
				if (selectedTimeframe === 'yesterdayContribution') {
					yesterdayContributionElement.checked = true;
					weeklyContributionElement.checked = false;
					handleYesterdayContributionChange();
				} else if (selectedTimeframe === 'weeklyContribution') {
					weeklyContributionElement.checked = true;
					yesterdayContributionElement.checked = false;
					handleWeeklyContributionChange();
				} else {
					yesterdayContributionElement.checked = false;
					weeklyContributionElement.checked = false;
					handleYesterdayContributionChange();
					handleWeeklyContributionChange();
				}
			} else if (yesterdayContributionElement) {
				if (items.yesterdayContribution) {
					yesterdayContributionElement.checked = items.yesterdayContribution;
					handleYesterdayContributionChange();
				} else if (items.yesterdayContribution !== false) {
					yesterdayContributionElement.checked = true;
					handleYesterdayContributionChange();
				}
			}
			if (showCommitsElement) {
				if (items.showCommits) {
					showCommitsElement.checked = items.showCommits;
				} else {
					showCommitsElement.checked = false;
					handleShowCommitsChange();
				}
			}
			if (includeNextPlansElement) {
				if (items.includeNextPlans !== false) {
					includeNextPlansElement.checked = true;
				} else {
					includeNextPlansElement.checked = false;
				}
			}
		});
}

const refreshCacheBtn = document.getElementById('refreshCache');
if (refreshCacheBtn) {
	refreshCacheBtn.addEventListener('click', async (e) => {
		const button = e.currentTarget;
		button.classList.add('loading');
		button.disabled = true;

		setTimeout(() => {
			button.classList.remove('loading');
			button.disabled = false;
		}, 500);
	});
}

function handleStartingDateChange() {
	if (startingDateElement && endingDateElement) {
		window.scrumDateRangeUtils.normalizeSyncAndPersistDateRange(startingDateElement, endingDateElement);
	}
}
function handleEndingDateChange() {
	if (startingDateElement && endingDateElement) {
		window.scrumDateRangeUtils.normalizeSyncAndPersistDateRange(startingDateElement, endingDateElement);
	}
}

function handleYesterdayContributionChange() {
	if (!yesterdayContributionElement) return;
	const value = yesterdayContributionElement.checked;
	const labelElement = document.querySelector("label[for='yesterdayContribution']");
	const weeklyLabelElement = document.querySelector("label[for='weeklyContribution']");

	if (value) {
		if (startingDateElement) startingDateElement.readOnly = true;
		if (endingDateElement) endingDateElement.readOnly = true;
		if (endingDateElement) endingDateElement.value = getYesterday();
		if (startingDateElement) startingDateElement.value = getYesterday();
		if (startingDateElement && endingDateElement) {
			window.scrumDateRangeUtils.normalizeSyncAndPersistDateRange(startingDateElement, endingDateElement);
		}
		if (labelElement) {
			labelElement.classList.add('selectedLabel');
			labelElement.classList.remove('unselectedLabel');
		}
		if (weeklyLabelElement) {
			weeklyLabelElement.classList.remove('selectedLabel');
			weeklyLabelElement.classList.add('unselectedLabel');
		}
		browser.storage.local.set({
			yesterdayContribution: true,
			weeklyContribution: false,
			selectedTimeframe: 'yesterdayContribution',
		});
	} else {
		const weeklyChecked = weeklyContributionElement ? weeklyContributionElement.checked : false;
		if (!weeklyChecked) {
			if (startingDateElement) startingDateElement.readOnly = false;
			if (endingDateElement) endingDateElement.readOnly = false;
			if (startingDateElement && endingDateElement) {
				window.scrumDateRangeUtils.normalizeDateRangeValues(startingDateElement, endingDateElement);
			}
		}
		if (labelElement) {
			labelElement.classList.add('unselectedLabel');
			labelElement.classList.remove('selectedLabel');
		}
	}
}

function handleWeeklyContributionChange() {
	if (!weeklyContributionElement) return;
	const value = weeklyContributionElement.checked;
	const labelElement = document.querySelector("label[for='weeklyContribution']");
	const yesterdayLabelElement = document.querySelector("label[for='yesterdayContribution']");

	if (value) {
		if (startingDateElement) startingDateElement.readOnly = true;
		if (endingDateElement) endingDateElement.readOnly = true;
		if (endingDateElement) endingDateElement.value = getToday();
		if (startingDateElement) startingDateElement.value = getWeekAgo();
		if (startingDateElement && endingDateElement) {
			window.scrumDateRangeUtils.normalizeSyncAndPersistDateRange(startingDateElement, endingDateElement);
		}
		if (labelElement) {
			labelElement.classList.add('selectedLabel');
			labelElement.classList.remove('unselectedLabel');
		}
		if (yesterdayLabelElement) {
			yesterdayLabelElement.classList.remove('selectedLabel');
			yesterdayLabelElement.classList.add('unselectedLabel');
		}
		browser.storage.local.set({
			yesterdayContribution: false,
			weeklyContribution: true,
			selectedTimeframe: 'weeklyContribution',
		});
	} else {
		const yesterdayChecked = yesterdayContributionElement ? yesterdayContributionElement.checked : false;
		if (!yesterdayChecked) {
			if (startingDateElement) startingDateElement.readOnly = false;
			if (endingDateElement) endingDateElement.readOnly = false;
			if (startingDateElement && endingDateElement) {
				window.scrumDateRangeUtils.normalizeDateRangeValues(startingDateElement, endingDateElement);
			}
		}
		if (labelElement) {
			labelElement.classList.add('unselectedLabel');
			labelElement.classList.remove('selectedLabel');
		}
	}
}

function getYesterday() {
	return window.scrumDateRangeUtils.getLocalYesterdayString();
}
function getWeekAgo() {
	return window.scrumDateRangeUtils.getLocalWeekAgoString();
}
function getToday() {
	return window.scrumDateRangeUtils.getLocalTodayString();
}

function handlePlatformUsernameChange() {
	if (!platformUsernameElement) return;
	const value = platformUsernameElement.value;
	browser.storage.local.get(['platform']).then((result) => {
		const platform = result.platform || 'github';
		const platformUsernameKey = `${platform}Username`;
		browser.storage.local.set({ [platformUsernameKey]: value });
	});
}
function handleGithubTokenChange() {
	const trimmed = githubTokenElement.value.trim();
	browser.storage.local.get(['githubToken']).then((items) => {
		const currentStored = items.githubToken || '';
		if (trimmed !== currentStored) {
			browser.storage.local.set({ githubToken: trimmed });
		}
	});
}
function handleGitlabTokenChange() {
	const trimmed = gitlabTokenElement.value.trim();
	browser.storage.local.get(['gitlabToken']).then((items) => {
		const currentStored = items.gitlabToken || '';
		if (trimmed !== currentStored) {
			browser.storage.local.set({ gitlabToken: trimmed });
		}
	});
}
function handleCodebergTokenChange() {
	const value = codebergTokenElement.value;
	browser.storage.local.set({ codebergToken: value });
}
function handleCodebergApiBaseUrlChange() {
	const value = codebergApiBaseUrlElement.value.trim() || 'https://codeberg.org/api/v1';
	browser.storage.local.set({ codebergApiBaseUrl: value });
}
function handleProjectNameChange() {
	if (!projectNameElement) return;
	const value = projectNameElement.value;
	browser.storage.local.set({ projectName: value });
}
function handleCacheInputChange() {
	if (!cacheInputElement) return;
	const value = cacheInputElement.value;
	browser.storage.local.set({ cacheInput: value });
}
function handleOpenLabelChange() {
	if (!showOpenLabelElement) return;
	const value = showOpenLabelElement.checked;
	const labelElement = document.querySelector("label[for='showOpenLabel']");

	if (labelElement) {
		if (value) {
			labelElement.classList.add('selectedLabel');
			labelElement.classList.remove('unselectedLabel');
		} else {
			labelElement.classList.add('unselectedLabel');
			labelElement.classList.remove('selectedLabel');
		}
	}

	browser.storage.local.set({ showOpenLabel: value });
}

function handleShowCommitsChange() {
	if (!showCommitsElement) return;
	const value = showCommitsElement.checked;
	browser.storage.local.set({ showCommits: value });
}

function handleIncludeNextPlansChange() {
	if (!includeNextPlansElement) return;
	const value = includeNextPlansElement.checked;
	browser.storage.local.set({ includeNextPlans: value });
}

if (platformUsernameElement) {
	platformUsernameElement.addEventListener('change', handlePlatformUsernameChange);
}
if (githubTokenElement) {
	githubTokenElement.addEventListener('change', handleGithubTokenChange);
	githubTokenElement.addEventListener('change', () => {
		githubTokenElement.value = githubTokenElement.value.trim();
	});
	githubTokenElement.addEventListener('blur', () => {
		githubTokenElement.value = githubTokenElement.value.trim();
	});
}
if (gitlabTokenElement) {
	gitlabTokenElement.addEventListener('change', handleGitlabTokenChange);
	gitlabTokenElement.addEventListener('change', () => {
		gitlabTokenElement.value = gitlabTokenElement.value.trim();
	});
	gitlabTokenElement.addEventListener('blur', () => {
		gitlabTokenElement.value = gitlabTokenElement.value.trim();
	});
}
if (codebergTokenElement) {
	codebergTokenElement.addEventListener('change', handleCodebergTokenChange);
}
if (codebergApiBaseUrlElement) {
	codebergApiBaseUrlElement.addEventListener('change', handleCodebergApiBaseUrlChange);
}
if (cacheInputElement) {
	cacheInputElement.addEventListener('change', handleCacheInputChange);
}
if (projectNameElement) {
	projectNameElement.addEventListener('change', handleProjectNameChange);
}
if (startingDateElement) {
	startingDateElement.addEventListener('blur', handleStartingDateChange);
}
if (showCommitsElement) {
	showCommitsElement.addEventListener('change', handleShowCommitsChange);
}
if (includeNextPlansElement) {
	includeNextPlansElement.addEventListener('change', handleIncludeNextPlansChange);
}
if (endingDateElement) {
	endingDateElement.addEventListener('blur', handleEndingDateChange);
}
if (yesterdayContributionElement) {
	yesterdayContributionElement.addEventListener('change', handleYesterdayContributionChange);
}
if (weeklyContributionElement) {
	weeklyContributionElement.addEventListener('change', handleWeeklyContributionChange);
}
if (showOpenLabelElement) {
	showOpenLabelElement.addEventListener('change', handleOpenLabelChange);
}

function handleSmtpSenderEmailChange() {
	if (!smtpSenderEmailElement) return;
	browser.storage.local.set({ smtpSenderEmail: smtpSenderEmailElement.value.trim() });
}

function handleSmtpServerChange() {
	if (!smtpServerElement) return;
	browser.storage.local.set({ smtpServer: smtpServerElement.value.trim() });
}

function handleSmtpPortChange() {
	if (!smtpPortElement) return;
	browser.storage.local.set({ smtpPort: smtpPortElement.value.trim() });
}

function handleSmtpUsernameChange() {
	if (!smtpUsernameElement) return;
	browser.storage.local.set({ smtpUsername: smtpUsernameElement.value.trim() });
}

function handleSmtpPasswordChange() {
	if (!smtpPasswordElement) return;
	browser.storage.local.set({ smtpPassword: smtpPasswordElement.value.trim() });
}

function handleSmtpRecipientsChange() {
	if (!smtpRecipientsElement) return;
	browser.storage.local.set({ smtpRecipients: smtpRecipientsElement.value.trim() });
}

if (window.isTauri) {
	if (smtpSenderEmailElement) {
		smtpSenderEmailElement.addEventListener('change', handleSmtpSenderEmailChange);
	}
	if (smtpServerElement) {
		smtpServerElement.addEventListener('change', handleSmtpServerChange);
	}
	if (smtpPortElement) {
		smtpPortElement.addEventListener('change', handleSmtpPortChange);
	}
	if (smtpUsernameElement) {
		smtpUsernameElement.addEventListener('change', handleSmtpUsernameChange);
	}
	if (smtpPasswordElement) {
		smtpPasswordElement.addEventListener('change', handleSmtpPasswordChange);
	}
	if (smtpRecipientsElement) {
		smtpRecipientsElement.addEventListener('change', handleSmtpRecipientsChange);
	}
}

document.addEventListener('DOMContentLoaded', handleBodyOnLoad);
