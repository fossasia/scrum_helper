import fs from 'node:fs';
import path from 'node:path';
import { parseAst } from 'vite';
import { describe, expect, it } from 'vitest';

const POPUP_TRANSLATION_ATTRIBUTES = ['data-i18n', 'data-i18n-title', 'data-i18n-placeholder'];
const NON_TRANSLATION_LITERAL_VALUES = new Set(['true', 'false', 'null', 'undefined', 'none', 'auto']);
const DATASET_TRANSLATION_ATTRIBUTES = {
	i18n: 'data-i18n',
	i18nTitle: 'data-i18n-title',
	i18nPlaceholder: 'data-i18n-placeholder',
};

function isPotentialTranslationKey(value) {
	return (
		typeof value === 'string' &&
		/^[A-Za-z][A-Za-z0-9_]*$/.test(value) &&
		!NON_TRANSLATION_LITERAL_VALUES.has(value)
	);
}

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

function getMemberPropertyName(memberExpression) {
	if (!memberExpression || memberExpression.type !== 'MemberExpression') {
		return null;
	}
	if (memberExpression.computed) {
		return getStaticStringValue(memberExpression.property);
	}
	return memberExpression.property?.type === 'Identifier' ? memberExpression.property.name : null;
}

function resolveSetAttributeTargets(node, allowedAttributes, valueNode) {
	const valueString = getStaticStringValue(valueNode);
	const shouldFlagUnresolvedAttribute = isPotentialTranslationKey(valueString);

	const collect = (expr) => {
		if (!expr) {
			return shouldFlagUnresolvedAttribute ? [null] : [];
		}
		if (expr.type === 'ConditionalExpression') {
			return [...collect(expr.consequent), ...collect(expr.alternate)];
		}
		const staticValue = getStaticStringValue(expr);
		if (staticValue !== null) {
			return allowedAttributes.has(staticValue) ? [staticValue] : [];
		}
		return shouldFlagUnresolvedAttribute ? [null] : [];
	};
	return [...new Set(collect(node))];
}

function resolveDatasetAttributes(propertyNode, computed, allowedAttributes) {
	const mapProperty = (name) => {
		if (!name || !Object.hasOwn(DATASET_TRANSLATION_ATTRIBUTES, name)) {
			return [];
		}
		const mapped = DATASET_TRANSLATION_ATTRIBUTES[name];
		return allowedAttributes.has(mapped) ? [mapped] : [];
	};

	if (!computed) {
		return propertyNode?.type === 'Identifier' ? mapProperty(propertyNode.name) : [];
	}

	const collectComputed = (expr) => {
		if (!expr) {
			return [];
		}
		if (expr.type === 'ConditionalExpression') {
			return [...collectComputed(expr.consequent), ...collectComputed(expr.alternate)];
		}
		return mapProperty(getStaticStringValue(expr));
	};
	return [...new Set(collectComputed(propertyNode))];
}

function extractSetAttributeReferences(node, allowedAttributes) {
	if (node.type !== 'CallExpression' || getMemberPropertyName(node.callee) !== 'setAttribute') {
		return [];
	}
	if (node.arguments.length < 2) {
		return [];
	}
	const attributes = resolveSetAttributeTargets(node.arguments[0], allowedAttributes, node.arguments[1]);
	if (attributes.length === 0) {
		return [];
	}
	const key = getStaticStringValue(node.arguments[1]);
	return attributes.map((attribute) => ({ attribute, key }));
}

function extractDatasetAssignmentReferences(node, allowedAttributes) {
	if (
		node.type !== 'AssignmentExpression' ||
		node.operator !== '=' ||
		node.left?.type !== 'MemberExpression' ||
		getMemberPropertyName(node.left.object) !== 'dataset'
	) {
		return [];
	}
	const attributes = resolveDatasetAttributes(node.left.property, node.left.computed, allowedAttributes);
	if (attributes.length === 0) {
		return [];
	}
	const key = getStaticStringValue(node.right);
	return attributes.map((attribute) => ({ attribute, key }));
}

