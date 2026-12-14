/**
 * Slider popup.
 *
 * A `.slider-popup-trigger` inside a `.si-slider` detaches that slider into the
 * fullscreen `.si-slider-popup-container`; clicking the trigger again closes the
 * popup and returns the slider to its exact original DOM position. While open,
 * wheel events drive the slider's arrows directly (the scroll system is
 * suppressed by stopPropagation).
 *
 * Improvements over the original block: the slider is driven through the public
 * `ScrollSystem.sliderArrow(el, dir)` API instead of the now-module-private
 * `slideHandleArrowClick` global; the parent-section lookup is guarded.
 *
 * NOTE: open/close works by reparenting the live slider element and copying its
 * `data-section-*` so the scroll system still recognises it. The one cost is
 * that page-context modifier classes on slides (e.g. `.si-image-frame--booking`'s
 * `max-height: 45.92vh`) follow the element into the popup; the popup CSS
 * releases those explicitly (see `.si-slider-popup-container .si-slider .slide`
 * in product.css).
 *
 * @namespace window.ShantiProductSliderPopup
 */
(function () {
	'use strict';

	function init() {
		const popup = document.querySelector('.si-slider-popup-container');
		if (!popup) {
			return;
		}

		let activeSlider = null;
		let originalParent = null;
		let originalNextSibling = null;

		popup.addEventListener('wheel', function (e) {
			e.preventDefault();
			e.stopPropagation();

			const slider = popup.querySelector('.si-slider');
			if (!slider || !window.ScrollSystem) {
				return;
			}

			const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
			const direction = delta > 0 ? 'right' : 'left';

			window.ScrollSystem.sliderArrow(slider, direction);
		}, { passive: false });

		document.addEventListener('click', function (e) {
			const trigger = e.target.closest('.slider-popup-trigger');
			if (!trigger) {
				return;
			}

			const slider = trigger.closest('.si-slider');
			if (!slider) {
				return;
			}

			if (popup.classList.contains('active')) {
				closePopup();
			} else {
				openPopup(slider);
			}
		});

		function openPopup(slider) {
			const parentSection = slider.closest('[data-section-name]');
			if (parentSection) {
				slider.dataset.sectionName = parentSection.dataset.sectionName;
				slider.dataset.sectionIndex = parentSection.dataset.sectionIndex;
			}

			activeSlider = slider;
			originalParent = slider.parentNode;
			originalNextSibling = slider.nextElementSibling;

			popup.appendChild(slider);
			popup.classList.add('active');
		}

		function closePopup() {
			if (!activeSlider || !originalParent) {
				return;
			}

			if (originalNextSibling) {
				originalParent.insertBefore(activeSlider, originalNextSibling);
			} else {
				originalParent.appendChild(activeSlider);
			}

			popup.classList.remove('active');

			activeSlider = null;
			originalParent = null;
			originalNextSibling = null;
		}
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiProductSliderPopup = { init: init };
})();