/* global chrome, browser */

// Token validation and warning timeouts
let showCommitsWarningTimeout;

function showTokenWarningForShowCommits({ animate = false, durationMs = 4000 } = {}) {
	const tokenWarning = document.getElementById('tokenWarningForShowCommits');
	if (!tokenWarning) {
		return;
	}

	tokenWarning.classList.remove('hidden');
	if (animate) {
		window.shakeElement ? window.shakeElement(tokenWarning, 620) : tokenWarning.classList.add('shake-animation');
	}

	if (showCommitsWarningTimeout) {
		clearTimeout(showCommitsWarningTimeout);
	}
	showCommitsWarningTimeout = setTimeout(() => {
		tokenWarning.classList.add('hidden');
	}, durationMs);
}

function checkTokenForShowCommits({
	showWarning = false,
	animateWarning = false,
	warningDurationMs = 4000,
	persistState = false,
} = {}) {
	const showCommits = document.getElementById('showCommits');
	const githubTokenInput = document.getElementById('githubToken');

	if (!showCommits || !githubTokenInput) {
		return;
	}

	const isShowCommitsEnabled = showCommits.checked;
	const hasToken = githubTokenInput.value.trim() !== '';

	if (isShowCommitsEnabled && !hasToken) {
		showCommits.checked = false;
		if (showWarning) {
			showTokenWarningForShowCommits({
				animate: animateWarning,
				durationMs: warningDurationMs,
			});
		}
		// Always persist correction of invalid state
		browser.storage.local.set({ showCommits: false });
		return;
	}

	const tokenWarning = document.getElementById('tokenWarningForShowCommits');
	if (tokenWarning) {
		if (showCommitsWarningTimeout) {
			clearTimeout(showCommitsWarningTimeout);
			showCommitsWarningTimeout = null;
		}
		tokenWarning.classList.add('hidden');
	}
	if (persistState) {
		browser.storage.local.set({ showCommits: showCommits.checked });
	}
}

// Token validation and warning timeouts for Next Plans (assigned issues)
let nextPlansWarningTimeout;

function showTokenWarningForNextPlans({ animate = false, durationMs = 4000 } = {}) {
	const tokenWarning = document.getElementById('tokenWarningForNextPlans');
	if (!tokenWarning) {
		return;
	}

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
	const githubTokenInput = document.getElementById('githubToken');

	if (!includeNextPlans || !githubTokenInput) {
		return;
	}

	const isNextPlansEnabled = includeNextPlans.checked;
	const hasToken = githubTokenInput.value.trim() !== '';

	if (isNextPlansEnabled && !hasToken) {
		includeNextPlans.checked = false;
		if (showWarning) {
			showTokenWarningForNextPlans({
				animate: animateWarning,
				durationMs: warningDurationMs,
			});
		}
		// Always persist correction of invalid state
		browser.storage.local.set({ includeNextPlans: false });

		// Hide the selector as next plans is disabled
		const container = document.getElementById('assignedIssuesSelector');
		if (container) {
			container.style.display = 'none';
			container.classList.add('hidden');
		}
		return;
	}

	const tokenWarning = document.getElementById('tokenWarningForNextPlans');
	if (tokenWarning) {
		if (nextPlansWarningTimeout) {
			clearTimeout(nextPlansWarningTimeout);
			nextPlansWarningTimeout = null;
		}
		tokenWarning.classList.add('hidden');
	}
	if (persistState) {
		browser.storage.local.set({ includeNextPlans: includeNextPlans.checked });
	}
}

// Token validation and warning timeouts for merged PRs
let mergedPRsWarningTimeout;

function showTokenWarningForMergedPRs({ animate = false, durationMs = 4000 } = {}) {
	const tokenWarning = document.getElementById('tokenWarningForMergedPRs');
	if (!tokenWarning) {
		return;
	}

	tokenWarning.classList.remove('hidden');
	if (animate) {
		window.shakeElement ? window.shakeElement(tokenWarning, 620) : tokenWarning.classList.add('shake-animation');
	}

	if (mergedPRsWarningTimeout) {
		clearTimeout(mergedPRsWarningTimeout);
	}
	mergedPRsWarningTimeout = setTimeout(() => {
		tokenWarning.classList.add('hidden');
	}, durationMs);
}

function checkTokenForMergedPRs({
	showWarning = false,
	animateWarning = false,
	warningDurationMs = 4000,
	persistState = false,
} = {}) {
	const mergedPRsCheckbox = document.getElementById('onlyMergedPRs');
	const githubTokenInput = document.getElementById('githubToken');

	if (!mergedPRsCheckbox || !githubTokenInput) {
		return;
	}

	const isMergedPRsEnabled = mergedPRsCheckbox.checked;
	const hasToken = githubTokenInput.value.trim() !== '';

	if (isMergedPRsEnabled && !hasToken) {
		if (showWarning) {
			showTokenWarningForMergedPRs({
				animate: animateWarning,
				durationMs: warningDurationMs,
			});
		}
	} else {
		const tokenWarning = document.getElementById('tokenWarningForMergedPRs');
		if (tokenWarning) {
			if (mergedPRsWarningTimeout) {
				clearTimeout(mergedPRsWarningTimeout);
				mergedPRsWarningTimeout = null;
			}
			tokenWarning.classList.add('hidden');
		}
	}

	if (persistState) {
		chrome?.storage.local.set({ onlyMergedPRs: mergedPRsCheckbox.checked });
	}
}

//  Validates GitHub token for enabling the repo filter and shows a short warning

function getGithubRepoFilterContext() {
	return window.githubRepoFilterContext || null;
}

