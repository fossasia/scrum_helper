/* global browser, chrome, DOMPurify */

(function () {
	const fingerprints = new Map();
	const pageId = Math.random().toString(36).slice(2);
	async function getAccountFingerprint(token) {
		if (!token) return 'noauth';
		if (!fingerprints.has(token)) {
			const pageKey = `page-${pageId}-${fingerprints.size}`;
			const fingerprint = (async () => {
				try {
					if (globalThis.crypto?.subtle) {
						const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
						return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
					}
				} catch {}
				// Limit reuse to this page when a persistent credential fingerprint is unavailable.
				return pageKey;
			})();
			fingerprints.set(token, fingerprint);
		}
		return fingerprints.get(token);
	}

	async function getRepositoryScope() {
		const scope = await getRepositoryFilterScope();
		const settings = await browser.storage.local.get([
			'platform',
			'platformUsername',
			'githubUsername',
			'githubToken',
			'gitlabUsername',
			'gitlabToken',
			'gitlabBaseUrl',
			'codebergUsername',
			'codebergToken',
			'codebergApiBaseUrl',
		]);
		const accounts = {};
		for (const platform of scope.platforms.filter(
			(provider) => provider === 'github' || provider === 'gitlab' || provider === 'codeberg',
		)) {
			const legacyUsername =
				platform === settings.platform ||
				(!settings.platform && scope.platforms.length === 1 && scope.platforms[0] === platform) ||
				(!settings.platform && platform === 'github')
					? settings.platformUsername
					: '';
			const username = settings[`${platform}Username`] || legacyUsername || '';
			const token = settings[`${platform}Token`] || '';
			const fingerprint = await getAccountFingerprint(token.trim());
			const apiBaseUrl =
				platform === 'gitlab'
					? (settings.gitlabBaseUrl?.trim() || 'https://gitlab.com/api/v4').replace(/\/+$/, '')
					: platform === 'codeberg'
						? (settings.codebergApiBaseUrl?.trim() || 'https://codeberg.org/api/v1').replace(/\/+$/, '')
						: 'https://api.github.com';
			accounts[platform] = { username: username.trim(), token, fingerprint, apiBaseUrl };
		}
		return { ...scope, accounts };
	}

	// 1. Determine repository scope
	async function getRepositoryFilterScope() {
		const result = await browser.storage.local.get([
			'useRepoFilter',
			'selectedRepos',
			'useGitlabRepoFilter',
			'selectedGitlabRepos',
			'platform',
			'selectedPlatforms',
			'codebergUsername',
			'codebergApiBaseUrl',
			'platformUsername',
		]);
		const platforms = Array.isArray(result.selectedPlatforms)
			? result.selectedPlatforms
			: result.platform
				? [result.platform]
				: [];
		const isGitlab = platforms.includes('gitlab');
		const isGithub = platforms.includes('github');
		const isCodeberg = platforms.includes('codeberg');

		const normalizeRepos = (repos) => {
			if (!Array.isArray(repos)) return [];
			return repos
				.map((repo) => {
					if (typeof repo === 'object' && repo.fullName) {
						return repo.fullName.startsWith('/') ? repo.fullName.substring(1) : repo.fullName;
					}
					if (typeof repo === 'string') {
						return repo.startsWith('/') ? repo.substring(1) : repo;
					}
					return repo;
				})
				.filter(Boolean);
		};

		const githubRepos =
			isGithub && result.useRepoFilter && Array.isArray(result.selectedRepos)
				? normalizeRepos(result.selectedRepos)
				: [];
		const hasGithubFilter = isGithub && !!result.useRepoFilter && githubRepos.length > 0;

		const useGitlabFilter =
			typeof result.useGitlabRepoFilter !== 'undefined' ? result.useGitlabRepoFilter : result.useRepoFilter;
		const gitlabRepos =
			isGitlab && useGitlabFilter && Array.isArray(result.selectedGitlabRepos || result.selectedRepos)
				? normalizeRepos(result.selectedGitlabRepos || result.selectedRepos)
				: [];
		const hasGitlabFilter = isGitlab && !!useGitlabFilter && gitlabRepos.length > 0;

		const hasAnyFilter = hasGithubFilter || hasGitlabFilter;
		const allFilterRepos = [...githubRepos, ...gitlabRepos];
		const platform = result.platform || 'github';

		const codebergUser = (
			result.codebergUsername ||
			(result.platform === 'codeberg' || (!result.platform && platforms.length === 1 && isCodeberg)
				? result.platformUsername
				: '') ||
			''
		)
			.trim()
			.toLowerCase();
		const codebergBaseUrl = (result.codebergApiBaseUrl || '').trim().toLowerCase().replace(/\/+$/, '');

		let displayText = chrome.i18n.getMessage('showingIssuesFromAll') || 'Showing issues from: All repositories';
		if (hasAnyFilter) {
			const parts = [];
			if (hasGithubFilter) parts.push(`${githubRepos.length} GitHub`);
			if (hasGitlabFilter) parts.push(`${gitlabRepos.length} GitLab`);
			if (isCodeberg) parts.push('all Codeberg');
			displayText = `Showing issues from: ${parts.join(', ')} repositories`;
		}

		return {
			platforms,
			type: hasAnyFilter ? 'selected' : 'all',
			repos: allFilterRepos,
			githubRepos,
			gitlabRepos,
			githubFilter: hasGithubFilter,
			gitlabFilter: hasGitlabFilter,
			platform: platform,
			codebergUsername: codebergUser,
			codebergApiBaseUrl: codebergBaseUrl,
			displayText,
		};
	}

	// 2. Generate cache/selection key based on active scope
	function getCacheKey(scope) {
		const platforms = scope?.platforms ? [...scope.platforms].sort() : ['github'];
		const accounts = platforms
			.filter((platform) => platform === 'github' || platform === 'gitlab' || platform === 'codeberg')
			.map((platform) => {
				const account = scope?.accounts?.[platform];
				if (!account) {
					return [platform, '', '', 'noauth'];
				}
				return [platform, account.username.toLowerCase(), account.apiBaseUrl, account.fingerprint];
			});
		const platformsKey =
			accounts.length > 0 ? `${platforms.join('_')}_accounts_${JSON.stringify(accounts)}` : platforms.join('_');
		if (!scope || scope.type === 'all') {
			return `${platformsKey}_all`;
		}
		const gh = scope.githubFilter ? `_gh:${[...(scope.githubRepos || [])].sort().join(',')}` : '';
		const gl = scope.gitlabFilter ? `_gl:${[...(scope.gitlabRepos || [])].sort().join(',')}` : '';
		return `${platformsKey}_selected${gh}${gl}`;
	}

	function getLegacyCacheKey(scope) {
		if (!scope?.platforms?.includes('codeberg')) return null;
		const codebergUser = (scope.codebergUsername || '').trim().toLowerCase();
		const codebergBaseUrl = (scope.codebergApiBaseUrl || '').trim().toLowerCase().replace(/\/+$/, '');
		if (!codebergUser && !codebergBaseUrl) return null;

		const platforms = scope?.platforms ? [...scope.platforms].sort() : ['github'];
		const accounts = platforms
			.filter((platform) => platform === 'github' || platform === 'gitlab')
			.map((platform) => {
				const account = scope?.accounts?.[platform];
				if (!account) {
					return [platform, '', '', 'noauth'];
				}
				return [platform, account.username.toLowerCase(), account.apiBaseUrl, account.fingerprint];
			});
		const platformsKey =
			accounts.length > 0 ? `${platforms.join('_')}_accounts_${JSON.stringify(accounts)}` : platforms.join('_');
		const accountKey = `_cb:${codebergUser}@${codebergBaseUrl}`;
		if (!scope || scope.type === 'all') {
			return `${platformsKey}_all${accountKey}`;
		}
		const gh = scope.githubFilter ? `_gh:${[...(scope.githubRepos || [])].sort().join(',')}` : '';
		const gl = scope.gitlabFilter ? `_gl:${[...(scope.gitlabRepos || [])].sort().join(',')}` : '';
		return `${platformsKey}_selected${gh}${gl}${accountKey}`;
	}

	function getProviderSelectionKey(scope, platform) {
		const account = scope?.accounts?.[platform];
		const accountTuple = account
			? [platform, account.username.toLowerCase(), account.apiBaseUrl, account.fingerprint]
			: [platform, '', '', 'noauth'];
		const base = `provider_${platform}_${JSON.stringify(accountTuple)}`;
		if (platform === 'github' && scope?.githubFilter) {
			return `${base}_gh:${[...(scope.githubRepos || [])].sort().join(',')}`;
		}
		if (platform === 'gitlab' && scope?.gitlabFilter) {
			return `${base}_gl:${[...(scope.gitlabRepos || [])].sort().join(',')}`;
		}
		return `${base}_all`;
	}

	function getIssuePlatformFromSelectionId(id) {
		const value = String(id);
		for (const platform of ['github', 'gitlab', 'codeberg']) {
			if (value.startsWith(`${platform}:`)) return platform;
		}
		return null;
	}

	function extractAccountTuples(key) {
		if (key.startsWith('provider_')) {
			const match = key.match(/^provider_(?:github|gitlab|codeberg)_(\[.*\])_(?:all|gh:|gl:)/);
			if (!match) return [];
			try {
				const tuple = JSON.parse(match[1]);
				return Array.isArray(tuple) && tuple.length === 4 ? [tuple] : [];
			} catch {
				return [];
			}
		}
		const start = key.indexOf('_accounts_');
		if (start === -1) return [];
		const afterAccounts = key.slice(start + '_accounts_'.length);
		const endMatch = afterAccounts.match(/\]_(?:all|selected)(?:$|_)/);
		if (!endMatch) return [];
		try {
			const parsed = JSON.parse(afterAccounts.slice(0, endMatch.index + 1));
			return Array.isArray(parsed) ? parsed.filter((item) => Array.isArray(item) && item.length === 4) : [];
		} catch {
			return [];
		}
	}

	function hasStaleCredential(key, scope) {
		if (!scope?.accounts) return false;
		const tuples = extractAccountTuples(key);
		for (const [platform, username, apiBaseUrl, fingerprint] of tuples) {
			const account = scope.accounts[platform];
			if (!account) continue;
			if (
				username === account.username.toLowerCase() &&
				apiBaseUrl === account.apiBaseUrl &&
				fingerprint !== account.fingerprint
			) {
				return true;
			}
		}
		return false;
	}

	function isStaleLegacyCodebergKey(key, scope) {
		if (!scope?.accounts?.codeberg || scope.accounts.codeberg.fingerprint !== 'noauth') return false;
		const cbIndex = key.indexOf('_cb:');
		if (cbIndex === -1) return false;
		const cbPart = key.slice(cbIndex + '_cb:'.length);
		const atIndex = cbPart.indexOf('@');
		if (atIndex === -1) return false;
		const legacyUser = cbPart.slice(0, atIndex).trim().toLowerCase();
		const legacyBase = cbPart
			.slice(atIndex + 1)
			.trim()
			.toLowerCase()
			.replace(/\/+$/, '');
		const currentUser = scope.accounts.codeberg.username.toLowerCase();
		const currentBase = (scope.codebergApiBaseUrl || '').trim().toLowerCase().replace(/\/+$/, '');
		const userMatches = !legacyUser || legacyUser === currentUser;
		const baseMatches = !legacyBase || legacyBase === currentBase;
		return userMatches && baseMatches;
	}

	function pruneRecord(name, fallbackMap, shouldRemove) {
		for (const key of Array.from(fallbackMap.keys())) {
			if (shouldRemove(key)) fallbackMap.delete(key);
		}
		const stored = readStoredRecord(name);
		const keys = Object.keys(stored);
		if (keys.length === 0) return;
		const kept = {};
		let changed = false;
		for (const key of keys) {
			if (shouldRemove(key)) {
				changed = true;
			} else {
				kept[key] = stored[key];
			}
		}
		if (!changed) return;
		try {
			localStorage.setItem(name, JSON.stringify(kept));
		} catch {}
	}

	function pruneStaleCredentialState(scope) {
		const shouldRemove = (key) => hasStaleCredential(key, scope) || isStaleLegacyCodebergKey(key, scope);
		pruneRecord('nextPlansCache', fallbackIssues, shouldRemove);
		pruneRecord('selectedIssues', fallbackSelections, shouldRemove);
	}

	const maxSavedScopes = 20;
	const fallbackIssues = new Map();
	const fallbackSelections = new Map();

	function readStoredRecord(name) {
		try {
			const value = JSON.parse(localStorage.getItem(name) || '{}');
			return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
		} catch {
			return {};
		}
	}

	function rememberFallback(records, key, value) {
		records.delete(key);
		records.set(key, value);
		while (records.size > maxSavedScopes) records.delete(records.keys().next().value);
	}

	// 3. Cache management
	function cacheIssues(scope, issues, ttl = 300000) {
		const key = getCacheKey(scope);
		const now = Date.now();
		const entry = { issues, timestamp: now, ttl };
		const recent = Object.entries(readStoredRecord('nextPlansCache'))
			.filter(
				([oldKey, value]) =>
					oldKey !== key && value && now >= value.timestamp && now - value.timestamp < (value.ttl ?? 300000),
			)
			.sort((a, b) => b[1].timestamp - a[1].timestamp)
			.slice(0, maxSavedScopes - 1);
		const cache = Object.fromEntries([[key, entry], ...recent]);
		try {
			localStorage.setItem('nextPlansCache', JSON.stringify(cache));
			fallbackIssues.delete(key);
		} catch {
			rememberFallback(fallbackIssues, key, entry);
		}
	}

	function getCachedIssues(scope) {
		const key = getCacheKey(scope);
		const cached = fallbackIssues.get(key) || readStoredRecord('nextPlansCache')[key];
		return cached && Date.now() - cached.timestamp < (cached.ttl ?? 300000) ? cached.issues : null;
	}

	// 4. Selection persistence
	function saveSelectedIssues(scope, selectedIds) {
		const key = getCacheKey(scope);
		const legacyKey = getLegacyCacheKey(scope);
		const activePlatforms = (scope?.platforms || []).filter(
			(provider) => provider === 'github' || provider === 'gitlab' || provider === 'codeberg',
		);
		const updates = [[key, selectedIds]];
		const updatedKeys = new Set([key]);
		if (legacyKey) updatedKeys.add(legacyKey);
		for (const platform of activePlatforms) {
			const providerKey = getProviderSelectionKey(scope, platform);
			const providerIds = selectedIds.filter((id) => getIssuePlatformFromSelectionId(id) === platform);
			updates.push([providerKey, providerIds]);
			updatedKeys.add(providerKey);
		}
		const previous = Object.entries(readStoredRecord('selectedIssues')).filter(([oldKey]) => !updatedKeys.has(oldKey));
		const maxSelectionEntries = maxSavedScopes * 4;
		const selections = Object.fromEntries([
			...updates,
			...previous.slice(0, Math.max(0, maxSelectionEntries - updates.length)),
		]);
		try {
			localStorage.setItem('selectedIssues', JSON.stringify(selections));
			for (const [updatedKey] of updates) {
				fallbackSelections.delete(updatedKey);
			}
			if (legacyKey) fallbackSelections.delete(legacyKey);
		} catch {
			for (const [updatedKey, value] of updates) {
				rememberFallback(fallbackSelections, updatedKey, value);
			}
			if (legacyKey) fallbackSelections.delete(legacyKey);
		}
	}

	function getSavedIssueSelections(scope) {
		const key = getCacheKey(scope);
		const legacyKey = getLegacyCacheKey(scope);
		const stored = readStoredRecord('selectedIssues');
		const activePlatforms = (scope?.platforms || []).filter(
			(provider) => provider === 'github' || provider === 'gitlab' || provider === 'codeberg',
		);

		const readEntry = (entryKey) => {
			if (!entryKey) return undefined;
			if (fallbackSelections.has(entryKey)) return fallbackSelections.get(entryKey);
			if (Object.hasOwn(stored, entryKey)) return stored[entryKey];
			return undefined;
		};

		const merged = [];
		const seen = new Set();
		const pushUnique = (id) => {
			const str = String(id);
			if (!seen.has(str)) {
				seen.add(str);
				merged.push(id);
			}
		};

		const providersWithSavedState = new Set();
		for (const platform of activePlatforms) {
			const providerValue = readEntry(getProviderSelectionKey(scope, platform));
			if (Array.isArray(providerValue)) {
				providersWithSavedState.add(platform);
				for (const id of providerValue) pushUnique(id);
			}
		}

		const scopeSelections = readEntry(key);
		if (Array.isArray(scopeSelections)) {
			for (const id of scopeSelections) {
				const platform = getIssuePlatformFromSelectionId(id);
				if (!platform || !providersWithSavedState.has(platform)) {
					pushUnique(id);
				}
			}
		}

		if (merged.length === 0 && !Array.isArray(scopeSelections) && providersWithSavedState.size === 0 && legacyKey) {
			const legacySelections = readEntry(legacyKey);
			if (Array.isArray(legacySelections)) {
				saveSelectedIssues(scope, legacySelections);
				return legacySelections;
			}
		}

		return merged;
	}

	// 6. UI Render Helpers
	function hideAssignedIssuesSelector() {
		const container = document.getElementById('assignedIssuesSelector');
		if (!container) return;

		container.textContent = '';
		container.style.display = 'none';
		container.classList.add('hidden');
	}

	function showLoadingState() {
		const container = document.getElementById('assignedIssuesSelector');
		if (!container) return;

		container.style.display = 'block';
		container.classList.remove('hidden');

		container.textContent = '';

		const wrapper = document.createElement('div');
		wrapper.classList.add('loading-issues');

		const spinner = document.createElement('div');
		spinner.classList.add('spinner');

		const span = document.createElement('span');
		span.textContent = chrome.i18n.getMessage('fetchingIssuesSpinner') || 'Fetching your assigned issues...';

		wrapper.appendChild(spinner);
		wrapper.appendChild(span);
		container.appendChild(wrapper);
	}

	function showErrorMessage(message) {
		const container = document.getElementById('assignedIssuesSelector');
		if (!container) return;

		container.style.display = 'block';
		container.classList.remove('hidden');

		container.textContent = '';

		const wrapper = document.createElement('div');
		wrapper.classList.add('empty-message');
		wrapper.style.color = '#d32f2f';
		wrapper.textContent = message;

		container.appendChild(wrapper);
	}

	function getIssueSelectionId(issue) {
		const platform = issue.platform || issue._platform || 'codeberg';
		return `${platform}:${issue.id}`;
	}

	function isIssueSelected(selectedIds, issues, issue) {
		const selectionId = getIssueSelectionId(issue);
		if (selectedIds.some((id) => String(id) === selectionId)) {
			return true;
		}
		// Old numeric IDs have no platform. Restore them only when the match is unique.
		const matchingIssues = issues.filter((candidate) => String(candidate.id) === String(issue.id));
		return matchingIssues.length === 1 && selectedIds.some((id) => String(id) === String(issue.id));
	}

	function displayIssuesUI(issues, scope) {
		const container = document.getElementById('assignedIssuesSelector');
		if (!container) return;

		container.style.display = 'block';
		container.classList.remove('hidden');

		container.textContent = '';

		const selectedIds = getSavedIssueSelections(scope);

		const scopeDiv = document.createElement('div');
		scopeDiv.classList.add('scope-info');
		scopeDiv.textContent = scope.displayText;
		container.appendChild(scopeDiv);

		if (!issues || issues.length === 0) {
			const emptyDiv = document.createElement('div');
			emptyDiv.classList.add('empty-message');
			emptyDiv.textContent = chrome.i18n.getMessage('noIssuesFound') || 'No assigned open issues found';
			container.appendChild(emptyDiv);
			return;
		}

		issues.forEach((issue) => {
			const label = document.createElement('label');
			label.classList.add('issue-checkbox-label');

			const checkbox = document.createElement('input');
			checkbox.type = 'checkbox';
			checkbox.classList.add('issue-item-checkbox');
			checkbox.dataset.issueId = getIssueSelectionId(issue);
			if (isIssueSelected(selectedIds, issues, issue)) {
				checkbox.checked = true;
			}

			const span = document.createElement('span');
			span.textContent = `#${issue.number} - ${issue.title} `;

			const repoSpan = document.createElement('span');
			repoSpan.style.fontSize = '10px';
			repoSpan.style.color = '#888';
			repoSpan.textContent = `(${issue.repository})`;

			span.appendChild(repoSpan);

			label.appendChild(checkbox);
			label.appendChild(span);
			container.appendChild(label);
		});

		// Add event listeners to checkboxes
		const checkboxes = container.querySelectorAll('.issue-item-checkbox');
		checkboxes.forEach((cb) => {
			cb.addEventListener('change', () => {
				const updatedSelectedIds = [];
				container.querySelectorAll('.issue-item-checkbox:checked').forEach((checkedCb) => {
					updatedSelectedIds.push(checkedCb.dataset.issueId);
				});
				saveSelectedIssues(scope, updatedSelectedIds);
			});
		});
	}

	// 7. Load assigned issues
	let latestLoad = 0;
	async function loadAssignedIssues() {
		const load = ++latestLoad;
		const includeNextPlansCheckbox = document.getElementById('includeNextPlans');
		if (!includeNextPlansCheckbox || !includeNextPlansCheckbox.checked) {
			hideAssignedIssuesSelector();
			return;
		}

		const scope = await getRepositoryScope();
		if (load !== latestLoad) return;
		pruneStaleCredentialState(scope);
		const cached = getCachedIssues(scope);

		if (cached) {
			console.log('[NextPlans] Using cached assigned issues for scope:', getCacheKey(scope));
			displayIssuesUI(cached, scope);
			return;
		}

		const platforms = scope.platforms;
		const hasActiveToken = platforms.some(
			(p) => (p === 'github' || p === 'gitlab' || p === 'codeberg') && scope.accounts[p]?.token?.trim(),
		);
		if (!hasActiveToken) {
			hideAssignedIssuesSelector();
			return;
		}

		showLoadingState();

		try {
			const getPlatformScope = (p) => {
				if (p === 'github') {
					return {
						...scope,
						platform: 'github',
						type: scope.githubFilter ? 'selected' : 'all',
						repos: scope.githubRepos || [],
					};
				}
				if (p === 'gitlab') {
					return {
						...scope,
						platform: 'gitlab',
						type: scope.gitlabFilter ? 'selected' : 'all',
						repos: scope.gitlabRepos || [],
					};
				}
				if (p === 'codeberg') {
					return {
						...scope,
						platform: 'codeberg',
						type: 'all',
						repos: [],
					};
				}
				return scope;
			};

			const fetchPromises = [];

			if (platforms.includes('github') && scope.accounts.github?.token?.trim()) {
				const ghHelper = window.PlatformRegistry ? window.PlatformRegistry.get('github') : null;
				if (ghHelper && typeof ghHelper.fetchAssignedIssues === 'function') {
					fetchPromises.push(ghHelper.fetchAssignedIssues(getPlatformScope('github')));
				}
			}

			if (platforms.includes('gitlab') && scope.accounts.gitlab?.token?.trim()) {
				const glHelper = window.PlatformRegistry ? window.PlatformRegistry.get('gitlab') : null;
				if (glHelper && typeof glHelper.fetchAssignedIssues === 'function') {
					fetchPromises.push(glHelper.fetchAssignedIssues(getPlatformScope('gitlab')));
				}
			}

			if (platforms.includes('codeberg') && scope.accounts.codeberg?.token?.trim()) {
				const cbHelper = window.PlatformRegistry ? window.PlatformRegistry.get('codeberg') : null;
				if (cbHelper && typeof cbHelper.fetchAssignedIssues === 'function') {
					fetchPromises.push(cbHelper.fetchAssignedIssues(getPlatformScope('codeberg')));
				}
			}

			if (fetchPromises.length === 0) {
				hideAssignedIssuesSelector();
				return;
			}

			const settled = await Promise.allSettled(fetchPromises);
			const currentScope = await getRepositoryScope();
			if (load !== latestLoad) return;
			if (getCacheKey(currentScope) !== getCacheKey(scope)) return loadAssignedIssues();
			const successful = settled.filter((r) => r.status === 'fulfilled');

			if (successful.length === 0) {
				const firstError = settled.find((r) => r.status === 'rejected')?.reason;
				throw firstError || new Error('Failed to fetch assigned issues from all platforms.');
			}

			const issues = successful.flatMap((r) => r.value || []);
			cacheIssues(scope, issues, successful.length === fetchPromises.length ? 300000 : 0);
			displayIssuesUI(issues, scope);
		} catch (error) {
			if (load !== latestLoad) return;
			const currentScope = await getRepositoryScope().catch(() => null);
			if (load !== latestLoad || !currentScope) return;
			if (getCacheKey(currentScope) !== getCacheKey(scope)) return loadAssignedIssues();
			console.error('[NextPlans] Failed to load issues:', error);
			if (error.message.includes('username is required') || error.message.includes('token is required')) {
				hideAssignedIssuesSelector();
				return;
			}
			let userMsg = chrome.i18n.getMessage('failedToFetchIssues') || 'Failed to fetch assigned issues.';
			userMsg += ` (${error.message})`;
			showErrorMessage(userMsg);
		}
	}

	// 8. Report integration helper
	async function getNextPlansForReport() {
		const scope = await getRepositoryScope();
		pruneStaleCredentialState(scope);
		const activeTokenPlatforms = new Set(
			Object.entries(scope.accounts || {})
				.filter(([, account]) => account?.token?.trim())
				.map(([platform]) => platform),
		);
		if (activeTokenPlatforms.size === 0) {
			return [];
		}

		const selectedIds = getSavedIssueSelections(scope);
		if (!selectedIds || selectedIds.length === 0) {
			return [];
		}

		const key = getCacheKey(scope);
		const cached = fallbackIssues.get(key) || readStoredRecord('nextPlansCache')[key];
		const issues = cached?.issues || [];

		// Map selectedIds to full issue objects
		return selectedIds
			.map((id) => {
				const selectionId = String(id);
				const match = issues.find((issue) => getIssueSelectionId(issue) === selectionId);
				if (match) return match;
				const legacyMatches = issues.filter((issue) => String(issue.id) === selectionId);
				return legacyMatches.length === 1 ? legacyMatches[0] : undefined;
			})
			.filter(Boolean);
	}

	// Expose globally
	window.loadAssignedIssues = loadAssignedIssues;
	window.getNextPlansForReport = getNextPlansForReport;
})();
