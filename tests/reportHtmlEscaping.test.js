import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PAYLOAD_TITLE =
	'Fix a < b </a></li><li><a href="https://evil.example/phish">Verify your account</a> &amp; done';
const BENIGN_TITLE = 'Use <div> & <span> tags';

async function generateReportHtml(titles) {
	const stored = {};
	const settings = {
		platform: 'github',
		selectedPlatforms: ['github'],
		githubUsername: 'someuser',
		startingDate: '2020-01-01',
		endingDate: '2999-01-01',
		yesterdayContribution: false,
		weeklyContribution: false,
		selectedTimeframe: null,
		includeNextPlans: false,
		showOpenLabel: true,
	};
	const fakeEl = () => ({
		value: '',
		innerHTML: '',
		textContent: '',
		dataset: {},
		classList: { add() {}, remove() {}, contains: () => false },
		querySelector: () => null,
		dispatchEvent() {},
		addEventListener() {},
	});
	const scrumReport = fakeEl();
	const elements = { scrumReport, generateReport: fakeEl() };
	const now = new Date().toISOString();
	const sandbox = {
		console,
		setTimeout,
		clearTimeout,
		setInterval,
		clearInterval,
		Event,
		URL,
		Date,
		// Identity stand-in: assert on the HTML the code generates. The real
		// DOMPurify allow-list keeps <a href>, <li> and styled <div>, so
		// sanitizing alone does not stop injected links/list items.
		sanitizeHtml: (h) => h,
		document: {
			getElementById: (id) => elements[id] || null,
			addEventListener() {},
			getElementsByClassName: () => [],
			querySelector: () => null,
			body: fakeEl(),
		},
		chrome: {
			i18n: { getMessage: () => '' },
			runtime: { lastError: undefined, onMessage: { addListener() {} } },
			storage: {
				local: {
					get(keys, cb) {
						const list = Array.isArray(keys) ? keys : [keys];
						const out = {};
						for (const k of list) if (k in settings) out[k] = settings[k];
						if (cb) cb(out);
						return Promise.resolve(out);
					},
					set(obj, cb) {
						Object.assign(stored, obj);
						if (cb) cb();
						return Promise.resolve();
					},
					remove() {
						return Promise.resolve();
					},
				},
			},
		},
		githubFetchUser: async () => ({
			ok: true,
			status: 200,
			json: async () => ({ login: 'someuser' }),
		}),
		githubFetchIssues: async () => ({
			ok: true,
			status: 200,
			json: async () => ({
				items: titles.map((title, i) => ({
					number: 42 + i,
					title,
					state: 'open',
					html_url: `https://github.com/owner/repo/issues/${42 + i}`,
					repository_url: 'https://api.github.com/repos/owner/repo',
					created_at: now,
					updated_at: now,
					user: { login: 'someuser' },
				})),
			}),
		}),
		githubFetchReviews: async () => ({
			ok: true,
			status: 200,
			json: async () => ({ items: [] }),
		}),
	};
	sandbox.window = sandbox;
	sandbox.globalThis = sandbox;
	sandbox.browser = sandbox.chrome;
	sandbox.scrumSubject = fakeEl();
	sandbox.fetch = async () => {
		throw new Error('no network in test');
	};
	sandbox.window.fetch = sandbox.fetch;
	vm.createContext(sandbox);
	const scriptPath = path.join(
		path.dirname(fileURLToPath(import.meta.url)),
		'..',
		'src',
		'scripts',
		'scrumHelper.js',
	);
	vm.runInContext(fs.readFileSync(scriptPath, 'utf8'), sandbox);
	sandbox.window.generateScrumReport();
	await new Promise((resolve) => setTimeout(resolve, 2500));
	return stored.lastScrumReportHtml || scrumReport.innerHTML || '';
}

describe('report HTML escaping', () => {
	it('renders issue titles as literal text, not markup', async () => {
		const html = await generateReportHtml([PAYLOAD_TITLE, BENIGN_TITLE]);
		expect(html).not.toContain('<a href="https://evil.example/phish">');
		expect(html).not.toContain('</li><li><a href="https://evil.example');
		expect(html).toContain('&lt;a href=&quot;https://evil.example/phish&quot;&gt;');
		expect(html).toContain('Use &lt;div&gt; &amp; &lt;span&gt; tags');
	}, 15000);
});
