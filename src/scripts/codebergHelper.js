/* global chrome, browser */

const DEFAULT_CODEBERG_API_BASE_URL = 'https://codeberg.org/api/v1';

let codebergShowCommitsWarningTimeout;
let codebergNextPlansWarningTimeout;

function codebergShowTokenWarningForShowCommits({ animate = false, durationMs = 4000 } = {}) {
	const tokenWarning = document.getElementById('tokenWarningForShowCommits');
	if (!tokenWarning) {
		return;
	}

	tokenWarning.classList.remove('hidden');
	if (animate) {
		window.shakeElement ? window.shakeElement(tokenWarning, 620) : tokenWarning.classList.add('shake-animation');
	}

	if (codebergShowCommitsWarningTimeout) {
		clearTimeout(codebergShowCommitsWarningTimeout);
	}
	codebergShowCommitsWarningTimeout = setTimeout(() => {
		tokenWarning.classList.add('hidden');
	}, durationMs);
}

function codebergShowTokenWarningForNextPlans({ animate = false, durationMs = 4000 } = {}) {
	const tokenWarning = document.getElementById('tokenWarningForNextPlans');
	if (!tokenWarning) {
		return;
	}

	tokenWarning.classList.remove('hidden');
	if (animate) {
		if (typeof window !== 'undefined' && window.shakeElement) {
			window.shakeElement(tokenWarning, 620);
		} else {
			tokenWarning.classList.add('shake-animation');
		}
	}

	if (codebergNextPlansWarningTimeout) {
		clearTimeout(codebergNextPlansWarningTimeout);
	}
	codebergNextPlansWarningTimeout = setTimeout(() => {
		tokenWarning.classList.add('hidden');
	}, durationMs);
}

function codebergCheckTokenForShowCommits({
	showWarning = false,
	animateWarning = false,
	warningDurationMs = 4000,
	persistState = false,
} = {}) {
	const showCommits = document.getElementById('showCommits');
	const codebergTokenInput = document.getElementById('codebergToken');

	if (!showCommits || !codebergTokenInput) {
		return;
	}

	const isShowCommitsEnabled = showCommits.checked;
	const hasToken = codebergTokenInput.value.trim() !== '';

	if (isShowCommitsEnabled && !hasToken) {
		showCommits.checked = false;
		if (showWarning) {
			codebergShowTokenWarningForShowCommits({
				animate: animateWarning,
				durationMs: warningDurationMs,
			});
		}
		browser.storage.local.set({ showCommits: false });
		return;
	}

	const tokenWarning = document.getElementById('tokenWarningForShowCommits');
	if (tokenWarning) {
		if (codebergShowCommitsWarningTimeout) {
			clearTimeout(codebergShowCommitsWarningTimeout);
			codebergShowCommitsWarningTimeout = null;
		}
		tokenWarning.classList.add('hidden');
	}
}

function getCodebergIssueRepoName(issue) {
	if (!issue?.repository) return '';
	if (issue.repository.full_name) return issue.repository.full_name;
	if (issue.repository.name && issue.repository.owner) {
		const owner =
			typeof issue.repository.owner === 'object'
				? issue.repository.owner.login || issue.repository.owner.username || ''
				: issue.repository.owner;
		return owner ? `${owner}/${issue.repository.name}` : issue.repository.name;
	}
	return issue.repository.name || '';
}

