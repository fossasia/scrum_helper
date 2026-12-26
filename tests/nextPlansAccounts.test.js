import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/scripts/nextPlansHelper.js';

describe('Next Plans account changes', () => {
	let settings;
	let previousRegistry;
	let fetchAssignedIssues;
	beforeEach(async () => {
		localStorage.clear();
		vi.resetModules();
		await import('../src/scripts/nextPlansHelper.js');
		document.body.innerHTML =
			'<input id="includeNextPlans" type="checkbox" checked><div id="assignedIssuesSelector"></div>';
		settings = {
			selectedPlatforms: ['github'],
			platform: 'github',
			githubUsername: 'alice',
			githubToken: 'test-token',
			gitlabUsername: 'alice',
			gitlabToken: 'test-token',
			codebergUsername: 'alice',
			codebergToken: 'test-token',
			codebergApiBaseUrl: 'https://codeberg.org/api/v1',
		};
		vi.spyOn(browser.storage.local, 'get').mockImplementation(async (keys) =>
			Object.fromEntries(keys.filter((key) => key in settings).map((key) => [key, settings[key]])),
		);
		previousRegistry = window.PlatformRegistry;
		fetchAssignedIssues = vi.fn(async (platform, scope) => {
			expect(scope.accounts[platform]).toBeDefined();
			const username = scope.accounts[platform].username;
			if (!username) throw new Error(`${platform} username is required`);
			return [{ id: 1, number: 1, title: username, html_url: 'https://github.com/team/project/issues/1' }];
		});
		window.PlatformRegistry = {
			get: (platform) => ({ fetchAssignedIssues: (scope) => fetchAssignedIssues(platform, scope) }),
		};
	});
	afterEach(() => {
		window.PlatformRegistry = previousRegistry;
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		localStorage.clear();
		document.body.innerHTML = '';
	});

	it.each([
		['github', false],
		['github', true],
		['gitlab', false],
		['gitlab', true],
	])('fetches the new %s account with repository filtering %s', async (platform, filtered) => {
		settings.selectedPlatforms = [platform];
		settings.platform = platform;
		settings.useRepoFilter = filtered;
		settings.useGitlabRepoFilter = filtered;
		settings.selectedRepos = ['team/project'];
		settings.selectedGitlabRepos = ['team/project'];
		await window.loadAssignedIssues();
		settings[`${platform}Username`] = 'bob';
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
		expect(document.querySelector('.issue-checkbox-label').textContent).toContain('bob');
	});

	it('keeps issue selections separate and restores them when returning to an account', async () => {
		await window.loadAssignedIssues();
		const checkbox = document.querySelector('.issue-item-checkbox');
		checkbox.checked = true;
		checkbox.dispatchEvent(new Event('change'));
		expect(await window.getNextPlansForReport()).toHaveLength(1);
		settings.githubUsername = 'bob';
		await window.loadAssignedIssues();
		expect(document.querySelector('.issue-item-checkbox').checked).toBe(false);
		expect(await window.getNextPlansForReport()).toEqual([]);
		settings.githubUsername = 'alice';
		await window.loadAssignedIssues();
		expect(document.querySelector('.issue-item-checkbox').checked).toBe(true);
		expect(await window.getNextPlansForReport()).toHaveLength(1);
	});

	it('does not display the previous account after its username is removed', async () => {
		await window.loadAssignedIssues();
		delete settings.githubUsername;
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
		expect(document.getElementById('assignedIssuesSelector').style.display).toBe('none');
	});

	it('uses the legacy platformUsername when a provider username is absent', async () => {
		delete settings.githubUsername;
		settings.platformUsername = 'alice';
		await window.loadAssignedIssues();
		settings.platformUsername = 'bob';
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
		expect(document.querySelector('.issue-checkbox-label').textContent).toContain('bob');
	});

	it('reuses cached issues for the same account', async () => {
		await window.loadAssignedIssues();
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(1);
	});

	it('treats account-name casing as the same identity', async () => {
		await window.loadAssignedIssues();
		settings.githubUsername = 'ALICE';
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(1);
	});
	it.each([
		['github', 'githubToken'],
		['gitlab', 'gitlabToken'],
		['codeberg', 'codebergToken'],
	])('invalidates cached %s issues and selections when the token changes without storing either token', async (platform, tokenKey) => {
		settings.selectedPlatforms = [platform];
		settings.platform = platform;
		await window.loadAssignedIssues();
		const checkbox = document.querySelector('.issue-item-checkbox');
		checkbox.checked = true;
		checkbox.dispatchEvent(new Event('change'));
		expect(await window.getNextPlansForReport()).toHaveLength(1);

		settings[tokenKey] = 'replacement-token';
		await window.loadAssignedIssues();

		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
		expect(document.querySelector('.issue-item-checkbox').checked).toBe(false);
		expect(await window.getNextPlansForReport()).toEqual([]);
		const cache = localStorage.getItem('nextPlansCache');
		const selections = localStorage.getItem('selectedIssues');
		expect(cache).not.toContain('test-token');
		expect(cache).not.toContain('replacement-token');
		expect(selections).not.toContain('test-token');
		expect(selections).not.toContain('replacement-token');
	});

	it('hides and clears the Codeberg-only picker and drops stale selections when the Codeberg token is cleared', async () => {
		settings.selectedPlatforms = ['codeberg'];
		settings.platform = 'codeberg';
		await window.loadAssignedIssues();

		const selector = document.getElementById('assignedIssuesSelector');
		const checkbox = document.querySelector('.issue-item-checkbox');
		expect(selector.style.display).toBe('block');
		expect(checkbox).not.toBeNull();
		checkbox.checked = true;
		checkbox.dispatchEvent(new Event('change'));
		expect(await window.getNextPlansForReport()).toHaveLength(1);

		settings.codebergToken = '';
		expect(await window.getNextPlansForReport()).toEqual([]);

		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(1);
		expect(selector.style.display).toBe('none');
		expect(selector.classList.contains('hidden')).toBe(true);
		expect(selector.textContent).toBe('');
		expect(document.querySelectorAll('.issue-item-checkbox')).toHaveLength(0);
		expect(await window.getNextPlansForReport()).toEqual([]);
	});

	it('separates equal GitLab usernames on different API servers', async () => {
		settings.platform = 'gitlab';
		settings.selectedPlatforms = ['gitlab'];
		await window.loadAssignedIssues();
		settings.gitlabBaseUrl = 'https://gitlab.example.net/api/v4/';
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
	});

	it('separates equal Codeberg usernames on different API servers', async () => {
		settings.platform = 'codeberg';
		settings.selectedPlatforms = ['codeberg'];
		await window.loadAssignedIssues();
		settings.codebergApiBaseUrl = 'https://git.example.net/api/v1/';
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
	});

	it('ignores an older request that completes after the new account is shown', async () => {
		let resolveOld;
		fetchAssignedIssues.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveOld = resolve;
				}),
		);
		const oldLoad = window.loadAssignedIssues();
		await vi.waitFor(() => expect(fetchAssignedIssues).toHaveBeenCalledTimes(1));
		settings.githubUsername = 'bob';
		await window.loadAssignedIssues();
		resolveOld([{ id: 1, number: 1, title: 'alice', html_url: 'https://github.com/team/project/issues/1' }]);
		await oldLoad;
		expect(document.querySelector('.issue-checkbox-label').textContent).toContain('bob');
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
	});

	it.each(['selectedPlatforms', 'platform'])(
		'reloads a changed %s after a pending provider request',
		async (setting) => {
			let resolveOld;
			if (setting === 'platform') delete settings.selectedPlatforms;
			fetchAssignedIssues.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						resolveOld = resolve;
					}),
			);
			const oldLoad = window.loadAssignedIssues();
			await vi.waitFor(() => expect(fetchAssignedIssues).toHaveBeenCalledTimes(1));
			settings[setting] = setting === 'selectedPlatforms' ? ['gitlab'] : 'gitlab';
			resolveOld([{ id: 1, number: 1, title: 'outdated GitHub issue' }]);
			await oldLoad;
			expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
			expect(fetchAssignedIssues.mock.calls[1][0]).toBe('gitlab');
			expect(document.querySelector('.loading-issues')).toBeNull();
			expect(document.querySelector('.issue-checkbox-label').textContent).not.toContain('outdated');
			expect(localStorage.getItem('nextPlansCache')).not.toContain('outdated');
		},
	);

	it('reloads the active platform when revalidating the old request fails', async () => {
		let resolveOld;
		fetchAssignedIssues.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveOld = resolve;
				}),
		);
		const oldLoad = window.loadAssignedIssues();
		await vi.waitFor(() => expect(fetchAssignedIssues).toHaveBeenCalledTimes(1));
		settings.selectedPlatforms = ['gitlab'];
		browser.storage.local.get.mockRejectedValueOnce(new Error('Transient scope lookup failure'));
		resolveOld([{ id: 1, number: 1, title: 'outdated GitHub issue' }]);
		await oldLoad;
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
		expect(fetchAssignedIssues.mock.calls[1][0]).toBe('gitlab');
		expect(document.querySelector('.loading-issues')).toBeNull();
		expect(document.querySelector('.issue-checkbox-label')).not.toBeNull();
	});

	it('does not restart a superseded failed request after the new platform is shown', async () => {
		let rejectOld;
		fetchAssignedIssues.mockImplementationOnce(
			() =>
				new Promise((resolve, reject) => {
					rejectOld = reject;
				}),
		);
		const oldLoad = window.loadAssignedIssues();
		await vi.waitFor(() => expect(fetchAssignedIssues).toHaveBeenCalledTimes(1));
		settings.selectedPlatforms = ['gitlab'];
		await window.loadAssignedIssues();
		rejectOld(new Error('Old provider unavailable'));
		await oldLoad;
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
		expect(document.querySelector('.loading-issues')).toBeNull();
		expect(document.querySelector('.issue-checkbox-label')).not.toBeNull();
	});

	it('supports selections within the page when Web Crypto is unavailable', async () => {
		vi.stubGlobal('crypto', {});
		settings.githubToken = 'without-crypto-token';
		await window.loadAssignedIssues();
		const checkbox = document.querySelector('.issue-item-checkbox');
		checkbox.checked = true;
		checkbox.dispatchEvent(new Event('change'));
		expect(await window.getNextPlansForReport()).toHaveLength(1);
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(1);
		settings.githubToken = 'another-without-crypto-token';
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
		expect(await window.getNextPlansForReport()).toEqual([]);
		expect(localStorage.getItem('nextPlansCache')).not.toContain('without-crypto-token');
	});

	it('keeps distinct page namespaces when cryptographic digest fails', async () => {
		vi.stubGlobal('crypto', { subtle: { digest: vi.fn().mockRejectedValue(new Error('Digest unavailable')) } });
		settings.githubToken = 'failed-digest-token';
		await window.loadAssignedIssues();
		settings.githubToken = 'other-failed-digest-token';
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(2);
		expect(localStorage.getItem('nextPlansCache')).not.toContain('failed-digest-token');
	});
	it('prunes expired namespaces and bounds persistent issue caches', async () => {
		const cache = { expired: { timestamp: Date.now() - 3600000, issues: [] } };
		for (let index = 0; index < 25; index++) cache[`scope-${index}`] = { timestamp: Date.now() - index, issues: [] };
		localStorage.setItem('nextPlansCache', JSON.stringify(cache));
		await window.loadAssignedIssues();
		const saved = JSON.parse(localStorage.getItem('nextPlansCache'));
		expect(saved.expired).toBeUndefined();
		expect(Object.keys(saved).length).toBeLessThanOrEqual(20);
		expect(document.querySelector('.issue-checkbox-label').textContent).toContain('alice');
	});

	it('still displays and reports selected issues when persistence hits quota', async () => {
		vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
			throw new DOMException('Storage full', 'QuotaExceededError');
		});
		await window.loadAssignedIssues();
		expect(document.querySelector('.issue-checkbox-label').textContent).toContain('alice');
		const checkbox = document.querySelector('.issue-item-checkbox');
		checkbox.checked = true;
		checkbox.dispatchEvent(new Event('change'));
		expect(await window.getNextPlansForReport()).toHaveLength(1);
	});

	it('does not replace current issues when an older account revalidation fails', async () => {
		let resolveOld;
		fetchAssignedIssues.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveOld = resolve;
				}),
		);
		const oldLoad = window.loadAssignedIssues();
		await vi.waitFor(() => expect(fetchAssignedIssues).toHaveBeenCalledTimes(1));
		settings.githubUsername = 'bob';
		await window.loadAssignedIssues();
		browser.storage.local.get.mockRejectedValueOnce(new Error('Old account lookup failed'));
		resolveOld([{ id: 1, number: 1, title: 'alice' }]);
		await oldLoad;
		expect(document.querySelector('.issue-checkbox-label').textContent).toContain('bob');
	});

	it.each(['github', 'gitlab', 'codeberg'])('uses captured %s query settings in the real helper', async (platform) => {
		const helpers = {};
		window.PlatformRegistry.register = (name, helper) => {
			helpers[name] = helper;
		};
		await import('../src/scripts/githubHelper.js');
		await import('../src/scripts/gitlabHelper.js');
		await import('../src/scripts/codebergHelper.js');
		settings[`${platform}Username`] = 'bob';
		settings[`${platform}Token`] = 'new-token';
		settings.gitlabBaseUrl = 'https://new.example.net/api/v4';
		settings.codebergApiBaseUrl = 'https://new.example.net/api/v1';
		const account = {
			username: 'alice',
			token: 'captured-token',
			apiBaseUrl: platform === 'codeberg' ? 'https://old.example.net/api/v1' : 'https://old.example.net/api/v4',
		};
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({ ok: true, json: async () => (platform === 'github' ? { items: [] } : []) })),
		);
		await helpers[platform].fetchAssignedIssues({ type: 'all', repos: [], accounts: { [platform]: account } });
		const [url, options] = fetch.mock.calls[0];
		const query = new URL(url).searchParams;
		if (platform === 'github') {
			expect(query.get('q')).toContain('assignee:alice');
			expect(options.headers.Authorization).toBe('token captured-token');
		} else if (platform === 'gitlab') {
			expect(url).toContain('https://old.example.net/api/v4/issues');
			expect(query.get('assignee_username')).toBe('alice');
			expect(options.headers['PRIVATE-TOKEN']).toBe('captured-token');
		} else {
			expect(url).toContain('https://old.example.net/api/v1/repos/issues/search');
			expect(options.headers.Authorization).toBe('token captured-token');
		}
	});
	it.each(['github', 'gitlab', 'codeberg'])('uses saved %s settings when called without a scope', async (platform) => {
		const helpers = {};
		window.PlatformRegistry.register = (name, helper) => {
			helpers[name] = helper;
		};
		await import(`../src/scripts/${platform}Helper.js`);
		settings.gitlabBaseUrl = 'https://gitlab.example.net/api/v4';
		settings.codebergApiBaseUrl = 'https://codeberg.example.net/api/v1';
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({ ok: true, json: async () => (platform === 'github' ? { items: [] } : []) })),
		);

		expect(await helpers[platform].fetchAssignedIssues()).toEqual([]);

		const [url, options] = fetch.mock.calls[0];
		const query = new URL(url).searchParams;
		if (platform === 'github') {
			expect(query.get('q')).toContain('assignee:alice');
			expect(options.headers.Authorization).toBe('token test-token');
		} else if (platform === 'gitlab') {
			expect(url).toContain('https://gitlab.example.net/api/v4/issues');
			expect(query.get('assignee_username')).toBe('alice');
			expect(options.headers['PRIVATE-TOKEN']).toBe('test-token');
		} else {
			expect(url).toContain('https://codeberg.example.net/api/v1/repos/issues/search');
			expect(options.headers.Authorization).toBe('token test-token');
		}
	});

	it('does not reuse a partial provider result but can report its selected issues', async () => {
		settings.selectedPlatforms = ['github', 'gitlab'];
		fetchAssignedIssues.mockImplementation(async (platform, scope) => {
			if (platform === 'gitlab') throw new Error('GitLab unavailable');
			return [{ id: 1, number: 1, title: scope.accounts.github.username }];
		});
		await window.loadAssignedIssues();
		const checkbox = document.querySelector('.issue-item-checkbox');
		checkbox.checked = true;
		checkbox.dispatchEvent(new Event('change'));
		expect(await window.getNextPlansForReport()).toHaveLength(1);
		await window.loadAssignedIssues();
		expect(fetchAssignedIssues).toHaveBeenCalledTimes(4);
	});

	it('keeps GitHub selections intact when only the Codeberg token is replaced or cleared', async () => {
		settings.selectedPlatforms = ['github', 'codeberg'];
		fetchAssignedIssues.mockImplementation(async (platform) => [
			{
				id: platform === 'github' ? 1 : 2,
				number: platform === 'github' ? 1 : 2,
				platform,
				title: `${platform} issue`,
				repository: 'team/project',
			},
		]);

		await window.loadAssignedIssues();
		const checkboxes = Array.from(document.querySelectorAll('.issue-item-checkbox'));
		expect(checkboxes).toHaveLength(2);
		for (const cb of checkboxes) {
			cb.checked = true;
		}
		checkboxes[0].dispatchEvent(new Event('change'));
		expect(await window.getNextPlansForReport()).toHaveLength(2);

		settings.codebergToken = 'replacement-codeberg-token';
		await window.loadAssignedIssues();
		const ghAfterReplace = document.querySelector('.issue-item-checkbox[data-issue-id="github:1"]');
		const cbAfterReplace = document.querySelector('.issue-item-checkbox[data-issue-id="codeberg:2"]');
		expect(ghAfterReplace.checked).toBe(true);
		expect(cbAfterReplace.checked).toBe(false);
		expect((await window.getNextPlansForReport()).map((issue) => issue.platform)).toEqual(['github']);

		settings.codebergToken = '';
		await window.loadAssignedIssues();
		const ghAfterClear = document.querySelector('.issue-item-checkbox[data-issue-id="github:1"]');
		expect(ghAfterClear.checked).toBe(true);
		expect((await window.getNextPlansForReport()).map((issue) => issue.platform)).toEqual(['github']);
	});

	it('does not resurrect pruned selections when a replaced or cleared token is restored', async () => {
		settings.selectedPlatforms = ['codeberg'];
		settings.platform = 'codeberg';
		await window.loadAssignedIssues();
		const checkbox = document.querySelector('.issue-item-checkbox');
		checkbox.checked = true;
		checkbox.dispatchEvent(new Event('change'));
		expect(await window.getNextPlansForReport()).toHaveLength(1);

		settings.codebergToken = 'replacement-token';
		await window.loadAssignedIssues();
		expect(document.querySelector('.issue-item-checkbox').checked).toBe(false);

		settings.codebergToken = 'test-token';
		await window.loadAssignedIssues();
		expect(document.querySelector('.issue-item-checkbox').checked).toBe(false);
		expect(await window.getNextPlansForReport()).toEqual([]);

		// Re-select and then clear token; restoring the token must not resurrect it.
		document.querySelector('.issue-item-checkbox').checked = true;
		document.querySelector('.issue-item-checkbox').dispatchEvent(new Event('change'));
		expect(await window.getNextPlansForReport()).toHaveLength(1);

		settings.codebergToken = '';
		expect(await window.getNextPlansForReport()).toEqual([]);

		settings.codebergToken = 'test-token';
		await window.loadAssignedIssues();
		expect(document.querySelector('.issue-item-checkbox').checked).toBe(false);
		expect(await window.getNextPlansForReport()).toEqual([]);
	});
});