async function githubValidateToken(token) {
	const trimmed = typeof token === 'string' ? token.trim() : '';
	if (!trimmed) {
		return { valid: false, status: 0, reason: 'empty' };
	}
	try {
		const res = await fetch('https://api.github.com/user', {
			headers: {
				Accept: 'application/vnd.github.v3+json',
				Authorization: `token ${trimmed}`,
			},
		});
		if (res.status === 401) {
			return { valid: false, status: 401, reason: 'invalid' };
		}
		if (res.status === 429) {
			const resetAt = window.rateLimitUtils?.extractRateLimitReset(res);
			return resetAt != null ? { valid: true, rateLimited: true, resetAt } : { valid: true, rateLimited: true };
		}
		if (res.status === 403) {
			const remaining = res.headers.get('x-ratelimit-remaining');

			try {
				const clone = res.clone();
				const body = await clone.json();

				if (body?.message?.toLowerCase().includes('bad credentials')) {
					return { valid: false, status: 401, reason: 'invalid' };
				}
			} catch (e) {}

			if (remaining === '0' || window.rateLimitUtils?.isRateLimitResponse(res)) {
				const resetAt = window.rateLimitUtils?.extractRateLimitReset(res);
				return resetAt != null ? { valid: true, rateLimited: true, resetAt } : { valid: true, rateLimited: true };
			}

			return { valid: false, status: 403, reason: 'forbidden' };
		}
		if (res.ok) {
			return { valid: true, status: res.status };
		}
		return { valid: false, status: res.status, reason: 'error' };
	} catch (err) {
		return { valid: true, networkError: true };
	}
}

function checkTokenForFilter() {
	const useRepoFilter = document.getElementById('useRepoFilter');
	const githubTokenInput = document.getElementById('githubToken');
	const tokenWarning = document.getElementById('tokenWarningForFilter');
	const repoFilterContainer = document.getElementById('repoFilterContainer');

	if (!useRepoFilter || !githubTokenInput || !tokenWarning || !repoFilterContainer) {
		return;
	}
	const isFilterEnabled = useRepoFilter.checked;
	const hasToken = githubTokenInput.value.trim() !== '';

	if (isFilterEnabled && !hasToken) {
		useRepoFilter.checked = false;
		repoFilterContainer.classList.add('hidden');
		const context = getGithubRepoFilterContext();
		if (context?.hideDropdown) {
			context.hideDropdown();
		}
		browser.storage.local.set({ useRepoFilter: false });
		tokenWarning.classList.remove('hidden');
		setTimeout(() => {
			tokenWarning.classList.add('hidden');
		}, 4000);
		return;
	}
	if (!isFilterEnabled) {
		tokenWarning.classList.add('hidden');
	}
}

function parseGithubOrgs(orgStr) {
	if (!orgStr) return [];
	return orgStr
		.split(',')
		.map((s) => s.trim().toLowerCase())
		.filter((s) => s && s !== 'all');
}

function buildGithubOrgQuery(orgStr) {
	const orgs = parseGithubOrgs(orgStr);
	if (orgs.length === 0) return '';
	return '+' + orgs.map((o) => `org:${o}`).join('+');
}

window.parseGithubOrgs = parseGithubOrgs;
window.buildGithubOrgQuery = buildGithubOrgQuery;
window.makeRepoCacheKey = makeRepoCacheKey;

function makeRepoCacheKey(username, orgName, platform, storageItems) {
	const normalizedOrgs = parseGithubOrgs(orgName).sort().join(',');
	const org = normalizedOrgs || orgName || '';
	// A failed date refresh must not make the previous range a valid cache hit on retry.
	let range = '';
	if (platform === 'github') {
		if (storageItems?.yesterdayContribution) {
			range = `-yesterday-${window.formatLocalDate(new Date())}`;
		} else if (storageItems?.startingDate && storageItems?.endingDate) {
			range = `-${storageItems.startingDate}..${storageItems.endingDate}`;
		}
	}
	if (platform === 'github' || platform === 'gitlab') {
		const token = (platform === 'gitlab' ? storageItems?.gitlabToken || '' : storageItems?.githubToken || '').trim();
		if (!token) {
			return `repos-${platform}-${username}-${org}-notoken${range}`;
		}
		let hash = 0;
		for (let i = 0; i < token.length; i++) {
			const char = token.charCodeAt(i);
			hash = (hash << 5) - hash + char;
			hash |= 0; // Convert to 32bit integer
		}
		const fingerprint = (hash >>> 0).toString(36);
		return `repos-${platform}-${username}-${org}-token-${fingerprint}${range}`;
	}
	return `repos-${platform}-${username}-${org}`;
}

function setGithubRepoScope(context, key, cacheHit = false) {
	if (cacheHit && context.repoCacheKey === key) return;
	context.repoCacheKey = key;
	context.setAvailableRepos([]);
	context.hideDropdown();
}