function extractRuntimeTranslationReferences(scriptSource, attributes = POPUP_TRANSLATION_ATTRIBUTES) {
	const allowedAttributes = new Set(attributes);
	const ast = parseAst(scriptSource);
	const references = [];

	walkAst(ast, (node) => {
		references.push(
			...extractSetAttributeReferences(node, allowedAttributes),
			...extractDatasetAssignmentReferences(node, allowedAttributes),
		);
	});

	return references;
}

function findInvalidTranslationReferences(references, messages) {
	return references.filter(
		({ attribute, key }) =>
			typeof attribute !== 'string' || typeof key !== 'string' || !key.trim() || !Object.hasOwn(messages, key),
	);
}

function formatInvalidTranslationMessage(invalidReferences) {
	return invalidReferences
		.map(({ attribute, key }) => {
			if (typeof attribute !== 'string') {
				return typeof key === 'string'
					? `setAttribute uses an unresolved dynamic attribute name (key: "${key}")`
					: 'setAttribute uses an unresolved dynamic attribute name';
			}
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

		it('flags unresolved dynamic attribute names without flagging unrelated static attributes', () => {
			const script = `
				el.setAttribute(attrName, 'missingKey');
				el.setAttribute(attrName, 'appName');
				el.setAttribute('role', 'img');
				el.setAttribute('aria-label', 'notATranslationKey');
			`;
			const references = extractRuntimeTranslationReferences(script);
			const invalidReferences = findInvalidTranslationReferences(references, enMessages);

			expect(references).toEqual([
				{ attribute: null, key: 'missingKey' },
				{ attribute: null, key: 'appName' },
			]);
			expect(invalidReferences).toEqual([
				{ attribute: null, key: 'missingKey' },
				{ attribute: null, key: 'appName' },
			]);
			expect(formatInvalidTranslationMessage(invalidReferences)).toBe(
				[
					'setAttribute uses an unresolved dynamic attribute name (key: "missingKey")',
					'setAttribute uses an unresolved dynamic attribute name (key: "appName")',
				].join('\n'),
			);
		});

		it('ignores generic dynamic setAttribute helpers and unrelated dynamic values', () => {
			const script = `
				function setAttr(el, name, value) {
					el.setAttribute(name, value);
				}
				setAttr(el, 'role', 'button');
				el.setAttribute(attrName, 42);
				el.setAttribute(attrName, true);
				el.setAttribute(attrName, prefix + suffix);
				el.setAttribute(attrName, \`value-\${idx}\`);
				el.setAttribute(attrName, 'true');
				el.setAttribute(attrName, '0');
				el.setAttribute(attrName, '100%');
				el.setAttribute(attrName, 'hello world');
				el.setAttribute(attrName, '');
			`;
			const references = extractRuntimeTranslationReferences(script);
			expect(references).toEqual([]);
			expect(findInvalidTranslationReferences(references, enMessages)).toEqual([]);
		});

		it('inspects conditional ternary attribute names and validates supported branches', () => {
			const script = `
				el.setAttribute(isGitLab ? 'data-i18n' : 'data-i18n-title', 'missingKey');
				el.setAttribute(isGitLab ? 'data-i18n-placeholder' : 'aria-label', 'missingPlaceholderKey');
				el.setAttribute(isGitLab ? dynamicAttr : 'data-i18n', 'missingKey');
				el.setAttribute(isGitLab ? 'role' : 'tabindex', '0');
			`;
			const references = extractRuntimeTranslationReferences(script);
			const invalidReferences = findInvalidTranslationReferences(references, enMessages);

			expect(references).toEqual([
				{ attribute: 'data-i18n', key: 'missingKey' },
				{ attribute: 'data-i18n-title', key: 'missingKey' },
				{ attribute: 'data-i18n-placeholder', key: 'missingPlaceholderKey' },
				{ attribute: null, key: 'missingKey' },
				{ attribute: 'data-i18n', key: 'missingKey' },
			]);
			expect(invalidReferences).toEqual(references);
		});

		it('extracts and flags missing keys from static dataset assignments', () => {
			const script = `
				el.dataset.i18n = 'missingKey';
				el.dataset.i18nTitle = 'missingTitleKey';
				el.dataset.i18nPlaceholder = 'missingPlaceholderKey';
				el.dataset.wasChecked = 'true';
			`;
			const references = extractRuntimeTranslationReferences(script);
			const invalidReferences = findInvalidTranslationReferences(references, enMessages);

			expect(references).toEqual([
				{ attribute: 'data-i18n', key: 'missingKey' },
				{ attribute: 'data-i18n-title', key: 'missingTitleKey' },
				{ attribute: 'data-i18n-placeholder', key: 'missingPlaceholderKey' },
			]);
			expect(invalidReferences).toEqual(references);
			expect(formatInvalidTranslationMessage(invalidReferences)).toBe(
				[
					'data-i18n="missingKey" is missing from en/messages.json',
					'data-i18n-title="missingTitleKey" is missing from en/messages.json',
					'data-i18n-placeholder="missingPlaceholderKey" is missing from en/messages.json',
				].join('\n'),
			);
		});

		it('extracts and validates computed dataset property assignments', () => {
			const script = `
				el.dataset['i18n'] = 'missingKey';
				el.dataset['i18nTitle'] = 'missingTitleKey';
				el.dataset[\`i18nPlaceholder\`] = 'missingPlaceholderKey';
			`;
			const references = extractRuntimeTranslationReferences(script);
			const invalidReferences = findInvalidTranslationReferences(references, enMessages);

			expect(references).toEqual([
				{ attribute: 'data-i18n', key: 'missingKey' },
				{ attribute: 'data-i18n-title', key: 'missingTitleKey' },
				{ attribute: 'data-i18n-placeholder', key: 'missingPlaceholderKey' },
			]);
			expect(invalidReferences).toEqual(references);
		});

		it('accepts valid dataset translation references while ignoring reads', () => {
			const script = `
				const current = el.dataset.i18n;
				el.dataset.i18n = 'appName';
				el.dataset['i18nTitle'] = 'showCommitsToolti\\u0070';
				el.dataset.i18nPlaceholder = 'selectPlatformPlaceholder';
			`;
			const references = extractRuntimeTranslationReferences(script);
			expect(references).toEqual([
				{ attribute: 'data-i18n', key: 'appName' },
				{ attribute: 'data-i18n-title', key: 'showCommitsTooltip' },
				{ attribute: 'data-i18n-placeholder', key: 'selectPlatformPlaceholder' },
			]);
			expect(findInvalidTranslationReferences(references, enMessages)).toEqual([]);
		});

		it('handles mixed static and dynamic runtime references together', () => {
			const script = `
				el.setAttribute('data-i18n', 'appName');
				el.dataset.i18nTitle = 'homeTitle';
				el.setAttribute(attrName, 'appName');
				el.setAttribute(isGitLab ? 'data-i18n' : 'data-i18n-title', 'appName');
				el.dataset['i18nPlaceholder'] = dynamicPlaceholderKey;
			`;
			const references = extractRuntimeTranslationReferences(script);
			const invalidReferences = findInvalidTranslationReferences(references, enMessages);

			expect(references).toEqual([
				{ attribute: 'data-i18n', key: 'appName' },
				{ attribute: 'data-i18n-title', key: 'homeTitle' },
				{ attribute: null, key: 'appName' },
				{ attribute: 'data-i18n', key: 'appName' },
				{ attribute: 'data-i18n-title', key: 'appName' },
				{ attribute: 'data-i18n-placeholder', key: null },
			]);
			expect(invalidReferences).toEqual([
				{ attribute: null, key: 'appName' },
				{ attribute: 'data-i18n-placeholder', key: null },
			]);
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
