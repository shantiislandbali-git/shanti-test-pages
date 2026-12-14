/**
 * Video tracking — pushes video-interaction events to the GTM dataLayer.
 *
 * Independent of the playback controller: it selects the trackable videos and
 * attaches its own play / timeupdate listeners. Playback is driven elsewhere
 * (site/assets/js/video-controller.js); when a video plays, the browser fires
 * the native events this module listens for. No coupling between the two.
 *
 * Events pushed (schema unchanged from the original Elementor block):
 *   event: video_interaction, interaction_type: start | progress (25/50/75) |
 *   complete (95%+), with page / section / content context.
 *
 * Trackable videos are `video[data-element-name="video"]` (authored in
 * Elementor); page/section context is read from the `.main` and
 * `[data-section-name]` data attributes.
 *
 * @namespace window.ShantiAnalyticsVideoTracking
 */
(function () {
	'use strict';

	window.dataLayer = window.dataLayer || [];

	function push(data) {
		window.dataLayer.push(data);
	}

	function pageContext() {
		const main = document.querySelector('.main');
		return {
			pageType: main ? main.dataset.pageType : undefined,
			pageName: main ? main.dataset.pageName : undefined
		};
	}

	function trackVideo(video, ctx) {
		const section = video.closest('[data-section-name]');
		const sectionName = section ? section.dataset.sectionName : undefined;
		const sectionIndex = section ? Number(section.dataset.sectionIndex) : undefined;

		function payload(interactionType, percent) {
			return {
				event: 'video_interaction',
				page_type: ctx.pageType,
				page_name: ctx.pageName,
				section_name: sectionName,
				section_index: sectionIndex,
				interaction_type: interactionType,
				video_percent: percent,
				audio_state: !video.muted,
				content_name: video.dataset.contentName || video.currentSrc,
				content_id: video.dataset.contentId || video.currentSrc
			};
		}

		const marks = [25, 50, 75];
		const fired = [];

		video.addEventListener('play', function () {
			if (video.dataset.started) {
				return;
			}
			video.dataset.started = 'true';
			push(payload('start', 0));
		});

		video.addEventListener('timeupdate', function () {
			if (!video.duration || isNaN(video.duration)) {
				return;
			}
			const percent = (video.currentTime / video.duration) * 100;

			marks.forEach(function (mark) {
				if (percent >= mark && fired.indexOf(mark) === -1) {
					fired.push(mark);
					push(payload('progress', mark));
				}
			});

			if (percent >= 95 && fired.indexOf(100) === -1) {
				fired.push(100);
				push(payload('complete', 100));
			}
		});
	}

	function init() {
		const ctx = pageContext();
		document.querySelectorAll('video[data-element-name="video"]').forEach(function (video) {
			if (video.dataset.trackingInit) {
				return;
			}
			video.dataset.trackingInit = 'true';
			trackVideo(video, ctx);
		});
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiAnalyticsVideoTracking = { init: init };
})();