// Trigger repo fetch when repo filtering is enabled (moved from popup.js)
async function githubTriggerRepoFetchIfEnabled() {
	const context = getGithubRepoFilterContext();
	if (!context) {
		return;
	}

	const { useRepoFilter, repoStatus, repoSearch, filterAndDisplayRepos, setAvailableRepos } = context;

	// --- PLATFORM CHECK: Only run for GitHub ---
	let platform = 'github';
	try {
		const items = await browser.storage.local.get(['platform']);
		platform = items.platform || 'github';
	} catch {}
	if (platform !== 'github') {
		// Do not run repo fetch for non-GitHub platforms
		if (repoStatus)
			repoStatus.textContent =
				chrome?.i18n.getMessage('repoFilteringGithubOnly') || 'Repository filtering is only available for GitHub.';
		return;
	}
	if (!useRepoFilter?.checked) {
		return;
	}

	if (repoStatus) {
		repoStatus.textContent = browser.i18n.getMessage('repoRefetching');
	}

	let repoCacheKey;
	try {
		const items = await browser.storage.local.get([
			'platform',
			'githubUsername',
			'gitlabUsername',
			'githubToken',
			'startingDate',
			'endingDate',
			'yesterdayContribution',
			'orgName',
		]);

		const platform2 = items.platform || 'github';
		const platformUsernameKey = `${platform2}Username`;
		const username = items[platformUsernameKey];

		repoCacheKey = makeRepoCacheKey(username, items.orgName || '', 'github', items);
		setGithubRepoScope(context, repoCacheKey);
		if (!username) {
			if (repoStatus) {
				repoStatus.textContent = chrome?.i18n.getMessage('usernameMissingError') || 'Username required';
			}
			return;
		}

		if (window.fetchUserRepositories) {
			const repos = await window.fetchUserRepositories(username, items.githubToken, items.orgName || '');
			if (context.repoCacheKey !== repoCacheKey) return;
			setAvailableRepos(repos);

			if (repoStatus) {
				repoStatus.textContent = browser.i18n.getMessage('repoLoaded', [repos.length]);
			}

			browser.storage.local.set({
				repoCache: {
					data: repos,
					cacheKey: repoCacheKey,
					timestamp: Date.now(),
				},
			});

			if (document.activeElement === repoSearch) {
				filterAndDisplayRepos(repoSearch.value.toLowerCase());
			} else if (repoSearch.value) {
				filterAndDisplayRepos(repoSearch.value.toLowerCase());
			} else {
				filterAndDisplayRepos('');
			}
		}
	} catch (err) {
		if (repoCacheKey && context.repoCacheKey !== repoCacheKey) return;
		if (
			err.status === 401 ||
			err.isInvalidToken ||
			err.message?.includes('401') ||
			err.message?.toLowerCase().includes('bad credentials') ||
			err.message?.toLowerCase().includes('invalid or expired')
		) {
			const invalidMsg =
				chrome?.i18n.getMessage('invalidTokenError') ||
				'Invalid or expired GitHub token. Please check your token in the Scrum Helper settings and try again.';
			if (repoStatus) {
				repoStatus.textContent = invalidMsg;
			}
			const tokenWarning = document.getElementById('tokenWarningForFilter');
			if (tokenWarning) {
				tokenWarning.textContent = '';
				const span = document.createElement('span');
				span.textContent = invalidMsg;
				tokenWarning.appendChild(span);
				tokenWarning.classList.remove('hidden');
				window.shakeElement ? window.shakeElement(tokenWarning, 620) : tokenWarning.classList.add('shake-animation');
				setTimeout(() => {
					tokenWarning.classList.add('hidden');
				}, 5000);
			}
			window.triggerInputError?.('githubToken', { focus: true, scroll: true });
			window.scrumHelperToast?.(invalidMsg, { variant: 'error' });
			if (useRepoFilter) {
				useRepoFilter.checked = false;
				browser.storage.local.set({ useRepoFilter: false });
			}
			const repoFilterContainer = document.getElementById('repoFilterContainer');
			if (repoFilterContainer) {
				repoFilterContainer.classList.add('hidden');
			}
			return;
		}
		if (repoStatus) {
			repoStatus.textContent = `${browser.i18n.getMessage('errorLabel')}: ${err.message || browser.i18n.getMessage('repoRefetchFailed')}`;
		}
	}
}

function debugRepoFetch() {
	browser.storage.local.get(['platform', 'githubUsername', 'githubToken', 'orgName']).then((items) => {
		const platform = items.platform || 'github';
		const platformUsernameKey = `${platform}Username`;
		const username = items[platformUsernameKey];
		console.log('Current settings:', {
			username: username,
			hasToken: !!items.githubToken,
			org: items.orgName || '',
		});
	});
}

async function loadRepos() {
	const context = getGithubRepoFilterContext();
	if (!context) {
		return;
	}

	const { repoStatus } = context;

	// --- PLATFORM CHECK: Only run for GitHub ---
	let platform = 'github';
	try {
		const items = await browser.storage.local.get(['platform']);
		platform = items.platform || 'github';
	} catch {}
	if (platform !== 'github') {
		if (repoStatus)
			repoStatus.textContent =
				chrome?.i18n.getMessage('repoLoadingGithubOnly') || 'Repository loading is only available for GitHub.';
		return;
	}
	console.log('window.fetchUserRepositories exists:', !!window.fetchUserRepositories);
	console.log(
		'Available functions:',
		Object.keys(window).filter((key) => key.includes('fetch')),
	);

	if (!window.fetchUserRepositories) {
		repoStatus.textContent = 'Repository fetching not available';
		return;
	}

	browser.storage.local.get(['platform', 'githubUsername', 'githubToken']).then((items) => {
		const platform = items.platform || 'github';
		const platformUsernameKey = `${platform}Username`;
		const username = items[platformUsernameKey];
		console.log('Storage data for repo fetch:', {
			hasUsername: !!username,
			hasToken: !!items.githubToken,
			username: username,
		});

		if (!username) {
			repoStatus.textContent = chrome?.i18n.getMessage('usernameMissingError') || 'Username required';
			return;
		}

		performRepoFetch();
	});
}

