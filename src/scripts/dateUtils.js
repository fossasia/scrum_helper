// Shared date helpers, loaded before main.js, popup.js and scrumHelper.js in
// every script context (popup page and email content scripts) so the
// formatting logic lives in exactly one place.
if (!window.scrumDateUtils) {
	window.scrumDateUtils = {
		formatLocalDate(date) {
			const year = date.getFullYear();
			const month = String(date.getMonth() + 1).padStart(2, '0');
			const day = String(date.getDate()).padStart(2, '0');
			return `${year}-${month}-${day}`;
		},
	};
}
