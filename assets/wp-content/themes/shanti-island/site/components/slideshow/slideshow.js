/**
 * Slideshow.
 *
 * Auto-advancing image slideshow: toggles `.right` on the `.si-slideshow`
 * element every 3.9s (the CSS cross-slides on that class), pausing the timer for
 * the duration of the transition. Clicking advances immediately and restarts the
 * timer.
 *
 * Migrated from the Home "JS - Hero Slider" Elementor block, renamed from
 * `.si-slider-hero` to `.si-slideshow` (a reusable slideshow, not tied to a
 * hero). Self-guards: no-ops when there's no `.si-slideshow` on the page.
 *
 * @namespace window.ShantiSiteSlideshow
 */
(function () {
	'use strict';

	function init() {
		const slideshow = document.querySelector('.si-slideshow');
		if (!slideshow) {
			return;
		}

		let timer = null;
		let animating = false;

		function startTimer() {
			clearTimeout(timer);
			timer = setTimeout(advance, 3900);
		}

		function advance() {
			if (animating) {
				return;
			}
			animating = true;
			slideshow.classList.toggle('right');
		}

		// The transition lives on the inner `.blur-image-container`; its
		// transitionend bubbles up to `.si-slideshow`.
		slideshow.addEventListener('transitionend', function () {
			animating = false;
			startTimer();
		});

		slideshow.addEventListener('click', function () {
			advance();
			startTimer();
		});

		startTimer();
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiSiteSlideshow = { init: init };
})();