async function performRepoFetch() {
	const context = getGithubRepoFilterContext();
	if (!context) {
		return;
	}

	const { repoStatus, repoSearch, filterAndDisplayRepos, setAvailableRepos, getAvailableRepos } = context;

	let platform = 'github';
	try {
		const items = await browser.storage.local.get(['platform']);
		platform = items.platform || 'github';
	} catch (e) {}
	if (platform !== 'github') {
		if (repoStatus)
			repoStatus.textContent =
				chrome?.i18n.getMessage('repoFetchingGithubOnly') || 'Repository fetching is only available for GitHub.';
		return;
	}
	console.log('[POPUP-DEBUG] performRepoFetch called.');
	repoStatus.textContent = browser.i18n.getMessage('repoLoading');
	repoSearch.classList.add('repository-search-loading');

	let repoCacheKey;
	try {
		const cacheData = await browser.storage.local.get(['repoCache']);
		const storageItems = await browser.storage.local.get([
			'platform',
			'githubUsername',
			'gitlabUsername',
			'githubToken',
			'startingDate',
			'endingDate',
			'yesterdayContribution',
			'orgName',
		]);
		const platform = storageItems.platform || 'github';
		const platformUsernameKey = `${platform}Username`;
		const username = storageItems[platformUsernameKey];
		repoCacheKey = makeRepoCacheKey(username, storageItems.orgName || '', 'github', storageItems);
		const now = Date.now();
		const cacheAge = cacheData.repoCache?.timestamp ? now - cacheData.repoCache.timestamp : Number.POSITIVE_INFINITY;
		const cacheTTL = 10 * 60 * 1000; // 10 minutes

		console.log('[POPUP-DEBUG] Repo cache check:', {
			key: repoCacheKey,
			cacheKeyInCache: cacheData.repoCache?.cacheKey,
			isMatch: cacheData.repoCache?.cacheKey === repoCacheKey,
			age: cacheAge,
			isFresh: cacheAge < cacheTTL,
		});

		const cacheHit = cacheData.repoCache?.cacheKey === repoCacheKey && cacheAge < cacheTTL;
		setGithubRepoScope(context, repoCacheKey, cacheHit);
		if (cacheHit) {
			console.log('[POPUP-DEBUG] Using cached repositories in manual fetch');
			setAvailableRepos(cacheData.repoCache.data);
			const availableRepos = getAvailableRepos();
			repoStatus.textContent = browser.i18n.getMessage('repoLoaded', [availableRepos.length]);

			if (document.activeElement === repoSearch) {
				filterAndDisplayRepos(repoSearch.value.toLowerCase());
			}
			return;
		}
		console.log('[POPUP-DEBUG] No valid cache. Fetching from network.');
		const fetchedRepos = await window.fetchUserRepositories(
			username,
			storageItems.githubToken,
			storageItems.orgName || '',
		);
		if (context.repoCacheKey !== repoCacheKey) return;
		setAvailableRepos(fetchedRepos);
		const availableRepos = getAvailableRepos();
		repoStatus.textContent = browser.i18n.getMessage('repoLoaded', [availableRepos.length]);
		console.log(`[POPUP-DEBUG] Fetched and loaded ${availableRepos.length} repos.`);

		browser.storage.local.set({
			repoCache: {
				data: availableRepos,
				cacheKey: repoCacheKey,
				timestamp: now,
			},
		});

		if (document.activeElement === repoSearch) {
			filterAndDisplayRepos(repoSearch.value.toLowerCase());
		}
	} catch (err) {
		if (repoCacheKey && context.repoCacheKey !== repoCacheKey) return;
		console.error(`Failed to load repos:`, err);

		if (
			err.status === 401 ||
			err.isInvalidToken ||
			err.message?.includes('401') ||
			err.message?.toLowerCase().includes('bad credentials') ||
			err.message?.toLowerCase().includes('invalid or expired')
		) {
			const invalidMsg =
				chrome?.i18n.getMessage('invalidTokenError') ||
				'Invalid or expired GitHub token. Please check your token in the Scrum Helper settings and try again.';
			if (repoStatus) {
				repoStatus.textContent = invalidMsg;
			}
			const tokenWarning = document.getElementById('tokenWarningForFilter');
			if (tokenWarning) {
				tokenWarning.textContent = '';
				const span = document.createElement('span');
				span.textContent = invalidMsg;
				tokenWarning.appendChild(span);
				tokenWarning.classList.remove('hidden');
				window.shakeElement ? window.shakeElement(tokenWarning, 620) : tokenWarning.classList.add('shake-animation');
				setTimeout(() => {
					tokenWarning.classList.add('hidden');
				}, 5000);
			}
			window.triggerInputError?.('githubToken', { focus: true, scroll: true });
			window.scrumHelperToast?.(invalidMsg, { variant: 'error' });
			const useRepoFilter = document.getElementById('useRepoFilter');
			if (useRepoFilter) {
				useRepoFilter.checked = false;
				browser.storage.local.set({ useRepoFilter: false });
			}
			const repoFilterContainer = document.getElementById('repoFilterContainer');
			if (repoFilterContainer) {
				repoFilterContainer.classList.add('hidden');
			}
		} else if (err.message && err.message.includes('username')) {
			repoStatus.textContent = browser.i18n.getMessage('githubUsernamePlaceholder');
		} else {
			repoStatus.textContent = `${browser.i18n.getMessage('errorLabel')}: ${err.message || browser.i18n.getMessage('repoLoadFailed')}`;
		}
	} finally {
		repoSearch.classList.remove('repository-search-loading');
	}
}

// Validate organization only when user is done typing (on blur)
async function validateOrgOnBlur(org) {
	const orgs = parseGithubOrgs(org);
	if (orgs.length === 0) {
		window.clearScrumHelperToast?.();
		const orgInput = document.getElementById('orgInput');
		if (orgInput) {
			orgInput.classList.remove('input-error', 'shake-animation');
		}
		return;
	}
	console.log('[Org Check] Checking organizations on blur:', orgs);

	let headers = { Accept: 'application/vnd.github.v3+json' };
	try {
		const storage = await browser.storage.local.get(['githubToken']);
		if (storage.githubToken) {
			headers.Authorization = `token ${storage.githubToken}`;
		}
	} catch (err) {
		// ignore storage error
	}

	const invalidOrgs = [];
	await Promise.all(
		orgs.map(async (o) => {
			try {
				const res = await fetch(`https://api.github.com/orgs/${encodeURIComponent(o)}`, { headers });
				console.log('[Org Check] Response status for', o, ':', res.status);
				if (res.status === 404) {
					invalidOrgs.push(o);
				}
			} catch (err) {
				console.log('[Org Check] Error validating organization:', o, err);
				invalidOrgs.push(o);
			}
		}),
	);

	if (invalidOrgs.length > 0) {
		console.log('[Org Check] Organizations not found on GitHub:', invalidOrgs);
		const message =
			invalidOrgs.length === 1
				? `Organization "${invalidOrgs[0]}" not found on GitHub.`
				: `Organizations "${invalidOrgs.join(', ')}" not found on GitHub.`;

		if (typeof showPopupMessage === 'function') {
			showPopupMessage(message, { variant: 'error' });
		} else if (window.showPopupMessage) {
			window.showPopupMessage(message, { variant: 'error' });
		}

		window.triggerInputError?.('orgInput', { focus: true, clearOnInput: true });
		return;
	}

	window.clearScrumHelperToast?.();
	const orgInput = document.getElementById('orgInput');
	if (orgInput) {
		orgInput.classList.remove('input-error', 'shake-animation');
	}
	console.log('[Org Check] All organizations exist on GitHub:', orgs);
	// The orgName storage listener already refreshes the picker, including when the field is cleared.
	browser.storage.local.remove('githubCache');
}

