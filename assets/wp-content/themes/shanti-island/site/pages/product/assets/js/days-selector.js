/**
 * Day-count selector (10 ↔ 20 days).
 *
 * The `.si-days-selector` toggle swaps the course between its 10-day and 20-day
 * layouts: `.section-10-days` / `.section-20-days` blocks show or hide and
 * `.section-days-change` blocks flip their `.active` content. Carousels inside
 * the hidden sections are paused so they don't auto-advance off-screen.
 *
 * It also shows/hides the selector itself as you scroll in and out of the course
 * range (driven by the scroll system's `onStartChangingSection` event), and
 * stamps duration tracking attributes on the toggle button for the analytics
 * layer.
 *
 * Improvements over the original block: carousels are paused via the public
 * `ScrollSystem.setCarouselActive` API instead of writing `carousel.state.active`
 * directly; every lookup is guarded so the script no-ops cleanly when the
 * selector isn't on the page; the scroll-range section indices are named
 * constants instead of inline magic numbers.
 *
 * @namespace window.ShantiProductDaysSelector
 */
(function () {
	'use strict';

	/* Section indices (0-based, matching ScrollSystem) at which the selector
	   shows / hides as you scroll through the course range. */
	const SHOW_AT = [3, 5, 8, 20, 21];
	const HIDE_AT = [2, 6, 7, 9, 19, 22];
	/* Sections with a Light Green background (Testimonials, YTT Calendar, Invitation in the
	   Figma prototype): the toggle switches to dark labels there (see hybrid/figma-fixes.css). */
	const LIGHT_AT = [19, 21, 22];
	const SHOW_DELAY_MS = 1000;

	function init() {
		const daysSelector = document.querySelector('.si-days-selector');
		if (!daysSelector) {
			return;
		}

		const selector = daysSelector.querySelector('.selector');
		const button = selector && selector.querySelector('button');
		if (!selector || !button) {
			return;
		}

		const tenDaysSections = document.querySelectorAll('.section-10-days');
		const twentyDaysSections = document.querySelectorAll('.section-20-days');
		const sectionsDaysChange = document.querySelectorAll('.section-days-change');

		let showingTwentyDays = false;

		if (window.EventEmitter) {
			window.EventEmitter.on('onStartChangingSection', function (data) {
				updateSelectorVisibility(data.newSection);
			});
		}

		selector.addEventListener('click', toggle);

		function toggle() {
			const next = !showingTwentyDays;

			tenDaysSections.forEach(function (section) {
				setCarousel(section, !next);
				section.classList.toggle('inactive', next);
			});

			twentyDaysSections.forEach(function (section) {
				setCarousel(section, next);
				section.classList.toggle('active', next);
			});

			sectionsDaysChange.forEach(function (section) {
				section.classList.toggle('active', next);
			});

			selector.classList.toggle('active', next);
			updateButtonData(next);

			showingTwentyDays = next;
		}

		function setCarousel(section, active) {
			const carousel = section.querySelector('.si-carousel');
			if (carousel && window.ScrollSystem) {
				window.ScrollSystem.setCarouselActive(carousel, active);
			}
		}

		function updateSelectorVisibility(newSection) {
			daysSelector.classList.toggle('on-light', LIGHT_AT.indexOf(newSection) !== -1);
			if (SHOW_AT.indexOf(newSection) !== -1) {
				setTimeout(function () {
					daysSelector.classList.add('active');
				}, SHOW_DELAY_MS);
			}
			if (HIDE_AT.indexOf(newSection) !== -1) {
				daysSelector.classList.remove('active');
			}
		}

		/* Tracking attributes consumed by the analytics layer. Semantics kept
		   exactly as authored: the label reflects the option the toggle offers
		   next, not the one currently shown. */
		function updateButtonData(showingTwenty) {
			button.setAttribute('data-element-name', 'duration_option');
			if (showingTwenty) {
				button.setAttribute('data-content-id', '10_days');
				button.setAttribute('data-content-name', '10 days');
			} else {
				button.setAttribute('data-content-id', '20_days');
				button.setAttribute('data-content-name', '20 days');
			}
		}
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiProductDaysSelector = { init: init };
})();