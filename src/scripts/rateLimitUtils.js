(function (root) {
	function getHeaderValue(headers, headerName) {
		if (!headers || !headerName) return null;
		const target = headerName.toLowerCase();

		if (typeof headers.get === 'function') {
			const val = headers.get(headerName) ?? headers.get(target);
			if (val !== null && val !== undefined) {
				const trimmed = String(val).trim();
				return trimmed || null;
			}
			return null;
		}

		if (typeof headers === 'object') {
			for (const key of Object.keys(headers)) {
				if (key.toLowerCase() === target) {
					const val = headers[key];
					if (val !== null && val !== undefined) {
						const trimmed = String(val).trim();
						return trimmed || null;
					}
				}
			}
		}

		return null;
	}

	function parseRetryAfter(retryAfterRaw, nowMs) {
		if (retryAfterRaw === null) return null;
		if (/^\d+(\.\d+)?$/.test(retryAfterRaw)) {
			const delaySeconds = Number(retryAfterRaw);
			if (Number.isFinite(delaySeconds) && delaySeconds >= 0) {
				return Math.ceil(nowMs / 1000) + Math.ceil(delaySeconds);
			}
			return null;
		}
		const httpDatePattern =
			/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;

		if (!httpDatePattern.test(retryAfterRaw)) return null;

		const parsedDate = Date.parse(retryAfterRaw);
		if (Number.isFinite(parsedDate) && parsedDate > 0) {
			return Math.floor(parsedDate / 1000);
		}
		return null;
	}

	function extractRateLimitReset(res, nowMs = Date.now()) {
		if (!res || !res.headers) return null;

		const remaining =
			getHeaderValue(res.headers, 'x-ratelimit-remaining') ?? getHeaderValue(res.headers, 'ratelimit-remaining');
		const retryAfterRaw = getHeaderValue(res.headers, 'retry-after');
		const isSecondaryLimit = retryAfterRaw !== null && remaining !== null && remaining !== '0';
		if (isSecondaryLimit) {
			const retryTs = parseRetryAfter(retryAfterRaw, nowMs);
			if (retryTs !== null) return retryTs;
		}

		const resetRaw = getHeaderValue(res.headers, 'x-ratelimit-reset') ?? getHeaderValue(res.headers, 'ratelimit-reset');
		if (resetRaw !== null) {
			const parsed = Number(resetRaw);
			if (Number.isFinite(parsed) && parsed > 0) {
				return parsed > 1e12 ? Math.floor(parsed / 1000) : Math.floor(parsed);
			}
		}

		return parseRetryAfter(retryAfterRaw, nowMs);
	}

	function isRateLimitResponse(res) {
		if (!res || res.ok) return false;
		if (res.status === 429) return true;
		if (res.status === 403) {
			const remaining =
				getHeaderValue(res.headers, 'x-ratelimit-remaining') ?? getHeaderValue(res.headers, 'ratelimit-remaining');
			if (remaining === '0') return true;
			const retryAfter = getHeaderValue(res.headers, 'retry-after');
			const githubRemaining = getHeaderValue(res.headers, 'x-ratelimit-remaining');

			if (
				githubRemaining !== null &&
				/^\d+$/.test(githubRemaining) &&
				Number(githubRemaining) > 0 &&
				parseRetryAfter(retryAfter, Date.now()) !== null
			) {
				return true;
			}
		}
		return false;
	}

	function formatRateLimitReset(resetTimestamp, nowMs = Date.now()) {
		if (resetTimestamp === null || resetTimestamp === undefined || resetTimestamp === '') {
			return '';
		}
		const numeric = Number(resetTimestamp);
		if (!Number.isFinite(numeric) || numeric <= 0) {
			return '';
		}

		const resetMs = numeric > 1e12 ? numeric : numeric * 1000;
		const timeStr = new Date(resetMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
		const diffMs = resetMs - nowMs;

		if (diffMs <= 0) {
			return `Quota resets shortly (at ${timeStr})`;
		}
		if (diffMs < 60_000) {
			return `Quota resets in less than a minute (at ${timeStr})`;
		}

		const totalMinutes = Math.ceil(diffMs / 60_000);
		if (totalMinutes === 1) {
			return `Quota resets in 1 minute (at ${timeStr})`;
		}
		if (totalMinutes < 60) {
			return `Quota resets in ${totalMinutes} minutes (at ${timeStr})`;
		}

		const hours = Math.floor(totalMinutes / 60);
		const remainingMinutes = totalMinutes % 60;
		if (remainingMinutes === 0) {
			const unit = hours === 1 ? 'hour' : 'hours';
			return `Quota resets in ${hours} ${unit} (at ${timeStr})`;
		}
		return `Quota resets in ${hours}h ${remainingMinutes}m (at ${timeStr})`;
	}

	function getLocalizedMessage(key) {
		try {
			const msg =
				(typeof chrome !== 'undefined' && chrome?.i18n?.getMessage?.(key)) ||
				(typeof browser !== 'undefined' && browser?.i18n?.getMessage?.(key));
			return msg && msg !== key ? msg : '';
		} catch (_) {
			return '';
		}
	}

	function buildRateLimitMessage({
		platform = 'GitHub',
		resetTimestamp = null,
		variant = 'error',
		nowMs = Date.now(),
	} = {}) {
		const platformName = platform || 'GitHub';
		const resetText = formatRateLimitReset(resetTimestamp, nowMs);

		if (variant === 'warning') {
			const localized = platformName === 'GitHub' ? getLocalizedMessage('rateLimitWarningMessage') : '';
			const baseMsg =
				localized ||
				`Some data may be missing due to ${platformName} rate limit. Please add or check your ${platformName} token in settings.`;
			return resetText ? `${baseMsg} ${resetText}.` : baseMsg;
		}

		const localized = platformName === 'GitHub' ? getLocalizedMessage('rateLimitError') : '';
		const baseMsg =
			localized ||
			`${platformName} API rate limit exceeded. Please try again later or add/check your ${platformName} token in the Scrum Helper settings.`;
		return resetText ? `${baseMsg} ${resetText}.` : baseMsg;
	}

	const api = {
		getHeaderValue,
		extractRateLimitReset,
		isRateLimitResponse,
		formatRateLimitReset,
		buildRateLimitMessage,
	};

	if (typeof module !== 'undefined' && module.exports) {
		module.exports = api;
	}
	if (root) {
		root.rateLimitUtils = api;
		root.formatRateLimitReset = formatRateLimitReset;
	}
})(typeof window !== 'undefined' ? window : globalThis);