async function fetchPrsMergedStatusBatch(prs, headers) {
	const results = {};
	if (prs.length === 0) return results;
	const query = `query {
${prs
	.map(
		(pr, i) => `	repo${i}: repository(owner: "${pr.owner}", name: "${pr.repo}") {
		pr${i}: pullRequest(number: ${pr.number}) { merged }
	}`,
	)
	.join('\n')}
}`;

	try {
		const res = await fetch('https://api.github.com/graphql', {
			method: 'POST',
			headers: {
				...headers,
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({ query }),
		});
		if (!res.ok) return results;
		const data = await res.json();
		prs.forEach((pr, i) => {
			const merged = data.data[`repo${i}`]?.[`pr${i}`]?.merged;
			results[`${pr.owner}/${pr.repo}#${pr.number}`] = merged;
		});
		return results;
	} catch (e) {
		return results;
	}
}

async function fetchUserRepositories(username, token, org = '') {
	const headers = {
		Accept: 'application/vnd.github.v3+json',
	};

	if (token) {
		headers.Authorization = `token ${token}`;
	}

	if (!username) {
		throw new Error('GitHub username is required');
	}

	console.log('Fetching repos for username:', username, 'org:', org);

	try {
		let dateRange = '';
		try {
			const storageData = await browser.storage.local.get(['startingDate', 'endingDate', 'yesterdayContribution']);

			// Local calendar dates, like the report itself (toISOString() would give UTC dates)
			let startDate;
			let endDate;
			if (storageData.yesterdayContribution) {
				const today = new Date();
				const yesterday = new Date(today);
				yesterday.setDate(today.getDate() - 1);
				startDate = window.formatLocalDate(yesterday);
				endDate = window.formatLocalDate(today);
			} else if (storageData.startingDate && storageData.endingDate) {
				startDate = storageData.startingDate;
				endDate = storageData.endingDate;
			} else {
				const today = new Date();
				const lastWeek = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7);
				startDate = window.formatLocalDate(lastWeek);
				endDate = window.formatLocalDate(today);
			}

			dateRange = `+created:${startDate}..${endDate}`;
			console.log(`Using date range for repo search: ${startDate} to ${endDate}`);
		} catch (err) {
			console.warn('Could not determine date range, using last 30 days:', err);
			const today = new Date();
			const thirtyDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 30);
			const startDate = window.formatLocalDate(thirtyDaysAgo);
			const endDate = window.formatLocalDate(today);
			dateRange = `+created:${startDate}..${endDate}`;
		}
		const orgPart = buildGithubOrgQuery(org);
		const issuesUrl = `https://api.github.com/search/issues?q=author:${username}${orgPart}${dateRange}&per_page=100`;
		const commentsUrl = `https://api.github.com/search/issues?q=commenter:${username}${orgPart}${dateRange.replace('created:', 'updated:')}&per_page=100`;

		console.log('Search URLs:', { issuesUrl, commentsUrl });

		const searches = await Promise.allSettled([fetch(issuesUrl, { headers }), fetch(commentsUrl, { headers })]);

		// A network failure in one search must not hide a 401 from the other.
		if (token && searches.some((result) => result.status === 'fulfilled' && result.value.status === 401)) {
			const invalidMsg =
				chrome?.i18n.getMessage('invalidTokenError') ||
				'Invalid or expired GitHub token. Please check your token in the Scrum Helper settings and try again.';
			const err = new Error(invalidMsg);
			err.status = 401;
			err.isInvalidToken = true;
			throw err;
		}

		const [issuesRes, commentsRes] = searches.map((result) => {
			if (result.status === 'rejected') throw result.reason;
			return result.value;
		});
		if (!issuesRes.ok || !commentsRes.ok) {
			throw new Error(`GitHub repository search failed: ${!issuesRes.ok ? issuesRes.status : commentsRes.status}`);
		}

		const repoSet = new Set();

		const processRepoItems = (items) => {
			items?.forEach((item) => {
				if (item.repository_url) {
					const urlParts = item.repository_url.split('/');
					const repoFullName = `${urlParts[urlParts.length - 2]}/${urlParts[urlParts.length - 1]}`;
					const repoName = `${urlParts[urlParts.length - 1]}`;
					repoSet.add(repoFullName);
				}
			});
		};

		const [issuesData, commentsData] = await Promise.all([issuesRes.json(), commentsRes.json()]);
		if (issuesData.incomplete_results || commentsData.incomplete_results) {
			throw new Error('Incomplete GitHub repository search results');
		}
		if (!Array.isArray(issuesData.items) || !Array.isArray(commentsData.items)) {
			throw new Error('Invalid GitHub repository search response');
		}
		processRepoItems(issuesData.items);
		processRepoItems(commentsData.items);

		const repoNames = Array.from(repoSet);
		console.log(`Found ${repoNames.length} unique repositories with contributions in the selected date range`);

		if (repoNames.length === 0) {
			console.log(`No repositories with contributions found in the selected date range`);
			return [];
		}

		const repoFields = `
            name
            nameWithOwner
            description
            pushedAt
            stargazerCount
            primaryLanguage {
                name
            }
        `;

		const requestedRepos = repoNames.slice(0, 50);
		const repoQueries = requestedRepos
			.map((repoFullName, i) => {
				const parts = repoFullName.split('/');
				if (parts.length !== 2) return '';
				const owner = parts[0];
				const repo = parts[1];
				return `
                repo${i}: repository(owner: "${owner}", name: "${repo}") {
                    ... on Repository {
                        ${repoFields}
                    }
                }
            `;
			})
			.join('\n');

		const query = `query { ${repoQueries} }`;

		const res = await fetch('https://api.github.com/graphql', {
			method: 'POST',
			headers: {
				...headers,
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({ query }),
		});

		if (res.status === 401) {
			const invalidMsg =
				chrome?.i18n.getMessage('invalidTokenError') ||
				'Invalid or expired GitHub token. Please check your token in the Scrum Helper settings and try again.';
			const err = new Error(invalidMsg);
			err.status = 401;
			err.isInvalidToken = true;
			throw err;
		}

		if (!res.ok) {
			throw new Error(`GraphQL request for repos failed: ${res.status}`);
		}

		const { data, errors = [] } = await res.json();
		// GitHub can return readable repositories alongside a missing repository alias.
		const aliases = requestedRepos.map((_, i) => `repo${i}`);
		const missing = new Set();
		for (const error of errors) {
			const alias = error.path?.[0];
			if (
				error.type !== 'NOT_FOUND' ||
				error.path?.length !== 1 ||
				!aliases.includes(alias) ||
				data?.[alias] !== null
			) {
				throw new Error('GitHub repository query returned errors');
			}
			missing.add(alias);
		}

		const resolved = [];
		for (const alias of aliases) {
			if (missing.has(alias)) continue;
			const repo = data?.[alias];
			if (!repo?.nameWithOwner) throw new Error('Incomplete GitHub repository response');
			resolved.push(repo);
		}
		if (!resolved.length) throw new Error('No readable GitHub repositories');

		const repos = resolved.map((repo) => ({
			name: repo.name,
			fullName: repo.nameWithOwner,
			description: repo.description,
			language: repo.primaryLanguage ? repo.primaryLanguage.name : null,
			updatedAt: repo.pushedAt,
			stars: repo.stargazerCount,
		}));

		return repos.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
	} catch (err) {
		if (err.status === 401 || err.isInvalidToken) {
			throw err;
		}
		throw new Error(browser.i18n.getMessage('repoLoadFailed') || 'Failed to load repositories.', { cause: err });
	}
}

