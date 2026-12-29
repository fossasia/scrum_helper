import fs from 'node:fs';
import path from 'node:path';
import { parseAst } from 'vite';
import { describe, expect, it } from 'vitest';

const POPUP_TRANSLATION_ATTRIBUTES = ['data-i18n', 'data-i18n-title', 'data-i18n-placeholder'];

function getStaticStringValue(node) {
	if (!node) {
		return null;
	}
	if (node.type === 'Literal' && typeof node.value === 'string') {
		return node.value;
	}
	if (node.type === 'TemplateLiteral' && node.expressions.length === 0 && node.quasis.length === 1) {
		const cooked = node.quasis[0]?.value?.cooked;
		return typeof cooked === 'string' ? cooked : null;
	}
	return null;
}

function walkAst(node, visitor) {
	if (!node || typeof node !== 'object') {
		return;
	}
	visitor(node);
	for (const value of Object.values(node)) {
		if (Array.isArray(value)) {
			for (const item of value) {
				if (item && typeof item === 'object' && typeof item.type === 'string') {
					walkAst(item, visitor);
				}
			}
		} else if (value && typeof value === 'object' && typeof value.type === 'string') {
			walkAst(value, visitor);
		}
	}
}

function extractHtmlTranslationReferences(html, attributes = POPUP_TRANSLATION_ATTRIBUTES) {
	const document = new DOMParser().parseFromString(html, 'text/html');
	return attributes.flatMap((attribute) =>
		[...document.querySelectorAll(`[${attribute}]`)].map((element) => ({
			attribute,
			key: element.getAttribute(attribute) ?? '',
		})),
	);
}

function extractRuntimeTranslationReferences(scriptSource, attributes = POPUP_TRANSLATION_ATTRIBUTES) {
	const allowedAttributes = new Set(attributes);
	const ast = parseAst(scriptSource);
	const references = [];

	walkAst(ast, (node) => {
		if (node.type !== 'CallExpression' || node.callee?.type !== 'MemberExpression') {
			return;
		}
		const methodName = node.callee.computed
			? getStaticStringValue(node.callee.property)
			: node.callee.property?.type === 'Identifier'
				? node.callee.property.name
				: null;
		if (methodName !== 'setAttribute' || node.arguments.length < 2) {
			return;
		}
		const attribute = getStaticStringValue(node.arguments[0]);
		if (!attribute || !allowedAttributes.has(attribute)) {
			return;
		}
		const key = getStaticStringValue(node.arguments[1]);
		references.push({ attribute, key });
	});

	return references;
}

function findInvalidTranslationReferences(references, messages) {
	return references.filter(({ key }) => typeof key !== 'string' || !key.trim() || !Object.hasOwn(messages, key));
}

function formatInvalidTranslationMessage(invalidReferences) {
	return invalidReferences
		.map(({ attribute, key }) => {
			if (typeof key !== 'string') {
				return `${attribute} uses a non-static runtime translation key`;
			}
			return key.trim()
				? `${attribute}="${key}" is missing from en/messages.json`
				: `${attribute} has an empty translation key`;
		})
		.join('\n');
}

