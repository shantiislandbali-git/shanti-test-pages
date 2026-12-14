/**
 * Accordion.
 *
 * Generic expand/collapse: clicking a `.si-accordion`'s `.accordion-trigger`
 * toggles `.active` (CSS animates the `.content` grid-rows open/closed).
 *
 * Special variant — `.dates-accordion`: a one-way "open, then act" control.
 *   - first click opens it and relabels its button to `data-active-label`;
 *   - once open, clicking again scrolls to section `data-scroll-target`
 *     (via window.ScrollSystem) instead of collapsing.
 * Both values are read off the element, so no page-specific constants live in
 * this shared component. (The original hard-coded section 20 and the literal
 * "Book your spot", and detected the variant by sniffing for a button; this
 * keys off the `.dates-accordion` class + data-* attributes instead.)
 *
 * Each dates-accordion phase also dispatches a bubbling CustomEvent —
 * `shanti:dates-accordion:open` (first click) and `:cta` (second click) — with
 * `detail: { accordion, trigger }`, so other layers (e.g. analytics) can react
 * without reading this component's state. The component never pushes anything
 * itself.
 *
 * Self-guarding IIFE: no-ops when the page has no `.si-accordion`.
 *
 * @namespace window.ShantiSiteAccordion
 */
(function () {
	'use strict';

	function initDatesAccordion(accordion, trigger) {
		const button = trigger.querySelector('.elementor-button-text');
		const activeLabel = accordion.dataset.activeLabel;
		const scrollTarget = parseInt(accordion.dataset.scrollTarget, 10);

		trigger.addEventListener('click', function () {
			if (accordion.classList.contains('active')) {
				if (window.ScrollSystem && !Number.isNaN(scrollTarget)) {
					window.ScrollSystem.scrollToSection(scrollTarget);
				}
				announce('cta');
				return;
			}

			accordion.classList.add('active');
			if (button && activeLabel) {
				button.textContent = activeLabel;
			}
			announce('open');
		});

		/* Announce each phase so other layers (e.g. analytics) can react without
		   reading this component's internal state. Behaviour-only otherwise — the
		   component never pushes anything itself. */
		function announce(phase) {
			accordion.dispatchEvent(new CustomEvent('shanti:dates-accordion:' + phase, {
				bubbles: true,
				detail: { accordion: accordion, trigger: trigger }
			}));
		}
	}

	function initAccordion(accordion) {
		const trigger = accordion.querySelector('.accordion-trigger');
		if (!trigger) {
			return;
		}

		if (accordion.classList.contains('dates-accordion')) {
			initDatesAccordion(accordion, trigger);
			return;
		}

		trigger.addEventListener('click', function () {
			// Sticky: once opened, keep the panel's content laid out (see
			// accordion.css content-visibility) so both the open and the close
			// animation run. Before first open it is skipped from layout.
			accordion.classList.add('si-opened');
			accordion.classList.toggle('active');
		});
	}

	function init() {
		const accordions = document.querySelectorAll('.si-accordion');
		if (!accordions.length) {
			return;
		}
		accordions.forEach(initAccordion);
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiSiteAccordion = { init: init };
})();