window.fetchUserRepositories = fetchUserRepositories;
window.fetchPrsMergedStatusBatch = fetchPrsMergedStatusBatch;

async function forceGithubDataRefresh() {
	let showCommits = false;

	await new Promise((resolve) => {
		chrome.storage.local.get('showCommits', (result) => {
			if (result.showCommits !== undefined) {
				showCommits = result.showCommits;
			}
			resolve();
		});
	});

	if (typeof githubCache !== 'undefined') {
		githubCache.data = null;
		githubCache.cacheKey = null;
		githubCache.timestamp = 0;
		githubCache.subject = null;
		githubCache.fetching = false;
		githubCache.queue = [];
	}

	await new Promise((resolve) => {
		chrome.storage.local.remove('githubCache', resolve);
	});

	chrome.storage.local.set({ showCommits: showCommits });

	window.hasInjectedContent = false;

	return { success: true };
}

window['forceGithubDataRefresh'] = forceGithubDataRefresh;

// Global fetch helpers
const GITHUB_DEBUG = false;
function log(...args) {
	if (GITHUB_DEBUG) {
		console.log(`[GITHUB-HELPER]:`, ...args);
	}
}

async function githubFetchUser(username, token) {
	const trimmed = typeof username === 'string' ? username.trim() : '';
	if (!trimmed) {
		return {
			status: 404,
			ok: false,
			statusText: 'Not Found',
			headers: new Headers(),
			json: async () => ({ message: 'Not Found' }),
		};
	}
	const url = `https://api.github.com/users/${encodeURIComponent(trimmed)}`;
	const headers = { Accept: 'application/vnd.github.v3+json' };
	if (token) {
		headers.Authorization = `token ${token}`;
	}
	return fetch(url, { headers });
}

async function githubFetchSearchPages(url, headers) {
	const originalUrl = new URL(url);
	const query = new URLSearchParams(originalUrl.searchParams);
	query.delete('page');
	query.sort();
	const items = [];
	const seenIds = new Set();
	let metadata;
	let response;
	let page = 1;
	while (page <= 10) {
		response = await fetch(url, { headers });
		if (!response.ok) return response;
		const data = await response.clone().json();
		if (data.incomplete_results || data.total_count > 1000) {
			throw new Error(
				'GitHub search results are incomplete. Narrow the date range or repository filter and try again.',
			);
		}
		metadata = metadata || data;
		for (const item of data.items) {
			if (item.id != null) {
				if (seenIds.has(item.id)) continue;
				seenIds.add(item.id);
			}
			items.push(item);
		}
		const link = response.headers.get('Link') || '';
		const next = link.match(/<([^>]+)>;\s*rel="next"/);
		if (!next) {
			if (page === 1) return response;
			const resultHeaders = new Headers(response.headers);
			resultHeaders.delete('Content-Length');
			resultHeaders.delete('Content-Encoding');
			resultHeaders.delete('ETag');
			resultHeaders.delete('Last-Modified');
			resultHeaders.delete('Link');
			return new Response(JSON.stringify({ ...metadata, items }), {
				status: response.status,
				statusText: response.statusText,
				headers: resultHeaders,
			});
		}
		const nextUrl = new URL(next[1]);
		const nextQuery = new URLSearchParams(nextUrl.searchParams);
		nextQuery.delete('page');
		nextQuery.sort();
		if (
			nextUrl.origin !== originalUrl.origin ||
			nextUrl.pathname !== originalUrl.pathname ||
			nextUrl.username ||
			nextUrl.password ||
			nextQuery.toString() !== query.toString() ||
			nextUrl.searchParams.getAll('page').length !== 1 ||
			Number(nextUrl.searchParams.get('page')) !== page + 1 ||
			page === 10
		) {
			throw new Error('GitHub search pagination could not be completed. Narrow the date range and try again.');
		}
		url = nextUrl.href;
		page++;
	}
}