async function fetchIssuesFromCodeberg(scope) {
	const storage = await browser.storage.local.get([
		'platform',
		'codebergUsername',
		'codebergToken',
		'codebergApiBaseUrl',
		'platformUsername',
	]);
	const platform = storage.platform || 'codeberg';
	const username = (storage.codebergUsername || (platform === 'codeberg' ? storage.platformUsername : '') || '').trim();
	const token = storage.codebergToken;

	if (!username) {
		codebergShowTokenWarningForNextPlans({ animate: true });
		throw new Error('Codeberg username is required. Please set it in settings.');
	}
	if (!token) {
		codebergShowTokenWarningForNextPlans({ animate: true });
		throw new Error('Codeberg token is required. Please set it in settings.');
	}

	const headers = {
		Accept: 'application/json',
		Authorization: `token ${token}`,
	};

	let page = 1;
	let allIssues = [];
	let hasMore = true;

	const baseUrl = normalizeCodebergApiBaseUrl(
		storage.codebergApiBaseUrl || (typeof window !== 'undefined' ? window.codebergApiBaseUrl : undefined),
	);

	while (hasMore && page <= 4) {
		const url = `${baseUrl}/repos/issues/search?state=open&assigned=true&type=issues&page=${page}&limit=50`;
		console.log(`[NextPlans] Fetching page ${page} from Codeberg: ${url}`);
		const response = await fetch(url, { headers });
		if (!response.ok) {
			const errorData = await response.json().catch(() => ({}));
			const message = errorData.message || response.statusText;
			throw new Error(`Codeberg API error: ${message}`);
		}

		const data = await response.json();
		const items = Array.isArray(data) ? data : [];
		allIssues = allIssues.concat(items);

		if (items.length < 50) {
			hasMore = false;
		} else {
			page++;
		}
	}

	// Codeberg does not have its own repo filter yet; show all assigned issues until it has its own filter.
	const repoSet =
		scope?.platform === 'codeberg' &&
		scope?.type === 'selected' &&
		Array.isArray(scope?.repos) &&
		scope.repos.length > 0
			? new Set(scope.repos)
			: null;

	return allIssues
		.filter((issue) => {
			if (issue.pull_request) {
				return false;
			}
			if (Number.isNaN(Number.parseInt(issue.number, 10)) || (!issue.html_url && !issue.url)) {
				return false;
			}
			const repoName = getCodebergIssueRepoName(issue);
			if (repoSet && !repoSet.has(repoName)) {
				return false;
			}

			// Validate assignee client-side to handle different Gitea API versions (case-insensitive)
			const usernameLower = username.toLowerCase();
			const normalizeUser = (u) => (u?.login || u?.username || '').toLowerCase();
			const isAssigned =
				normalizeUser(issue.assignee) === usernameLower ||
				(Array.isArray(issue.assignees) && issue.assignees.some((u) => normalizeUser(u) === usernameLower));

			return isAssigned;
		})
		.map((issue) => {
			const repoName = getCodebergIssueRepoName(issue);

			const safeTitle = typeof sanitizeHtml === 'function' ? sanitizeHtml(issue.title) : issue.title;
			const safeUrl = typeof sanitizeHtml === 'function' ? sanitizeHtml(issue.html_url) : issue.html_url;

			return {
				id: issue.id,
				platform: 'codeberg',
				_platform: 'codeberg',
				number: Number.parseInt(issue.number, 10),
				title: safeTitle,
				html_url: safeUrl || issue.url || '',
				repository: repoName,
				state: issue.state,
				pull_request: issue.pull_request,
			};
		});
}

/* ---------------- UTIL ---------------- */

function normalizeCodebergApiBaseUrl(apiBaseUrl) {
	return (apiBaseUrl?.trim() || DEFAULT_CODEBERG_API_BASE_URL).replace(/\/+$/, '');
}

function getTokenMarker(token) {
	if (!token) return 'noauth';
	let hash = 0;
	for (let i = 0; i < token.length; i++) {
		hash = (hash << 5) - hash + token.charCodeAt(i);
		hash |= 0;
	}
	return `auth-${Math.abs(hash).toString(16)}`;
}

function parseRepoAndOwner(url) {
	if (!url) return { owner: '', repo: '' };

	const apiMatch = url.match(/\/api\/v1\/repos\/([^\/]+)\/([^\/]+)/);
	if (apiMatch) return { owner: apiMatch[1], repo: apiMatch[2] };

	const webPathMatch = url.match(/\/([^\/]+)\/([^\/]+)\/(issues|pulls|pull|commit)\/\d+/i);
	if (webPathMatch) return { owner: webPathMatch[1], repo: webPathMatch[2] };

	try {
		const parsed = new URL(url);
		const parts = parsed.pathname.split('/').filter(Boolean);
		if (parts.length >= 2) {
			return { owner: parts[0], repo: parts[1] };
		}
	} catch (e) {
		// ignore
	}

	return { owner: '', repo: '' };
}

/* ---------------- CORE CLASS ---------------- */

