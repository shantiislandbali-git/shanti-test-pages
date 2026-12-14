/**
 * Content popup.
 *
 * `.si-popup-trigger` elements open the shared `.si-popup-container` and show the
 * matching `.content` panel (1-based `data-content` on the trigger). The close
 * button hides it. Wheel events inside the popup are stopped so the scroll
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
	
	/* Booking section is `.s20` — 1-based class, 0-based scroll index. */
	const BOOKING_SECTION_INDEX = 20;

	function init() {
	    
		const ctaButtons = document.querySelectorAll('.button-to-cta');

		ctaButtons.forEach(function (button) {
			button.addEventListener('click', function () {
				if (window.ScrollSystem) {
					window.ScrollSystem.scrollToSection(BOOKING_SECTION_INDEX);
				}
			});
		});

	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiProductOnlineCTAButtons = { init: init };
})();