async function githubFetchIssues(username, token, startDate, endDate, orgName, repoQueries) {
	const trimmed = typeof username === 'string' ? username.trim() : '';
	if (!trimmed) {
		return {
			status: 404,
			ok: false,
			statusText: 'Not Found',
			headers: new Headers(),
			json: async () => ({ items: [] }),
		};
	}
	const headers = { Accept: 'application/vnd.github.v3+json' };
	if (token) {
		headers.Authorization = `token ${token}`;
	}
	const encodedUser = encodeURIComponent(trimmed);
	const orgQuery = buildGithubOrgQuery(orgName);
	let url;
	if (repoQueries) {
		url = `https://api.github.com/search/issues?q=author%3A${encodedUser}+${repoQueries}${orgQuery}+updated%3A${startDate}..${endDate}&per_page=100`;
	} else {
		url = `https://api.github.com/search/issues?q=author%3A${encodedUser}${orgQuery}+updated%3A${startDate}..${endDate}&per_page=100`;
	}
	return githubFetchSearchPages(url, headers);
}

async function githubFetchReviews(username, token, startDate, endDate, orgName, repoQueries) {
	const trimmed = typeof username === 'string' ? username.trim() : '';
	if (!trimmed) {
		return {
			status: 404,
			ok: false,
			statusText: 'Not Found',
			headers: new Headers(),
			json: async () => ({ items: [] }),
		};
	}
	const headers = { Accept: 'application/vnd.github.v3+json' };
	if (token) {
		headers.Authorization = `token ${token}`;
	}
	const encodedUser = encodeURIComponent(trimmed);
	const orgQuery = buildGithubOrgQuery(orgName);
	let url;
	if (repoQueries) {
		url = `https://api.github.com/search/issues?q=reviewed-by%3A${encodedUser}+${repoQueries}${orgQuery}+updated%3A${startDate}..${endDate}&per_page=100`;
	} else {
		url = `https://api.github.com/search/issues?q=reviewed-by%3A${encodedUser}${orgQuery}+updated%3A${startDate}..${endDate}&per_page=100`;
	}
	return githubFetchSearchPages(url, headers);
}

async function githubFetchPullRequests(username, token, startDate, endDate, orgName, repoQueries) {
	return githubFetchReviews(username, token, startDate, endDate, orgName, repoQueries);
}

async function githubFetchPrReviews(owner, repo, prNumber, token) {
	const headers = { Accept: 'application/vnd.github.v3+json' };
	if (token) {
		headers.Authorization = `token ${token}`;
	}
	const url = `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}/reviews`;
	const res = await fetch(url, { headers });
	if (!res.ok) {
		throw new Error(`Failed to fetch reviews for ${owner}/${repo}#${prNumber}: ${res.status} ${res.statusText}`);
	}
	return res.json();
}

function githubCommitRepositoryUrl(pr) {
	if (pr.repository_url) return pr.repository_url;

	const pullUrl = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/\d+(?:[/?#]|$)/i.exec(pr.html_url || '');
	return pullUrl ? `https://api.github.com/repos/${pullUrl[1]}/${pullUrl[2]}` : undefined;
}

async function githubFetchCommits(prs, githubToken, startDate, endDate) {
	log(
		'githubFetchCommits called with PRs:',
		prs.map((pr) => pr.number),
		'startDate:',
		startDate,
		'endDate:',
		endDate,
	);
	const identifiedPRs = prs
		.map((pr) => ({ number: pr.number, repositoryUrl: githubCommitRepositoryUrl(pr) }))
		.filter(({ repositoryUrl }) => repositoryUrl);
	if (!identifiedPRs.length) return {};
	const since = new Date(startDate + 'T00:00:00Z').toISOString();
	const until = new Date(endDate + 'T23:59:59Z').toISOString();
	const queries = identifiedPRs
		.map((pr, idx) => {
			const repoParts = pr.repositoryUrl.split('/');
			const owner = repoParts[repoParts.length - 2];
			const repo = repoParts[repoParts.length - 1];
			return `
		pr${idx}: repository(owner: "${owner}", name: "${repo}") {
			pullRequest(number: ${pr.number}) {
				commits(first: 100) {
					nodes {
						commit {
							messageHeadline
							committedDate
							url
							author {
								name
								user { login }
							}
						}
					}
				}
			}
		}`;
		})
		.join('\n');
	const query = `query { ${queries} }`;
	log('GraphQL query for commits:', query);
	const res = await fetch('https://api.github.com/graphql', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			...(githubToken ? { Authorization: `bearer ${githubToken}` } : {}),
		},
		body: JSON.stringify({ query }),
	});
	log('githubFetchCommits response status:', res.status);
	const data = await res.json();
	log('githubFetchCommits response data:', data);
	const commitMap = {};
	identifiedPRs.forEach((pr, idx) => {
		const prData = data.data && data.data[`pr${idx}`] && data.data[`pr${idx}`].pullRequest;
		if (prData && prData.commits && prData.commits.nodes) {
			const allCommits = prData.commits.nodes.map((n) => n.commit);
			log(`PR #${pr.number} allCommits:`, allCommits);
			const filteredCommits = allCommits.filter((commit) => {
				const commitDate = new Date(commit.committedDate);
				const sinceDate = new Date(since);
				const untilDate = new Date(until);
				const isInRange = commitDate >= sinceDate && commitDate <= untilDate;
				log(`PR #${pr.number} commit "${commit.messageHeadline}" (${commit.committedDate}) - in range: ${isInRange}`);
				return isInRange;
			});
			commitMap[`${pr.repositoryUrl}#${pr.number}`] = filteredCommits;
		} else {
			commitMap[`${pr.repositoryUrl}#${pr.number}`] = [];
		}
	});
	return commitMap;
}