function buildCodebergRateLimitError(res) {
	const utils = typeof window !== 'undefined' ? window.rateLimitUtils : null;
	if (!utils?.isRateLimitResponse?.(res)) {
		return null;
	}
	const resetTimestamp = utils.extractRateLimitReset(res);
	if (typeof window !== 'undefined') {
		window.showRateLimitWarning?.(resetTimestamp, 'Codeberg');
	}
	const err = new Error(
		utils.buildRateLimitMessage({
			platform: 'Codeberg',
			resetTimestamp,
			variant: 'error',
		}),
	);
	err.rateLimited = true;
	return err;
}

class CodebergHelper {
	constructor(apiBaseUrl = DEFAULT_CODEBERG_API_BASE_URL) {
		this.baseUrl = normalizeCodebergApiBaseUrl(apiBaseUrl);

		this.cache = {
			data: null,
			cacheKey: null,
			timestamp: 0,
			ttl: 10 * 60 * 1000,
			fetching: false,
			queue: [],
		};
		this.calls = 0;
		this.ownerCall = 0;
	}

	/* ---------- CACHE ---------- */

	async getCacheTTL() {
		const defaultTtl = 10 * 60 * 1000;
		try {
			const items = await browser.storage.local.get(['cacheInput']);
			const minutes = Number.parseInt(items.cacheInput, 10);
			return Number.isSafeInteger(minutes) && minutes > 0 ? minutes * 60 * 1000 : defaultTtl;
		} catch {
			return defaultTtl;
		}
	}

	async saveToStorage(data) {
		try {
			await browser.storage.local.set({
				codebergCache: {
					data,
					timestamp: this.cache.timestamp,
					cacheKey: this.cache.cacheKey,
				},
			});
		} catch (e) {
			console.error('[Codeberg] Save storage error:', e);
		}
	}

	async loadFromStorage() {
		try {
			const res = await browser.storage.local.get('codebergCache');
			// A request that started or finished while storage was being read owns the cache now
			if (this.cache.fetching || this.cache.data) return;
			if (res && res.codebergCache) {
				const cached = res.codebergCache;
				this.cache.data = cached.data;
				this.cache.timestamp = cached.timestamp;
				this.cache.cacheKey = cached.cacheKey;
			}
		} catch (e) {
			console.error('[Codeberg] Load storage error:', e);
		}
	}

	/* ---------- PAGINATION ---------- */

	async fetchAllPaginated(url, headers) {
		let page = 1;
		const limit = 50;
		const results = [];

		while (true) {
			const sep = url.includes('?') ? '&' : '?';
			const paged = `${url}${sep}limit=${limit}&page=${page}`;

			const res = await fetch(paged, { headers });
			if (!res.ok) {
				const rateErr = buildCodebergRateLimitError(res);
				if (rateErr) throw rateErr;
				throw new Error(`Codeberg API request failed (${res.status}).`);
			}

			const data = await res.json();
			if (!Array.isArray(data)) {
				throw new TypeError('Expected a Codeberg API array response.');
			}
			if (data.length === 0) break;

			results.push(...data);

			const hasNextPage = res.headers?.get('Link')?.includes('rel="next"');
			if (!hasNextPage && data.length < limit) break;
			page++;
		}

		return results;
	}

	async fetchAllPaginatedWithDateLimit(url, headers, startDateLimit) {
		let page = 1;
		const limit = 50;
		const results = [];
		const limitDate = startDateLimit ? new Date(startDateLimit + 'T00:00:00Z') : new Date(0);

		while (true) {
			const sep = url.includes('?') ? '&' : '?';
			const paged = `${url}${sep}limit=${limit}&page=${page}&sort=updated&order=desc`;

			const res = await fetch(paged, { headers });
			if (!res.ok) {
				const rateErr = buildCodebergRateLimitError(res);
				if (rateErr) throw rateErr;
				throw new Error(`Codeberg API request failed (${res.status}).`);
			}

			const data = await res.json();
			if (!Array.isArray(data)) {
				throw new TypeError('Expected a Codeberg API array response.');
			}
			if (data.length === 0) break;

			results.push(...data);

			const lastItem = data[data.length - 1];
			const lastUpdated = new Date(lastItem.updated_at || lastItem.created_at);
			if (lastUpdated < limitDate) {
				break;
			}

			const hasNextPage = res.headers?.get('Link')?.includes('rel="next"');
			if (!hasNextPage && data.length < limit) break;
			page++;
		}

		return results;
	}

	getTokenMarker(token) {
		return getTokenMarker(token);
	}

