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
 * @namespace window.ShantiProductPopup
 */
(function () {
	'use strict';

	function init() {
		const popup = document.querySelector('.si-popup-container');
		if (!popup) {
			return;
		}

		const triggers = document.querySelectorAll('.si-popup-trigger');
		const closeButton = popup.querySelector('.close-button');
		const contents = popup.querySelectorAll('.content');

		popup.addEventListener('wheel', function (e) {
			e.stopPropagation();
		}, { passive: false });

		triggers.forEach(function (trigger) {
			trigger.addEventListener('click', function () {
				show(parseInt(trigger.dataset.content, 10) - 1);
				popup.classList.add('active');
			});
		});

		if (closeButton) {
			closeButton.addEventListener('click', function () {
				popup.classList.remove('active');
			});
		}

		function show(index) {
			if (!contents[index]) {
				return;
			}
			contents.forEach(function (content) {
				content.classList.remove('active');
			});
			contents[index].classList.add('active');
		}
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiProductPopup = { init: init };
})();