const sessionMergedStatusCache = {};

async function githubFetchPrMergedStatusREST(owner, repo, number, token) {
	const cacheKey = `${owner}/${repo}#${number}`;
	if (sessionMergedStatusCache[cacheKey] !== undefined) {
		return sessionMergedStatusCache[cacheKey];
	}
	const url = `https://api.github.com/repos/${owner}/${repo}/pulls/${number}`;
	const headers = { Accept: 'application/vnd.github.v3+json' };
	if (token) {
		headers.Authorization = `token ${token}`;
	}
	try {
		const res = await fetch(url, { headers });
		if (!res.ok) return null;
		const data = await res.json();
		const merged = !!data.merged_at;
		sessionMergedStatusCache[cacheKey] = merged;
		return merged;
	} catch (e) {
		return null;
	}
}

async function fetchIssuesFromGitHub(scope) {
	const storage = await browser.storage.local.get(['platform', 'githubUsername', 'githubToken', 'platformUsername']);
	const platform = storage.platform || 'github';
	const account = scope?.accounts?.github;
	const username =
		account?.username ?? (storage.githubUsername || (platform === 'github' ? storage.platformUsername : ''));
	const token = account?.token ?? storage.githubToken;

	if (!username) {
		throw new Error('GitHub username is required. Please set it in settings.');
	}
	if (!token) {
		throw new Error('GitHub token is required. Please set it in settings.');
	}

	// Fetch open issues assigned to the user, sorted by last updated, to avoid slow queries with many repo: qualifiers
	const query = `assignee:${username}+state:open+type:issue`;

	let page = 1;
	let allIssues = [];
	let hasMore = true;

	const headers = {
		Accept: 'application/vnd.github.v3+json',
		Authorization: `token ${token}`,
	};

	// Limit to 2 pages (200 issues) to keep response times fast
	while (hasMore && page <= 2) {
		const url = `https://api.github.com/search/issues?q=${query}&per_page=100&page=${page}&sort=updated&order=desc`;
		console.log(`[NextPlans] Fetching page ${page}: ${url}`);
		const response = await fetch(url, { headers });
		if (!response.ok) {
			const errorData = await response.json().catch(() => ({}));
			const message = errorData.message || response.statusText;
			throw new Error(`GitHub API error: ${message}`);
		}

		const data = await response.json();
		const items = data.items || [];
		allIssues = allIssues.concat(items);

		if (items.length < 100) {
			hasMore = false;
		} else {
			page++;
		}
	}

	const repoSet = scope?.type === 'selected' ? new Set(scope.repos) : null;

	return allIssues
		.map((issue) => {
			const repoUrl = issue.repository_url || '';
			const repoParts = repoUrl.split('/');
			const repoName = repoParts.slice(-2).join('/'); // owner/repo

			const safeTitle = typeof sanitizeHtml === 'function' ? sanitizeHtml(issue.title) : issue.title;
			const safeUrl = typeof sanitizeHtml === 'function' ? sanitizeHtml(issue.html_url) : issue.html_url;

			return {
				id: issue.id,
				number: Number.parseInt(issue.number, 10),
				title: safeTitle,
				html_url: safeUrl,
				repository: repoName,
				state: issue.state,
				_platform: 'github',
				platform: 'github',
			};
		})
		.filter((issue) => {
			if (Number.isNaN(issue.number) || !issue.html_url || !issue.html_url.startsWith('https://github.com/')) {
				return false;
			}
			if (repoSet && !repoSet.has(issue.repository)) {
				return false;
			}
			return true;
		});
}

window.githubFetchUser = githubFetchUser;
window.githubFetchIssues = githubFetchIssues;
window.githubFetchReviews = githubFetchReviews;
window.githubFetchPrReviews = githubFetchPrReviews;
window.githubFetchPullRequests = githubFetchPullRequests;
window.githubFetchCommits = githubFetchCommits;
window.githubCommitRepositoryUrl = githubCommitRepositoryUrl;
window.githubFetchPrMergedStatusREST = githubFetchPrMergedStatusREST;
window.githubValidateOrgOnBlur = validateOrgOnBlur;
window.githubValidateToken = githubValidateToken;
window.fetchIssuesFromGitHub = fetchIssuesFromGitHub;
window.checkTokenForShowCommits = checkTokenForShowCommits;
window.checkTokenForNextPlans = checkTokenForNextPlans;
window.checkTokenForMergedPRs = checkTokenForMergedPRs;
window.checkTokenForFilter = checkTokenForFilter;
window.forceGithubDataRefresh = forceGithubDataRefresh;

if (window.PlatformRegistry) {
	window.PlatformRegistry.register('github', {
		hasRepoFilter: true,
		validateToken: githubValidateToken,
		checkTokenForFilter,
		checkTokenForShowCommits,
		checkTokenForMergedPRs,
		setRepoScope: setGithubRepoScope,
		triggerRepoFetchIfEnabled: githubTriggerRepoFetchIfEnabled,
		checkTokenForNextPlans,
		debugRepoFetch,
		loadRepos,
		performRepoFetch,
		validateOrgOnBlur,
		fetchUserRepositories,
		fetchPrsMergedStatusBatch,
		forceDataRefresh: forceGithubDataRefresh,
		fetchAssignedIssues: fetchIssuesFromGitHub,
	});
	window.githubHelper = window.PlatformRegistry.get('github');
}
