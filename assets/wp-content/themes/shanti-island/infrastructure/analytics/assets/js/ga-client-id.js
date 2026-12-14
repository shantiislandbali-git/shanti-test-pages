/**
 * GA client id capture.
 *
 * Pulls the GA4 client_id from gtag (retrying while gtag finishes loading async),
 * stores it in the `ga_client_id` cookie, and — on checkout — copies it into the
 * hidden `ga_client_id` input so it travels with the order. The measurement id is
 * injected by analytics.php as window.ShantiGa.id (single source: SHANTI_GA_ID).
 * Cookie writes go through ShantiCookies.
 *
 * Migrated from the Elementor "GA to Cookie" block.
 *
 * @namespace window.ShantiAnalyticsGaClientId
 */
(function () {
	'use strict';

	const MAX_ATTEMPTS = 6;
	const TTL_FIRST_ATTEMPT = 250;
	const TTL_RETRY_ATTEMPT = 400;

	function init() {
		const c = window.ShantiCookies;
		const gaId = window.ShantiGa && window.ShantiGa.id;
		if (!c || !gaId) {
			return;
		}

		function trySetClientId(attempts) {
			if (typeof gtag !== 'function') {
				return;
			}

			try {
				gtag('get', gaId, 'client_id', function (clientId) {
					if (!clientId) {
						return;
					}
					c.set('ga_client_id', clientId, 90);

					const el = document.querySelector('input[type="hidden"][name="ga_client_id"]');
					if (el) {
						el.value = clientId;
					}
				});
			} catch (e) {}

			if (attempts < MAX_ATTEMPTS && !c.get('ga_client_id')) {
				setTimeout(function () { trySetClientId(attempts + 1); }, TTL_RETRY_ATTEMPT);
			}
		}

		setTimeout(function () { trySetClientId(1); }, TTL_FIRST_ATTEMPT);
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiAnalyticsGaClientId = { init: init };
})();