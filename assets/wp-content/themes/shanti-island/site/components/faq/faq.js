/**
 * FAQ tab switcher.
 *
 * In each `.si-faq`, clicking a tab button activates its paired panel and the
 * button itself, and deactivates the others (`.active` drives the CSS).
 *
 * Generalised from the original single-block version: it assumed exactly one
 * `.si-faq` with all four children present and would throw if any were missing.
 * This handles any number of `.si-faq` blocks, guards every lookup, and is
 * extended by adding a pair to TAB_PAIRS (button class -> panel class) — no JS
 * logic change needed for a third tab.
 *
 * Self-guarding IIFE: no-ops when the page has no `.si-faq`.
 *
 * @namespace window.ShantiSiteFaq
 */
(function () {
	'use strict';

	/* Tab button class -> panel class. Add a pair to support another tab. */
	const TAB_PAIRS = [
		['button-ytt', 'set-ytt'],
		['button-docs', 'set-docs'],
	];

	function initFaq(faq) {
		const tabs = [];

		TAB_PAIRS.forEach(function (pair) {
			const button = faq.querySelector('.' + pair[0]);
			const panel = faq.querySelector('.' + pair[1]);
			if (button && panel) {
				tabs.push({ button: button, panel: panel });
			}
		});

		if (tabs.length < 2) {
			return; // nothing to switch between
		}

		tabs.forEach(function (tab) {
			tab.button.addEventListener('click', function () {
				tabs.forEach(function (other) {
					const isActive = other === tab;
					other.button.classList.toggle('active', isActive);
					other.panel.classList.toggle('active', isActive);
				});
			});
		});
	}

	function init() {
		const faqs = document.querySelectorAll('.si-faq');
		if (!faqs.length) {
			return;
		}
		faqs.forEach(initFaq);
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiSiteFaq = { init: init };
})();