	/* ---------- MAIN FETCH (FIXED API) ---------- */

	async fetchCodebergData(username, startDate, endDate, token = null, showCommits = false) {
		const cacheKey = `${this.baseUrl}-${username}-${startDate}-${endDate}-${getTokenMarker(token)}-${showCommits ? 'commits' : 'nocommits'}`;
		const call = ++this.calls;

		if (!this.cache.data && !this.cache.fetching) await this.loadFromStorage();

		const now = Date.now();
		const ttl = await this.getCacheTTL();
		const isCacheKeyMatch = this.cache.cacheKey === cacheKey;
		const isCacheFresh = now - this.cache.timestamp < ttl;

		if (this.cache.data && isCacheKeyMatch && isCacheFresh) {
			return this.cache.data;
		}

		// A call only takes over the cache if it started after the call that owns it
		const mayTakeCache = call > this.ownerCall;
		if ((!isCacheKeyMatch || !isCacheFresh) && mayTakeCache) {
			this.cache.data = null;
		}

		// Share a request in flight only when it is for this same query
		if (this.cache.fetching && this.cache.cacheKey === cacheKey) {
			return new Promise((resolve, reject) => this.cache.queue.push({ resolve, reject }));
		}

		// This request stays the current one for as long as this.cache.queue is this array
		const queue = [];
		if (mayTakeCache) {
			this.ownerCall = call;
			this.cache.fetching = true;
			this.cache.cacheKey = cacheKey;
			this.cache.queue = queue;
		}

		const headers = { Accept: 'application/json' };
		if (token) headers.Authorization = `token ${token}`;

		try {
			/* USER */
			const userRes = await fetch(`${this.baseUrl}/users/${encodeURIComponent(username)}`, { headers });
			if (userRes.status === 404) {
				const errorMsg =
					(typeof chrome !== 'undefined' && chrome?.i18n?.getMessage('codebergUserNotFoundError', [username])) ||
					(typeof browser !== 'undefined' && browser?.i18n?.getMessage('codebergUserNotFoundError', [username])) ||
					`Codeberg user "${username}" not found.`;
				const err = new Error(errorMsg);
				err.code = 'USERNAME_VALIDATION';
				err.platform = 'codeberg';
				err.username = username;
				throw err;
			}
			if (!userRes.ok) {
				const rateErr = buildCodebergRateLimitError(userRes);
				if (rateErr) throw rateErr;
				const errorMsg =
					(typeof chrome !== 'undefined' &&
						chrome?.i18n?.getMessage('codebergUserValidationError', [userRes.status, userRes.statusText])) ||
					(typeof browser !== 'undefined' &&
						browser?.i18n?.getMessage('codebergUserValidationError', [userRes.status, userRes.statusText])) ||
					`Error validating Codeberg user: ${userRes.status} ${userRes.statusText}`;
				const err = new Error(errorMsg);
				err.platform = 'codeberg';
				err.username = username;
				throw err;
			}
			const user = await userRes.json();

			const start = new Date(startDate + 'T00:00:00Z');
			const end = new Date(endDate + 'T23:59:59Z');

			const issues = [];
			const mergeRequests = [];

			if (token) {
				/* FETCH ISSUES/PRS VIA GLOBAL SEARCH */
				const issueUrls = [
					`${this.baseUrl}/repos/issues/search?state=all&created=true`,
					`${this.baseUrl}/repos/issues/search?state=all&assigned=true`,
					`${this.baseUrl}/repos/issues/search?state=all&mentioned=true`,
				];
				const mrUrls = [];
				const isCodeberg = this.baseUrl.includes('codeberg.org');
				if (!isCodeberg) {
					mrUrls.push(
						`${this.baseUrl}/repos/issues/search?state=all&review_requested=true`,
						`${this.baseUrl}/repos/issues/search?state=all&reviewed=true`,
					);
				}

				// A failed search must reject rather than resolve to [], otherwise the
				// report looks complete and is cached with activity missing. Wait for
				// every search to settle first, so the in-flight state is not cleared
				// (allowing a retry) while sibling searches are still paginating.
				const searchUrls = [...issueUrls, ...mrUrls];
				const settled = await Promise.allSettled(
					searchUrls.map((url) => this.fetchAllPaginatedWithDateLimit(url, headers, startDate)),
				);
				const failed =
					settled.find((r) => r.status === 'rejected' && r.reason?.rateLimited) ||
					settled.find((r) => r.status === 'rejected');
				if (failed) throw failed.reason;

				const searchResults = settled.map((r) => r.value);
				const issueResultsArray = searchResults.slice(0, issueUrls.length);
				const mrResultsArray = searchResults.slice(issueUrls.length);

				// De-duplicate issues
				const allMatchedIssues = [];
				const seenIssueIds = new Set();
				for (const list of issueResultsArray) {
					for (const item of list) {
						if (!seenIssueIds.has(item.id)) {
							seenIssueIds.add(item.id);
							allMatchedIssues.push(item);
						}
					}
				}

				// De-duplicate merge requests
				const allMatchedMRs = [];
				const seenMRIds = new Set();
				for (const list of mrResultsArray) {
					for (const item of list) {
						if (!seenMRIds.has(item.id)) {
							seenMRIds.add(item.id);
							allMatchedMRs.push(item);
						}
					}
				}

				for (const item of allMatchedIssues) {
					const updated = new Date(item.updated_at || item.created_at);
					if (updated >= start && updated <= end) {
						issues.push(item);
					}
				}

				for (const item of allMatchedMRs) {
					const updated = new Date(item.updated_at || item.created_at);
					if (updated >= start && updated <= end) {
						if (item.pull_request) {
							mergeRequests.push(item);
						}
					}
				}
			} else {
				/* FALLBACK FOR UNAUTHENTICATED USERS: REPO-BASED FETCHING */
				const repos = await this.fetchAllPaginated(`${this.baseUrl}/users/${username}/repos`, headers);

				await Promise.all(
					repos.map(async (repo) => {
						try {
							const base = `${this.baseUrl}/repos/${repo.owner.login}/${repo.name}`;
							const repoIssues = await this.fetchAllPaginated(`${base}/issues?state=all`, headers);

							for (const issue of repoIssues) {
								const updated = new Date(issue.updated_at || issue.created_at);
								if (updated >= start && updated <= end) {
									const issueUser = issue.user?.username || issue.user?.login;
									const isAssignee =
										issue.assignees?.some((a) => (a.username || a.login)?.toLowerCase() === username.toLowerCase()) ||
										(issue.assignee?.username || issue.assignee?.login)?.toLowerCase() === username.toLowerCase();

									if (issueUser?.toLowerCase() === username.toLowerCase() || isAssignee) {
										issues.push(issue);
										if (issue.pull_request) {
											mergeRequests.push(issue);
										}
									}
								}
							}
						} catch (e) {
							if (e?.rateLimited) throw e;
							console.warn(`Failed to fetch issues for repo ${repo.name}:`, e);
						}
					}),
				);
			}

			const result = {
				user,
				issues,
				mergeRequests,
				comments: [],
			};

			// Only cache the result if no newer request has started since
			if (this.cache.queue === queue) {
				this.cache.data = result;
				this.cache.timestamp = Date.now();

				await this.saveToStorage(result);
			}

			queue.forEach((r) => r.resolve(result));

			return result;
		} catch (err) {
			console.error('[Codeberg] Error:', err);
			queue.forEach((r) => r.reject(err));
			throw err;
		} finally {
			// Leave the in flight state alone if a newer request owns it
			if (this.cache.queue === queue) {
				this.cache.fetching = false;
				this.cache.queue = [];
			}
		}
	}

