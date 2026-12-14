/**
 * Roadmap steps — step-by-step navigation inside an opened roadmap.
 *
 * The roadmap templates (Elementor saved templates rendered into the page's
 * `.roadmap-container`) are sequences of steps. Wheel or a vertical swipe on
 * `.si-roadmap` moves one step forward / back; the step's look is pure CSS keyed
 * on classes this script sets on `.si-roadmap`:
 *   `stepN`                  the current step (one at a time)
 *   `forwards` / `backwards` the direction of the last move (drives the
 *                            staggered transition delays)
 * Every other class on `.si-roadmap` — including Elementor's own element,
 * layout and lazy-load classes — is left untouched.
 *
 * Opening / closing the roadmap is page glue (site/pages/<page>/assets/js/
 * roadmap.js), which dispatches `shanti:roadmap:open` (bubbling) on the
 * `.roadmap-container` when it opens; this script moves between steps and
 * records them. The current step is kept across close / reopen.
 *
 * Markup contract (set in the Elementor template):
 *   .si-roadmap[data-roadmap-steps="N"]  opt-in + number of steps. Without the
 *                                        attribute this script leaves the
 *                                        roadmap alone.
 *     [data-step-ms="2500"]              optional: minimum time between steps.
 *     class `stepN`                      optional: the starting step (default 1).
 *   .stepN (inside)                      the element for step N; its
 *                                        data-section-name / -index / page-type /
 *                                        page-name feed analytics. Mark every
 *                                        step data-track-enabled="false": the
 *                                        closed roadmap is invisible but still
 *                                        covers the viewport, so the analytics
 *                                        engagement observer (geometry only)
 *                                        would otherwise record steps at page
 *                                        load.
 *   .roadmap-section[data-iris-from][data-iris-to]
 *                                        optional: a section opened with the iris
 *                                        reveal while the step is within the
 *                                        inclusive range. The script toggles
 *                                        `.iris-open` / `.iris-close`; a section
 *                                        open at load gets `.iris-instant` too, so
 *                                        it starts in its final state instead of
 *                                        playing the reveal while hidden.
 *
 * Analytics: this script is the only recorder of roadmap steps. Opening the
 * roadmap pushes `view_section` for the current step; arriving at a step pushes
 * it for that step. Each section name is pushed once per page view, so
 * reopening or stepping back never repeats one. Steps without
 * data-section-name push nothing.
 *
 * @namespace window.ShantiRoadmapSteps
 */
