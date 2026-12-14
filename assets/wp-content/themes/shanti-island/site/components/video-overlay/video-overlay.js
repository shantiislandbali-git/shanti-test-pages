/**
 * Video overlay (lightbox).
 *
 * Clicking a `.si-video-container`'s `.video-overlay-trigger` pauses the inline
 * video and plays it (muted) inside the fullscreen `.video-overlay`; closing
 * restores the inline video. Closes via the close button or a backdrop click,
 * and swallows wheel events so the page behind doesn't scroll.
 *
 * Migrated from the Home "JS - Video Overlay" Elementor block. Adapted for
 * site-wide loading: wrapped in a guarded IIFE that no-ops when there's no
 * `.video-overlay` / no triggers on the page (the original assumed both always
 * existed, since Elementor scoped it to one page). The overlay's `.sound-toggle`
 * is wired by sound-controller.js, so the original's unused `soundButton`
 * reference is dropped.
 *
 * @namespace window.ShantiSiteVideoOverlay
 */
(function () {
	'use strict';

	function init() {
		const overlay = document.querySelector('.video-overlay');
		const containers = document.querySelectorAll('.si-video-container');
		if (!overlay || !containers.length) {
			return;
		}

		const overlayVideo = overlay.querySelector('video');
		const closeButton = overlay.querySelector('.close-button');
		if (!overlayVideo || !closeButton) {
			return;
		}

		let videoClicked = null;

		// Keep wheel/scroll from reaching the page behind the overlay.
		overlay.addEventListener('wheel', function (e) {
			e.stopPropagation();
		}, { passive: false });

		containers.forEach(function (videoc) {
			const trigger = videoc.querySelector('.video-overlay-trigger');
			const video = videoc.querySelector('video');
			if (!trigger || !video) {
				return;
			}

			trigger.addEventListener('click', function () {
				video.pause();
				overlayVideo.src = video.currentSrc || video.src;
				overlayVideo.currentTime = 0;
				overlayVideo.muted = true;
				overlayVideo.play();
				overlay.classList.add('active');
				videoClicked = video;
			});
		});

		closeButton.addEventListener('click', closeOverlay);

		overlay.addEventListener('click', function (e) {
			if (e.target === overlay) {
				closeOverlay();
			}
		});

		function closeOverlay() {
			if (videoClicked) {
				videoClicked.play();
			}
			overlay.classList.remove('active');
			overlay.addEventListener('transitionend', removeOverlayVideo);
		}

		function removeOverlayVideo() {
			overlayVideo.pause();
			overlayVideo.src = '';
			overlay.removeEventListener('transitionend', removeOverlayVideo);
		}
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiSiteVideoOverlay = { init: init };
})();