	async fetchCommitsForOpenPRs(prs, token, startDate, endDate) {
		const commitMap = {};
		if (!prs || prs.length === 0) return commitMap;

		const headers = { Accept: 'application/json' };
		if (token) headers.Authorization = `token ${token}`;

		const since = new Date(startDate + 'T00:00:00Z');
		const until = new Date(endDate + 'T23:59:59Z');

		await Promise.all(
			prs.map(async (pr) => {
				const { owner, repo } = parseRepoAndOwner(pr.html_url || pr.url || pr.repository_url);
				const key = owner && repo ? `${owner}/${repo}#${pr.number}` : pr.number;
				try {
					if (!owner || !repo) {
						commitMap[key] = [];
						return;
					}
					const url = `${this.baseUrl}/repos/${owner}/${repo}/pulls/${pr.number}/commits`;
					const commits = await this.fetchAllPaginated(url, headers);
					commitMap[key] = commits
						.map((c) => {
							const commitObj = c.commit || {};
							const committer = commitObj.committer || {};
							return {
								messageHeadline: commitObj.message?.split('\n')[0] || '',
								committedDate: committer.date || c.created || '',
							};
						})
						.filter((c) => {
							if (!c.committedDate) return false;
							const d = new Date(c.committedDate);
							return d >= since && d <= until;
						});
				} catch (e) {
					console.error(`[Codeberg] Failed to fetch commits for PR #${pr.number}:`, e);
					commitMap[key] = [];
				}
			}),
		);

		return commitMap;
	}