describe('i18n Localization Integrity', () => {
	const localesDir = path.resolve(__dirname, '../src/_locales');
	const enPath = path.join(localesDir, 'en', 'messages.json');
	const enMessages = JSON.parse(fs.readFileSync(enPath, 'utf8'));
	const enKeys = Object.keys(enMessages);
	const popupPath = path.resolve(__dirname, '../src/popup.html');
	const popupHtml = fs.readFileSync(popupPath, 'utf8');
	const popupScriptPath = path.resolve(__dirname, '../src/scripts/popup.js');
	const popupScript = fs.readFileSync(popupScriptPath, 'utf8');

	const availableLocales = fs
		.readdirSync(localesDir)
		.filter((dir) => fs.statSync(path.join(localesDir, dir)).isDirectory() && dir !== 'en');

	it('English locale contains valid message definitions', () => {
		expect(enKeys.length).toBeGreaterThan(0);
		for (const key of enKeys) {
			expect(enMessages[key]).toHaveProperty('message');
			expect(typeof enMessages[key].message).toBe('string');
			expect(enMessages[key].message.trim().length).toBeGreaterThan(0);
		}
	});

	it('popup translation attributes reference keys in the English locale', () => {
		const htmlReferences = extractHtmlTranslationReferences(popupHtml);
		for (const attribute of POPUP_TRANSLATION_ATTRIBUTES) {
			expect(
				htmlReferences.filter((reference) => reference.attribute === attribute),
				`popup.html should contain at least one ${attribute} reference`,
			).not.toHaveLength(0);
		}
		const runtimeReferences = extractRuntimeTranslationReferences(popupScript);
		expect(runtimeReferences.length).toBeGreaterThan(0);

		const invalidReferences = findInvalidTranslationReferences([...htmlReferences, ...runtimeReferences], enMessages);
		expect(invalidReferences, formatInvalidTranslationMessage(invalidReferences)).toEqual([]);
	});

	describe('Popup translation reference extraction & validation', () => {
		it('decodes escaped JavaScript string literals such as Unicode escapes before validation', () => {
			const script = `
				el.setAttribute('data-i18n', 'showCommitsToolti\\u0070',);
				el.setAttribute('data-i18n-title', 'missingKe\\u0079');
			`;
			const references = extractRuntimeTranslationReferences(script);
			expect(references).toEqual([
				{ attribute: 'data-i18n', key: 'showCommitsTooltip' },
				{ attribute: 'data-i18n-title', key: 'missingKey' },
			]);

			const invalidReferences = findInvalidTranslationReferences(references, enMessages);
			expect(invalidReferences).toEqual([{ attribute: 'data-i18n-title', key: 'missingKey' }]);
		});

		it('ignores commented-out setAttribute calls while keeping executable ones', () => {
			const script = `
				// el.setAttribute('data-i18n', 'missingCommentedKey',);
				/*
					el.setAttribute('data-i18n-title', 'missingBlockCommentKey');
					el.setAttribute('data-i18n-placeholder', 'missingBlockPlaceholderKey');
				*/
				const note = "el.setAttribute('data-i18n', 'missingStringExample')";
				el.setAttribute('data-i18n', 'appName');
			`;
			const references = extractRuntimeTranslationReferences(script);
			expect(references).toEqual([{ attribute: 'data-i18n', key: 'appName' }]);
			expect(findInvalidTranslationReferences(references, enMessages)).toEqual([]);
		});

		it('flags missing runtime translation keys across all supported attributes', () => {
			const script = `
				el.setAttribute('data-i18n', 'missingRuntimeKey',);
				el?.setAttribute('data-i18n-title', 'missingRuntimeTitleKey');
				el['setAttribute']('data-i18n-placeholder', \`missingRuntimePlaceholderKey\`);
			`;
			const references = extractRuntimeTranslationReferences(script);
			const invalidReferences = findInvalidTranslationReferences(references, enMessages);

			expect(invalidReferences).toEqual([
				{ attribute: 'data-i18n', key: 'missingRuntimeKey' },
				{ attribute: 'data-i18n-title', key: 'missingRuntimeTitleKey' },
				{ attribute: 'data-i18n-placeholder', key: 'missingRuntimePlaceholderKey' },
			]);
			expect(formatInvalidTranslationMessage(invalidReferences)).toBe(
				[
					'data-i18n="missingRuntimeKey" is missing from en/messages.json',
					'data-i18n-title="missingRuntimeTitleKey" is missing from en/messages.json',
					'data-i18n-placeholder="missingRuntimePlaceholderKey" is missing from en/messages.json',
				].join('\n'),
			);
		});

		it('automatically extracts and validates newly added runtime translation references', () => {
			const updatedScript = `${popupScript}\nnewlyAddedEl.setAttribute('data-i18n-title', 'newlyAddedMissingKey');`;
			const references = extractRuntimeTranslationReferences(updatedScript);
			const invalidReferences = findInvalidTranslationReferences(references, enMessages);

			expect(invalidReferences).toEqual([{ attribute: 'data-i18n-title', key: 'newlyAddedMissingKey' }]);
		});

		it('flags non-static runtime translation keys instead of silently skipping them', () => {
			const script = `
				el.setAttribute('data-i18n', isGitLab ? 'missingGitLabKey' : 'missingGithubKey');
				el.setAttribute('data-i18n-title', keyVariable);
				el.setAttribute('data-i18n', 'appName');
			`;
			const references = extractRuntimeTranslationReferences(script);
			const invalidReferences = findInvalidTranslationReferences(references, enMessages);

			expect(references).toEqual([
				{ attribute: 'data-i18n', key: null },
				{ attribute: 'data-i18n-title', key: null },
				{ attribute: 'data-i18n', key: 'appName' },
			]);
			expect(invalidReferences).toEqual([
				{ attribute: 'data-i18n', key: null },
				{ attribute: 'data-i18n-title', key: null },
			]);
			expect(formatInvalidTranslationMessage(invalidReferences)).toBe(
				[
					'data-i18n uses a non-static runtime translation key',
					'data-i18n-title uses a non-static runtime translation key',
				].join('\n'),
			);
		});

		it('flags empty translation references in both HTML and runtime JS', () => {
			const html = `
				<span data-i18n=""></span>
				<button data-i18n-title></button>
				<input data-i18n-placeholder="   " />
			`;
			const script = `
				el.setAttribute('data-i18n', '');
				el.setAttribute('data-i18n-title', '   ');
			`;
			const references = [
				...extractHtmlTranslationReferences(html),
				...extractRuntimeTranslationReferences(script),
			];
			const invalidReferences = findInvalidTranslationReferences(references, enMessages);

			expect(invalidReferences).toEqual([
				{ attribute: 'data-i18n', key: '' },
				{ attribute: 'data-i18n-title', key: '' },
				{ attribute: 'data-i18n-placeholder', key: '   ' },
				{ attribute: 'data-i18n', key: '' },
				{ attribute: 'data-i18n-title', key: '   ' },
			]);
			expect(formatInvalidTranslationMessage(invalidReferences)).toContain('data-i18n has an empty translation key');
		});

		it('captures unquoted and mixed-quote HTML attribute values completely', () => {
			const html = `
				<p data-i18n=missingUnquotedKey></p>
				<p data-i18n="homeTitle'missing"></p>
				<input data-i18n-placeholder=missingUnquotedPlaceholder />
				<span data-i18n-title=missingUnquotedTitle></span>
			`;
			const references = extractHtmlTranslationReferences(html);
			const invalidReferences = findInvalidTranslationReferences(references, enMessages);

			expect(invalidReferences).toEqual([
				{ attribute: 'data-i18n', key: 'missingUnquotedKey' },
				{ attribute: 'data-i18n', key: "homeTitle'missing" },
				{ attribute: 'data-i18n-title', key: 'missingUnquotedTitle' },
				{ attribute: 'data-i18n-placeholder', key: 'missingUnquotedPlaceholder' },
			]);
		});
	});

	for (const locale of availableLocales) {
		describe(`Locale [${locale}]`, () => {
			const localePath = path.join(localesDir, locale, 'messages.json');

			it('parses as valid JSON', () => {
				expect(fs.existsSync(localePath)).toBe(true);
				const content = fs.readFileSync(localePath, 'utf8');
				expect(() => JSON.parse(content)).not.toThrow();
			});

			it('contains all message keys present in en/messages.json', () => {
				const localeMessages = JSON.parse(fs.readFileSync(localePath, 'utf8'));
				const localeKeys = Object.keys(localeMessages);
				const missingKeys = enKeys.filter((key) => !localeKeys.includes(key));

				expect(missingKeys).toEqual([]);
			});

			it('has non-empty message strings for all keys', () => {
				const localeMessages = JSON.parse(fs.readFileSync(localePath, 'utf8'));
				for (const key of enKeys) {
					if (localeMessages[key]) {
						expect(typeof localeMessages[key].message).toBe('string');
						expect(localeMessages[key].message.trim().length).toBeGreaterThan(0);
					}
				}
			});

			it('matches required placeholders from English source', () => {
				const localeMessages = JSON.parse(fs.readFileSync(localePath, 'utf8'));
				for (const key of enKeys) {
					const enMsg = enMessages[key].message;
					const locMsg = localeMessages[key]?.message;

					if (!locMsg) continue;

					// Match $1, $2, etc. placeholders
					const enPlaceholders = (enMsg.match(/\$[1-9]/g) || []).sort();
					const locPlaceholders = (locMsg.match(/\$[1-9]/g) || []).sort();

					expect(
						locPlaceholders,
						`Placeholder mismatch in key "${key}" for locale "${locale}"`
					).toEqual(enPlaceholders);
				}
			});
		});
	}
});