(function () {
	'use strict';

	const DEFAULT_STEP_MS = 2500;

	// Dispatched (bubbling) on `.roadmap-container` by the page's roadmap.js.
	const OPEN_EVENT = 'shanti:roadmap:open';

	// Minimum vertical swipe distance (px) that counts as a step.
	const SWIPE_MIN = 30;

	const STEP_CLASS = /^step\d+$/;
	const DIRECTION_CLASSES = ['forward', 'forwards', 'backward', 'backwards'];

	function toInt(value, fallback) {
		const n = parseInt(value, 10);
		return isNaN(n) ? fallback : n;
	}

	function startingStep(roadmap, maxSteps) {
		for (let i = 0; i < roadmap.classList.length; i++) {
			const name = roadmap.classList[i];
			if (STEP_CLASS.test(name)) {
				const n = toInt(name.slice(4), 1);
				return Math.min(Math.max(n, 1), maxSteps);
			}
		}
		return 1;
	}

	function setup(roadmap) {
		if (roadmap.dataset.roadmapStepsReady === '1') {
			return;
		}
		const maxSteps = toInt(roadmap.dataset.roadmapSteps, 0);
		if (maxSteps < 1) {
			return;
		}
		roadmap.dataset.roadmapStepsReady = '1';

		const stepMs = toInt(roadmap.dataset.stepMs, DEFAULT_STEP_MS);
		const firedSections = new Set();
		let currentStep = startingStep(roadmap, maxSteps);
		let isAnimating = false;

		const irisSections = [];
		roadmap.querySelectorAll('.roadmap-section[data-iris-from][data-iris-to]').forEach(function (el) {
			irisSections.push({
				el: el,
				from: toInt(el.dataset.irisFrom, 0),
				to: toInt(el.dataset.irisTo, -1)
			});
		});

		function isOpen(section, step) {
			return step >= section.from && step <= section.to;
		}

		// Starting state: open sections jump to their final frame, closed ones
		// stay in their hidden base state. Nothing animates while the roadmap is
		// still hidden.
		irisSections.forEach(function (section) {
			if (isOpen(section, currentStep)) {
				section.el.classList.add('iris-open', 'iris-instant');
			}
		});

		// Toggle the sections whose open state differs between two steps.
		function applyIris(newStep, prevStep) {
			irisSections.forEach(function (section) {
				const open = isOpen(section, newStep);
				if (isOpen(section, prevStep) === open) {
					return;
				}
				const el = section.el;
				el.classList.remove('iris-open', 'iris-close', 'iris-instant');
				// Open and close share a keyframe name; without a style flush the
				// browser treats the new pass as the same finished animation.
				void el.offsetWidth;
				el.classList.add(open ? 'iris-open' : 'iris-close');
			});
		}

		// A finished close returns the section to its hidden base state.
		roadmap.addEventListener('animationend', function (event) {
			const el = event.target;
			if (el && el.classList && el.classList.contains('iris-close')) {
				el.classList.remove('iris-close');
			}
		});

		function track(stepEl) {
			if (!stepEl) {
				return;
			}
			const sectionName = stepEl.dataset.sectionName;
			if (!sectionName || firedSections.has(sectionName)) {
				return;
			}
			firedSections.add(sectionName);
			window.dataLayer = window.dataLayer || [];
			window.dataLayer.push({
				event: 'view_section',
				page_type: stepEl.dataset.pageType,
				page_name: stepEl.dataset.pageName,
				section_name: sectionName,
				section_index: Number(stepEl.dataset.sectionIndex)
			});
		}

		// The roadmap opened: record the step it opens on.
		document.addEventListener(OPEN_EVENT, function (event) {
			const container = event.target;
			if (container && typeof container.contains === 'function' && container.contains(roadmap)) {
				track(roadmap.querySelector('.step' + currentStep));
			}
		});

		function setStepClasses(step, direction) {
			const stale = [];
			for (let i = 0; i < roadmap.classList.length; i++) {
				const name = roadmap.classList[i];
				if (STEP_CLASS.test(name) || DIRECTION_CLASSES.indexOf(name) !== -1) {
					stale.push(name);
				}
			}
			stale.forEach(function (name) {
				roadmap.classList.remove(name);
			});
			roadmap.classList.add(direction, 'step' + step);
		}

		function goToStep(newStep, direction) {
			if (isAnimating || newStep < 1 || newStep > maxSteps || newStep === currentStep) {
				return;
			}
			isAnimating = true;

			track(roadmap.querySelector('.step' + newStep));

			const prevStep = currentStep;
			currentStep = newStep;
			setStepClasses(newStep, direction);
			applyIris(newStep, prevStep);

			window.setTimeout(function () {
				isAnimating = false;
			}, stepMs);
		}

		function forward() {
			goToStep(currentStep + 1, 'forwards');
		}

		function backward() {
			goToStep(currentStep - 1, 'backwards');
		}

		// Wheel never scrolls anything behind the roadmap. Only a mainly
		// vertical wheel moves a step, so a sideways trackpad swipe is ignored.
		roadmap.addEventListener('wheel', function (event) {
			event.preventDefault();
			event.stopPropagation();
			if (isAnimating) {
				return;
			}
			if (event.deltaY === 0 || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
				return;
			}
			if (event.deltaY > 0) {
				forward();
			} else {
				backward();
			}
		}, { passive: false });

		let touchStartY = 0;

		roadmap.addEventListener('touchstart', function (event) {
			touchStartY = event.touches[0].clientY;
		}, { passive: true });

		roadmap.addEventListener('touchend', function (event) {
			if (isAnimating) {
				return;
			}
			const deltaY = touchStartY - event.changedTouches[0].clientY;
			if (Math.abs(deltaY) < SWIPE_MIN) {
				return;
			}
			if (deltaY > 0) {
				forward();
			} else {
				backward();
			}
		}, { passive: true });
	}

	function init() {
		document.querySelectorAll('.si-roadmap[data-roadmap-steps]').forEach(setup);
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiRoadmapSteps = { init: init };
})();