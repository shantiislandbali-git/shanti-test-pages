/**
 * Roadmap reveal.
 *
 * The `.si-roadmap-trigger` opens the `.roadmap-container` (and its
 * `.roadmap-cover`) and holds a ScrollSystem lock ('roadmap:open') while it
 * is open, so page input (wheel, keyboard) can't move the sections behind it.
 * Opening dispatches `shanti:roadmap:open` (bubbling) on the container; the
 * roadmap-steps component, which moves between steps, records the step shown.
 * `.button-to-cta` closes it and jumps to the booking
 * section; `.si-backtotrip-button` just closes it.
 *
 * Improvements over the original block: guards the trigger / container / cover
 * so the script no-ops when the roadmap isn't on the page; the booking section
 * index is a named constant; the jump goes through a guarded ScrollSystem call.
 *
 * @namespace window.ShantiProductRoadmap
 */
(function () {
	'use strict';

	/* Booking section is `.s21` — 1-based class, 0-based scroll index. */
	const BOOKING_SECTION_INDEX = 20;
	const REVEAL_MS = 2400;
	const LOCK_REASON = 'roadmap:open';

	let closeTimer = null;

	function lockPage() {
		if (window.ScrollSystem && typeof window.ScrollSystem.lock === 'function') {
			window.ScrollSystem.lock(LOCK_REASON);
		}
	}

	function unlockPage() {
		if (window.ScrollSystem && typeof window.ScrollSystem.unlock === 'function') {
			window.ScrollSystem.unlock(LOCK_REASON);
		}
	}

	function init() {
		const container = document.querySelector('.roadmap-container');
		const cover = document.querySelector('.roadmap-cover');
		const trigger = document.querySelector('.si-roadmap-trigger');
		if (!container || !cover || !trigger) {
			return;
		}

		const endRoadmaptButtons = container.querySelectorAll('.end-button');
		const backButtons = document.querySelectorAll('.si-backtotrip-button');

		trigger.addEventListener('click', function () {
			window.clearTimeout(closeTimer);
			container.classList.remove('closing');
			cover.classList.remove('is-covered');
			container.classList.add('active');
			cover.classList.add('active');
			lockPage();
			container.dispatchEvent(new CustomEvent('shanti:roadmap:open', { bubbles: true }));
		});

		/* Drive the state off the real animation rather than a timer: the close
		   uses a negative delay, so its wall-clock length is shorter than the
		   declared duration and differs between breakpoints. */
		container.addEventListener('animationend', function (event) {
			if (event.target !== container) {
				return;
			}
			if (container.classList.contains('closing')) {
				window.clearTimeout(closeTimer);
				container.classList.remove('closing');
			} else if (container.classList.contains('active')) {
				cover.classList.add('is-covered');
			}
		});

		endRoadmaptButtons.forEach(function (button) {
			button.addEventListener('click', function () {
				close();
    			if (window.ScrollSystem) {
    				window.ScrollSystem.scrollToSection(BOOKING_SECTION_INDEX);
    			}
			});
		});

		backButtons.forEach(function (button) {
			button.addEventListener('click', close);
		});

		/**
		 * Close the roadmap. `.closing` replays the reveal keyframes in reverse;
		 * it is held for the length of that animation, then dropped so the panel
		 * returns to its hidden base state.
		 */
		function close() {
			unlockPage();
			cover.classList.remove('is-covered');
			container.classList.remove('active');
			cover.classList.remove('active');
			/* Force a style flush. Open and close share the keyframe name, so
			   without this the browser treats the reverse pass as the same
			   (already finished) animation and nothing plays. */
			void container.offsetWidth;
			container.classList.add('closing');
			window.clearTimeout(closeTimer);
			closeTimer = window.setTimeout(function () {
				container.classList.remove('closing');
			}, REVEAL_MS);
		}
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiProductRoadmap = { init: init };
})();