	mapCodebergReportItem(item, type) {
		const { owner, repo } = parseRepoAndOwner(item.html_url || item.url);

		return {
			...item,
			repository_url: `${this.baseUrl}/repos/${owner}/${repo}`,
			html_url:
				item.html_url ||
				`${this.baseUrl.replace('/api/v1', '')}/${owner}/${repo}/${type === 'issue' ? 'issues' : 'pulls'}/${item.number}`,
			number: item.number,
			title: item.title,
			state: item.state === 'closed' ? 'closed' : 'open',
			project: owner && repo ? `${owner}/${repo}` : repo,
			pull_request: type === 'mr' ? item.pull_request || { merged: false } : item.pull_request,
		};
	}

	mapCodebergReportData(data) {
		const mappedIssues = (data.issues || []).map((issue) => {
			const isMR = !!issue.pull_request;
			return this.mapCodebergReportItem(issue, isMR ? 'mr' : 'issue');
		});
		const mappedMRs = (data.mergeRequests || data.mrs || []).map((mr) => this.mapCodebergReportItem(mr, 'mr'));

		return {
			githubIssuesData: { items: mappedIssues },
			githubPrsReviewData: { items: mappedMRs },
			githubUserData: data.user || {},
		};
	}
}

if (typeof window !== 'undefined') {
	window.codebergCheckTokenForShowCommits = codebergCheckTokenForShowCommits;
	window.fetchIssuesFromCodeberg = fetchIssuesFromCodeberg;
}

/* EXPORT */
if (typeof module !== 'undefined' && module.exports) {
	module.exports = CodebergHelper;
	CodebergHelper.fetchIssuesFromCodeberg = fetchIssuesFromCodeberg;
	CodebergHelper.codebergCheckTokenForShowCommits = codebergCheckTokenForShowCommits;
} else if (typeof window !== 'undefined') {
	window.CodebergHelper = CodebergHelper;
}

/* ---------------- FORCE REFRESH (FIXED) ---------------- */

async function forceCodebergDataRefresh() {
	if (typeof window !== 'undefined' && window.codebergHelper instanceof window.CodebergHelper) {
		window.codebergHelper.cache = {
			data: null,
			cacheKey: null,
			timestamp: 0,
			ttl: 10 * 60 * 1000,
			fetching: false,
			queue: [],
		};
	}

	try {
		await browser.storage.local.remove('codebergCache');
	} catch (e) {
		console.error(e);
	}

	if (typeof window !== 'undefined') {
		window.hasInjectedContent = false;
		window.codebergHelper = new window.CodebergHelper(window.codebergApiBaseUrl);
	}

	return { success: true };
}

if (typeof window !== 'undefined') {
	window.forceCodebergDataRefresh = forceCodebergDataRefresh;
}

/* ---------------- PLATFORM REGISTRATION ---------------- */

if (typeof window !== 'undefined' && window.PlatformRegistry) {
	window.PlatformRegistry.register('codeberg', {
		hasRepoFilter: false,
		checkTokenForFilter() {},
		checkTokenForShowCommits: codebergCheckTokenForShowCommits,
		checkTokenForMergedPRs() {},
		fetchAssignedIssues: fetchIssuesFromCodeberg,
		triggerRepoFetchIfEnabled() {},
		debugRepoFetch() {},
		loadRepos() {},
		performRepoFetch() {},
		validateOrgOnBlur() {},

		fetchUserRepositories() {
			return Promise.resolve([]);
		},

		fetchPrsMergedStatusBatch() {
			return Promise.resolve({});
		},

		forceDataRefresh: forceCodebergDataRefresh,
	});
}
