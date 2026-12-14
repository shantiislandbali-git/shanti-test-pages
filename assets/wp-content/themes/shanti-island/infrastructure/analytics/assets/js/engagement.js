/**
 * Engagement tracking — section views and content interactions to the dataLayer.
 *
 * On load, observes:
 *   - sections ([data-section-name]) -> `view_section`, once each;
 *   - slide-like elements (slide / testimonial_card / teacher_card /
 *     gallery_slide) and popups -> `content_engagement`, once each;
 *   - gallery-zoom buttons -> `click`; accordion items -> `content_engagement`.
 *
 * Honours ScrollSystem.state.isJumping (nothing fires mid-jump) and self-guards
 * on `.main` (no-ops where the marketing-site shell is absent, e.g. LMS pages).
 * Page/section context comes from the `.main` and `[data-section-name]` data
 * attributes.
 *
 * Migrated from the Elementor "DataLayer Collection" block. The form handler that
 * shared that block has moved to forms.js.
 *
 * @namespace window.ShantiAnalyticsEngagement
 */
(function () {
	'use strict';

	window.dataLayer = window.dataLayer || [];

	function push(data) {
		window.dataLayer.push(data);
	}

	function jumping() {
		return typeof ScrollSystem !== 'undefined' && ScrollSystem.state && ScrollSystem.state.isJumping;
	}

	function isSectionVisible(section) {
		const rect = section.getBoundingClientRect();
		const visibleHeight = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
		return (visibleHeight / rect.height) >= 0.8;
	}

	function init() {
		const main = document.querySelector('.main');
		if (!main) {
			return;
		}

		const pageType = main.dataset.pageType;
		const pageName = main.dataset.pageName;

		// Sections -> view_section
		const firedSections = new Set();
		const sectionObserver = new IntersectionObserver(function (entries) {
			entries.forEach(function (entry) {
				if (!entry.isIntersecting || jumping()) {
					return;
				}
				const el = entry.target;
				if (el.dataset.trackEnabled === 'false') {
					return;
				}
				const sectionName = el.dataset.sectionName;
				if (firedSections.has(sectionName)) {
					return;
				}
				firedSections.add(sectionName);
				push({
					event: 'view_section',
					page_type: pageType,
					page_name: pageName,
					section_name: sectionName,
					section_index: Number(el.dataset.sectionIndex)
				});
			});
		}, { threshold: 0.7 });
		document.querySelectorAll('[data-section-name]').forEach(function (s) {
			sectionObserver.observe(s);
		});

		// Slide-like elements -> content_engagement
		const firedSlides = new Set();
		const slideObserver = new IntersectionObserver(function (entries) {
			entries.forEach(function (entry) {
				if (!entry.isIntersecting || jumping()) {
					return;
				}
				const el = entry.target;
				const parentSection = el.closest('[data-section-name]');
				if (!parentSection || !isSectionVisible(parentSection)) {
					return;
				}
				const contentId = el.dataset.contentId;
				if (firedSlides.has(contentId)) {
					return;
				}
				firedSlides.add(contentId);

				const payload = {
					event: 'content_engagement',
					page_type: pageType,
					page_name: pageName,
					section_name: parentSection.dataset.sectionName,
					section_index: Number(parentSection.dataset.sectionIndex),
					element_name: el.dataset.elementName,
					content_id: contentId,
					content_name: el.dataset.contentName
				};
				if (el.dataset.trainingDuration) {
					payload.training_duration = el.dataset.trainingDuration;
				}
				push(payload);
			});
		}, { threshold: 0.9 });
		document.querySelectorAll('[data-element-name="slide"], [data-element-name="testimonial_card"], [data-element-name="teacher_card"], [data-element-name="gallery_slide"]').forEach(function (el) {
			slideObserver.observe(el);
		});

		// Popups -> content_engagement, once each, only when actually OPENED.
		//
		// Popups are position:fixed, opacity:0 overlays that stay in the DOM and
		// are shown by toggling `.active` on their `.si-popup-container` (CSS
		// animates opacity 0 -> 1). IntersectionObserver measures geometry only —
		// it ignores opacity/visibility — so a hidden popup counts as fully
		// visible from load and would fire immediately, and because opacity never
		// changes geometry it would not re-fire on open. So detect the open-state
		// transition instead of intersection.
		const firedPopups = new Set();

		// Walks ancestors checking display/visibility/opacity, since opacity does
		// not inherit its value — a child stays opacity:1 inside an opacity:0
		// container. The fallback signal for popups shown by means other than the
		// shared-container convention.
		function effectivelyVisible(el) {
			let node = el;
			while (node && node.nodeType === 1) {
				const s = window.getComputedStyle(node);
				if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) <= 0.01) {
					return false;
				}
				node = node.parentElement;
			}
			return true;
		}

		// A panel counts as open only when its shared container is active AND this
		// specific panel is the one being shown. Several content panels live inside
		// one `.si-popup-container`; opening it reveals exactly one — the `.content`
		// carrying `.active` (display:inline-flex; the others stay display:none).
		// Gating on the container alone counts every panel on every open, so also
		// require this panel's own `.content.active`. The panel class is set before
		// the container class (see popup.js), so it is already correct when the
		// container-class mutation fires the observer. Popups with no `.content`
		// wrapper fall back to the open container, then to effective visibility.
		function popupOpen(el) {
			const container = el.closest('.si-popup-container') || el;
			if (container.classList.contains('active')) {
				const panel = el.classList.contains('content') ? el : el.closest('.content');
				if (panel) {
					return panel.classList.contains('active');
				}
				return true;
			}
			return effectivelyVisible(el);
		}

		function firePopup(el) {
			if (jumping() || !popupOpen(el)) {
				return;
			}
			const contentId = el.dataset.contentId;
			if (firedPopups.has(contentId)) {
				return;
			}
			firedPopups.add(contentId);
			push({
				event: 'content_engagement',
				page_type: pageType,
				page_name: pageName,
				section_name: el.dataset.sectionName,
				section_index: Number(el.dataset.sectionIndex),
				element_name: el.dataset.elementName,
				content_id: contentId,
				content_name: el.dataset.contentName
			});
		}

		document.querySelectorAll('[data-element-name="popup"]').forEach(function (el) {
			if (popupOpen(el)) {
				// Already open on load (rare) — count it now.
				firePopup(el);
				return;
			}
			// Watch the container that receives `.active` for the open transition.
			const container = el.closest('.si-popup-container') || el;
			const observer = new MutationObserver(function () {
				if (popupOpen(el)) {
					firePopup(el);
					observer.disconnect();
				}
			});
			observer.observe(container, { attributes: true, attributeFilter: ['class', 'style'] });
		});

		// Gallery zoom -> click
		document.querySelectorAll('[data-element-name="gallery_zoom"]').forEach(function (btn) {
			btn.addEventListener('click', function () {
				const parentSection = btn.closest('[data-section-name]');
				push({
					event: 'click',
					page_type: pageType,
					page_name: pageName,
					section_name: parentSection?.dataset.sectionName,
					section_index: Number(parentSection?.dataset.sectionIndex),
					element_name: btn.dataset.elementName,
					content_id: btn.dataset.contentId,
					content_name: btn.dataset.contentName
				});
			});
		});

		// Accordion -> content_engagement
		document.querySelectorAll('[data-element-name="accordion_item"]').forEach(function (accordion) {
			accordion.addEventListener('click', function () {
				const parentSection = accordion.closest('[data-section-name]');
				push({
					event: 'content_engagement',
					page_type: pageType,
					page_name: pageName,
					section_name: parentSection?.dataset.sectionName,
					section_index: Number(parentSection?.dataset.sectionIndex),
					element_name: accordion.dataset.elementName,
					content_id: accordion.dataset.contentId,
					content_name: accordion.dataset.contentName
				});
			});
		});

		// Dates accordion -> click. accordion.js announces each phase
		// (shanti:dates-accordion:open on first click, :cta on the second); the
		// payload for each phase is authored as data-{open,cta}-* on the
		// accordion wrapper, so the event name alone selects the right set.
		['open', 'cta'].forEach(function (phase) {
			document.addEventListener('shanti:dates-accordion:' + phase, function (e) {
				const accordion = e.detail && e.detail.accordion;
				if (!accordion) {
					return;
				}
				// The data-{phase}-* set can be authored on the button (or the
				// accordion wrapper) — read it from wherever it lives.
				const source = accordion.querySelector('[data-' + phase + '-content-id]') || accordion;
				const parentSection = accordion.closest('[data-section-name]');
				push({
					event: 'click',
					page_type: pageType,
					page_name: pageName,
					section_name: parentSection?.dataset.sectionName,
					section_index: Number(parentSection?.dataset.sectionIndex),
					element_name: source.dataset[phase + 'ElementName'],
					content_id: source.dataset[phase + 'ContentId'],
					content_name: source.dataset[phase + 'ContentName']
				});
			});
		});
	}

	if (document.readyState === 'complete') {
		init();
	} else {
		window.addEventListener('load', init);
	}

	window.ShantiAnalyticsEngagement = { init: init };
})();