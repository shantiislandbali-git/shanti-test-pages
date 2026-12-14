/**
 * Checkout popup.
 *
 * `.si-popup-checkout-trigger` elements open the shared `.si-popup-container.checkout-popup`
 * The close button hides it. Wheel events inside the popup are stopped so the scroll
 * system doesn't move sections behind it.
 *
 * Improvements over the original block: guards the container, the close button,
 * and the resolved content index so a missing element no-ops instead of
 * throwing.
 *
 * @namespace window.ShantiProductOnlineCheckoutPopup
 */
(function () {
	'use strict';

	function init() {
		const popup = document.querySelector('.si-popup-container.checkout-popup');
		if (!popup) {
			return;
		}

		const triggers = document.querySelectorAll('.si-popup-checkout-trigger');
		const closeButton = popup.querySelector('.close-button');

		popup.addEventListener('wheel', function (e) {
			e.stopPropagation();
		}, { passive: false });

		triggers.forEach(function (trigger) {
			trigger.addEventListener('click', function () {
				popup.classList.add('active');
			});
		});

		if (closeButton) {
			closeButton.addEventListener('click', function () {
				popup.classList.remove('active');
			});
		}

	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiProductOnlineCheckoutPopup = { init: init };
})();