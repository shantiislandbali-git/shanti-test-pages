/**
 * Video controller — playback for the public site's inline videos.
 *
 * For every `.si-video-wrapper`:
 *   - autoplays / pauses the video as its wrapper enters / leaves the viewport
 *     (IntersectionObserver, 90% threshold). Observing the wrapper (not the
 *     inner video) means an ancestor clip-path on the wrapper — e.g. the hero
 *     crop overlay's animated reveal — doesn't reduce the observed intersection
 *     ratio and starve the video of its play trigger.
 *   - keeps videos at `preload="none"` with no `autoplay` (re-asserted at setup
 *     in case the markup slips) and leaves them with NO src until the wrapper
 *     intersects. At that moment the device-appropriate file is picked from the
 *     authored `<source>` list and assigned to `video.src`, and the play() that
 *     follows drives the fetch. The `media` attribute on `<source>` is inert
 *     inside `<video>` (browsers ignore it, unlike `<picture>`), so the
 *     controller reads each source's `media` query itself. Off-screen videos
 *     therefore fetch nothing and never compete with the LCP image.
 *   - sets the poster (the active video URL with `.mp4` swapped for `P.webp`)
 *     one section ahead: on the scroll system's ±1 section window, eagerly for
 *     wrappers outside any section (e.g. a hero), or 300px ahead on non-scroll
 *     pages. The poster covers the video while its file downloads.
 *   - always autoplays MUTED (Safari — iOS especially — rejects an unmuted
 *     autoplay with NotAllowedError, and browsers PAUSE a muted-autoplaying video
 *     that is unmuted without user activation). Sound is layered on only when the
 *     sound controller says it is active (uiState.isSoundEnabled — which requires
 *     a real gesture in this page session, never a restored preference alone):
 *       - when a video starts while sound is active, it is unmuted and the
 *         outcome is verified for UNMUTE_VERIFY_WINDOW. A policy pause or a
 *         forced re-mute counts as a refusal: the video is re-muted and resumed
 *         (tap-to-play if even that is refused), the sound controller is told
 *         the unlock didn't hold (ShantiSiteSound.markLocked → the icon shows
 *         muted and the next tap re-enables sound), and further videos in this
 *         page session start muted without another attempt. A sound attempt
 *         therefore never leaves a video stopped.
 *       - on a sound change the sound controller dispatches
 *         `shanti-site:soundchange` ({ active, fromGesture }) synchronously from
 *         the user's gesture; on-screen playing videos are muted, or — for a
 *         gesture — unmuted (verified the same way) inside that gesture.
 *     Desktop and Android Chrome keep sound on each video as it appears; iOS
 *     keeps sound for videos unmuted inside a tap and plays the rest muted.
 *   - flips `.is-playing` on the wrapper once playback actually begins;
 *   - shows playback feedback through an emitted `.shanti-video-status` layer
 *     (styled in site-global.css, no network requests):
 *       `.shanti-video--loading`  a thin ring, shown when a requested playback
 *                                 hasn't started within START_FEEDBACK_DELAY, or
 *                                 when a playing video waits for data for that
 *                                 long; cleared on 'playing' and on leaving the
 *                                 viewport.
 *       `.shanti-video--blocked`  a tap-to-play button, shown instead when the
 *                                 browser refuses autoplay (NotAllowedError —
 *                                 iOS Low Power Mode, a Never-Auto-Play site
 *                                 setting). The tap is a user gesture, so play()
 *                                 is allowed from it.
 *   - tells the sound controller to duck the Home background track while a video
 *     is on screen and to bring it back once none are.
 *
 * Playback only. Video *analytics* lives in
 * infrastructure/analytics/assets/js/video-tracking.js, which attaches its own
 * listeners — the two never talk; the browser's native play/timeupdate events
 * are the seam.
 *
 * Background-audio coordination goes through the sound controller's API
 * (window.ShantiSiteSound.duckBackground / resumeBackgroundSoon), which owns
 * bgAudio. This controller only knows one thing the sound side doesn't — whether
 * a video is on screen — and hands that across as a predicate; it never touches
 * bgAudio itself. The calls no-op wherever the sound controller / bgAudio aren't
 * present.
 *
 * Debugging: append `?videodebug=1` to a page URL to log playback decisions to
 * the console (Safari Web Inspector on a cabled iPhone reads them). Off
 * otherwise.
 *
 * Depends on ui-state.js (window.ShantiSiteUiState), loaded in the head.
 *
 * @namespace window.ShantiSiteVideoController
 */
(function () {
	'use strict';

	const ui = window.ShantiSiteUiState;

	const VIDEO_VOLUME = 1;

	// How long a requested playback may take to start (or a stall may last)
	// before the loading ring appears. Short enough to tell a slow connection
	// apart from a still image; long enough that a fast start never flashes it.
	const START_FEEDBACK_DELAY = 500;

	// HTMLMediaElement.HAVE_FUTURE_DATA — enough buffered to keep playing.
	const HAVE_FUTURE_DATA = 3;

	// How long an unmute is watched for a browser refusal (a policy pause or a
	// forced re-mute). Refusals normally land within a frame or two; the margin
	// covers a busy main thread during section transitions.
	const UNMUTE_VERIFY_WINDOW = 1500;

	// Dispatched on document by sound-controller.js; detail { active, fromGesture }.
	const SOUND_EVENT = 'shanti-site:soundchange';

	const CLASS_LOADING = 'shanti-video--loading';
	const CLASS_BLOCKED = 'shanti-video--blocked';
	const PLAY_LABEL = 'Play video';

	const DEBUG = /[?&]videodebug=1(?:&|$)/.test(window.location.search);

	function log() {
		if (!DEBUG || !window.console) {
			return;
		}
		console.log.apply(console, ['[ShantiVideo]'].concat(Array.prototype.slice.call(arguments)));
	}

	function isMobileViewport() {
		return window.matchMedia('(max-width: 767px)').matches;
	}

	// The device-appropriate video URL. Reads the authored <source> list and picks
	// by each source's `media` query against the viewport — the browser ignores
	// `media` inside <video>, but we can honour it here. Falls back to the other
	// device's source, then to any plain src, then the first source.
	function activeVideoSrc(video) {
		const sources = video.querySelectorAll('source');
		if (sources.length) {
			const isMobile = isMobileViewport();
			let desktop = null;
			let mobile = null;
			sources.forEach(function (source) {
				const media = source.getAttribute('media') || '';
				const src = source.getAttribute('src');
				if (!src) {
					return;
				}
				if (media.indexOf('max-width') !== -1) {
					mobile = src;
				} else if (media.indexOf('min-width') !== -1) {
					desktop = src;
				} else if (desktop === null) {
					desktop = src; // unqualified source acts as the default (desktop)
				}
			});
			const chosen = isMobile ? (mobile || desktop) : (desktop || mobile);
			if (chosen) {
				return chosen;
			}
			return sources[0].getAttribute('src');
		}
		return video.getAttribute('src');
	}

	// Assign the device-appropriate file to video.src, called from attemptPlay at
	// the moment the wrapper intersects — never at setup. Off-screen videos are
	// left with no src, so with preload="none" the browser fetches nothing until a
	// video is actually about to play. No explicit load(): the play() that follows
	// in attemptPlay drives the fetch. Setting video.src makes it win over the
	// authored <source> list (which stays as a no-JS fallback). No-op when the src
	// already matches (a re-intersect).
	function pickSource(video) {
		const chosen = activeVideoSrc(video);
		if (!chosen || video.getAttribute('src') === chosen) {
			return;
		}
		video.setAttribute('src', chosen);
	}

	// Set a wrapper's poster from the source the browser will actually load:
	// the active video URL with `.mp4` swapped for `P.webp`.
	function setDynamicPoster(wrapper) {
		const video = wrapper.querySelector('video');
		const img = wrapper.querySelector('.si-video-poster img');
		if (!video || !img) {
			return;
		}
		const vid = activeVideoSrc(video);
		if (!vid) {
			return;
		}
		const poster = vid.replace(/\.mp4$/, 'P.webp');
		if (img.getAttribute('src') !== poster) {
			img.setAttribute('src', poster);
		}
	}

	// Wrappers currently intersecting. The source of truth for "is any video on
	// screen", which the background-track resume is keyed on.
	const videosOnScreen = new Set();

	// Per-wrapper record:
	//   { wrapper, video, awaitingStart, feedbackTimer, verify }
	// awaitingStart is true from a play request until that playback's 'playing';
	// verify is the cancel function of an unmute being verified, or null.
	const records = new WeakMap();

	// Set once the browser refuses an unmute that wasn't inside a gesture. For the
	// rest of the page session, videos start muted without another attempt (no
	// repeated pause/resume stutter); a tap still unmutes the on-screen video.
	let autoUnmuteRefused = false;

	function sound() {
		return window.ShantiSiteSound;
	}

	// --- Playback feedback (loading ring / tap-to-play) ---------------------

	function clearFeedbackTimer(rec) {
		if (rec.feedbackTimer) {
			clearTimeout(rec.feedbackTimer);
			rec.feedbackTimer = null;
		}
	}

	function setLoading(rec, on) {
		rec.wrapper.classList.toggle(CLASS_LOADING, on);
	}

	function setBlocked(rec, on) {
		rec.wrapper.classList.toggle(CLASS_BLOCKED, on);
	}

	// Hide all feedback and forget the pending start (playback began, or the
	// wrapper left the viewport).
	function resetFeedback(rec) {
		clearFeedbackTimer(rec);
		rec.awaitingStart = false;
		setLoading(rec, false);
		setBlocked(rec, false);
	}

	// Still waiting on data while on screen: a start that hasn't happened yet, or
	// a playing video that has run out of buffer.
	function needsLoadingRing(rec) {
		if (!videosOnScreen.has(rec.wrapper) || rec.wrapper.classList.contains(CLASS_BLOCKED)) {
			return false;
		}
		if (rec.awaitingStart) {
			return true;
		}
		return !rec.video.paused && rec.video.readyState < HAVE_FUTURE_DATA;
	}

	// Show the ring after START_FEEDBACK_DELAY if the video still needs it then.
	function armLoadingRing(rec) {
		clearFeedbackTimer(rec);
		rec.feedbackTimer = setTimeout(function () {
			rec.feedbackTimer = null;
			if (needsLoadingRing(rec)) {
				log('loading ring shown', rec.video.currentSrc || rec.video.getAttribute('src'));
				setLoading(rec, true);
			}
		}, START_FEEDBACK_DELAY);
	}

	// A play() promise was rejected. AbortError means the request was interrupted
	// (a pause or source change) — not a refusal, so it never shows the button.
	// NotAllowedError is the browser refusing playback: offer tap-to-play. Any
	// other failure leaves the poster up without a ring.
	function onPlayRejected(rec, err) {
		const name = err && err.name;
		log('play() rejected:', name);
		if (!videosOnScreen.has(rec.wrapper)) {
			return;
		}
		clearFeedbackTimer(rec);
		rec.awaitingStart = false;
		setLoading(rec, false);
		if (name === 'NotAllowedError') {
			log('autoplay refused — tap-to-play shown');
			setBlocked(rec, true);
		}
	}

	// Tap-to-play: runs inside the user's gesture, so play() is permitted even
	// where autoplay is refused, and sound follows the shared state.
	function playFromGesture(rec) {
		const video = rec.video;
		pickSource(video);
		setBlocked(rec, false);
		video.playsInline = true;
		video.volume = VIDEO_VOLUME;
		video.muted = !(ui.state.isSoundEnabled);
		rec.awaitingStart = true;
		armLoadingRing(rec);
		log('tap-to-play, muted =', video.muted);
		const withSound = !video.muted;
		const p = video.play();
		if (p && typeof p.then === 'function') {
			p.then(function () {
				ui.set({ isVideoPlaying: true });
			}).catch(function (err) {
				// Sound must never cost the playback: retry once muted.
				if (withSound && err && err.name === 'NotAllowedError' && videosOnScreen.has(rec.wrapper)) {
					log('unmuted tap-to-play refused — retrying muted');
					video.muted = true;
					lockSound();
					const again = video.play();
					if (again && typeof again.then === 'function') {
						again.catch(function (err2) {
							onPlayRejected(rec, err2);
						});
					}
					return;
				}
				onPlayRejected(rec, err);
			});
		}
	}

	// Emit the feedback layer into the wrapper (above the poster) and wire the
	// media events that drive it.
	function setupFeedback(wrapper, video) {
		const rec = {
			wrapper: wrapper,
			video: video,
			awaitingStart: false,
			feedbackTimer: null,
			verify: null
		};
		records.set(wrapper, rec);

		const status = document.createElement('div');
		status.className = 'shanti-video-status';
		status.innerHTML =
			'<span class="shanti-video-status__ring" aria-hidden="true"></span>' +
			'<button type="button" class="shanti-video-status__play" aria-label="' + PLAY_LABEL + '">' +
			'<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5v14l11-7z"/></svg>' +
			'</button>';
		wrapper.appendChild(status);

		status.querySelector('.shanti-video-status__play').addEventListener('click', function () {
			playFromGesture(rec);
		});

		video.addEventListener('playing', function () {
			wrapper.classList.add('is-playing');
			resetFeedback(rec);
		});

		// Mid-playback buffering. 'stalled' also fires on healthy connections, so
		// it only counts while the buffer is actually short.
		video.addEventListener('waiting', function () {
			if (videosOnScreen.has(wrapper) && !video.paused) {
				armLoadingRing(rec);
			}
		});
		video.addEventListener('stalled', function () {
			if (videosOnScreen.has(wrapper) && !video.paused && video.readyState < HAVE_FUTURE_DATA) {
				armLoadingRing(rec);
			}
		});

		// Buffer recovered without a fresh 'playing' — drop a pending/visible ring.
		video.addEventListener('timeupdate', function () {
			if (!rec.awaitingStart && !video.paused && video.readyState >= HAVE_FUTURE_DATA &&
				(rec.feedbackTimer || wrapper.classList.contains(CLASS_LOADING))) {
				clearFeedbackTimer(rec);
				setLoading(rec, false);
			}
		});

		// The file failed (network / decode): no ring over a poster that won't
		// turn into a video.
		video.addEventListener('error', function () {
			log('video error', video.error && video.error.code);
			clearFeedbackTimer(rec);
			rec.awaitingStart = false;
			setLoading(rec, false);
		});

		return rec;
	}

	// --- Sound propagation --------------------------------------------------

	function lockSound() {
		if (sound() && typeof sound().markLocked === 'function') {
			sound().markLocked();
		}
	}

	function overlayOpen() {
		const overlay = document.querySelector('.video-overlay');
		return !!(overlay && overlay.classList.contains('active'));
	}

	// A pause that only the browser's autoplay policy explains: the video is on
	// screen (leaving the viewport pauses it ourselves), the page is visible (a
	// backgrounded tab pauses media), the video overlay is closed (opening it
	// pauses the inline video) and the video hasn't ended.
	function isPolicyPause(rec) {
		return videosOnScreen.has(rec.wrapper) &&
			document.visibilityState === 'visible' &&
			!overlayOpen() &&
			!rec.video.ended;
	}

	function cancelVerify(rec) {
		if (rec.verify) {
			rec.verify();
		}
	}

	// The browser refused the unmute. Keep the video running muted — or offer
	// tap-to-play if even muted playback is refused — and tell the sound
	// controller the unlock didn't hold.
	function onUnmuteRefused(rec, reason) {
		const video = rec.video;
		log('unmute refused (' + reason + ') — continuing muted');
		autoUnmuteRefused = true;
		video.muted = true;
		lockSound();
		if (!videosOnScreen.has(rec.wrapper) || !video.paused) {
			return;
		}
		rec.awaitingStart = true;
		armLoadingRing(rec);
		const again = video.play();
		if (again && typeof again.then === 'function') {
			again.catch(function (err) {
				onPlayRejected(rec, err);
			});
		}
	}

	// Unmute a playing video and watch for a refusal for UNMUTE_VERIFY_WINDOW:
	// a policy pause, or the element coming back muted while sound is still
	// active and the video is on screen (our own mutes happen only after sound
	// turns off or the video leaves, so they never match). A pause that landed
	// unobserved is caught by the state check when the window closes.
	function verifiedUnmute(rec) {
		const video = rec.video;
		cancelVerify(rec);

		let timer = null;
		const onPause = function () {
			if (isPolicyPause(rec)) {
				done();
				onUnmuteRefused(rec, 'pause');
			}
		};
		const onVolume = function () {
			if (video.muted && ui.state.isSoundEnabled && videosOnScreen.has(rec.wrapper)) {
				done();
				onUnmuteRefused(rec, 're-muted');
			}
		};
		const done = function () {
			video.removeEventListener('pause', onPause);
			video.removeEventListener('volumechange', onVolume);
			clearTimeout(timer);
			if (rec.verify === done) {
				rec.verify = null;
			}
		};

		video.addEventListener('pause', onPause);
		video.addEventListener('volumechange', onVolume);
		timer = setTimeout(function () {
			const refused = video.paused && isPolicyPause(rec);
			done();
			if (refused) {
				onUnmuteRefused(rec, 'paused after window');
			} else {
				log('unmute held');
			}
		}, UNMUTE_VERIFY_WINDOW);
		rec.verify = done;

		log('unmute attempt');
		video.muted = false;
	}

	// Playback of an autoplayed video began. Layer sound on when it is active,
	// unless this session already saw the browser refuse an ungestured unmute.
	function afterStart(rec) {
		ui.set({ isVideoPlaying: true });
		if (!ui.state.isSoundEnabled || !videosOnScreen.has(rec.wrapper)) {
			return;
		}
		const activation = navigator.userActivation;
		if (autoUnmuteRefused || (activation && activation.hasBeenActive === false)) {
			log('starting muted — ungestured unmute not available this session');
			lockSound();
			return;
		}
		verifiedUnmute(rec);
	}

	// Sound state changed (toggle, loader button, first-gesture unlock, lock).
	// Dispatched synchronously, so a gesture-driven unmute runs inside the gesture.
	function onSoundChange(event) {
		const detail = (event && event.detail) || {};
		videosOnScreen.forEach(function (wrapper) {
			const rec = records.get(wrapper);
			if (!rec) {
				return;
			}
			if (!detail.active) {
				cancelVerify(rec);
				rec.video.muted = true;
				return;
			}
			if (detail.fromGesture && !rec.video.paused) {
				verifiedUnmute(rec);
			}
		});
	}

	// Attempt autoplay muted (the only autoplay Safari reliably allows), then
	// layer active sound on via afterStart. Arms the loading ring for the wait
	// until playback starts.
	function attemptPlay(rec) {
		const video = rec.video;

		// Assign the device-appropriate src now, not at setup: this is the first
		// moment the video is actually on screen and about to play, so it is the
		// first moment its file should be fetched. play() below drives the load.
		pickSource(video);

		video.muted = true;
		video.playsInline = true;
		video.volume = VIDEO_VOLUME;

		setBlocked(rec, false);
		rec.awaitingStart = true;
		armLoadingRing(rec);

		const p = video.play();
		if (!p || typeof p.then !== 'function') {
			// Older Safari: play() returns undefined. Assume it started.
			afterStart(rec);
			return;
		}
		p.then(function () {
			afterStart(rec);
		}).catch(function (err) {
			// Blocked with no prior gesture (iOS Low Power Mode / a per-site
			// Never-Auto-Play setting) → tap-to-play; interrupted → nothing.
			onPlayRejected(rec, err);
		});
	}

	function onIntersect(entries) {
		entries.forEach(function (entry) {
			const wrapper = entry.target;
			const rec = records.get(wrapper);
			if (!rec) {
				return;
			}
			const video = rec.video;

			if (entry.isIntersecting) {
				videosOnScreen.add(wrapper);

				attemptPlay(rec);

				// A video has the stage — duck the Home background track. This also
				// cancels any pending resume from a previous slide, so the track
				// can't blip on over this video.
				if (sound() && sound().duckBackground) {
					sound().duckBackground();
				}
			} else {
				videosOnScreen.delete(wrapper);
				cancelVerify(rec);
				resetFeedback(rec);
				video.muted = true;
				video.pause();
				ui.set({ isVideoPlaying: videosOnScreen.size > 0 });

				// Ask the sound controller to bring the track back after its grace
				// period, but only if no video is on screen when that timer fires.
				// Passing the predicate (not a snapshot) lets it re-check at fire
				// time, so a slide change — old video leaving as a new one arrives —
				// resolves correctly whichever intersect event lands first.
				if (sound() && sound().resumeBackgroundSoon) {
					sound().resumeBackgroundSoon(function () {
						return videosOnScreen.size === 0;
					});
				}
			}
		});
	}

	// True inside the Elementor editor's preview render. The page runs in a
	// preview IFRAME; the editor chrome that carries `elementor-editor-active` is
	// the PARENT frame, not this one — so check the parent's body first
	// (same-origin), then same-frame signals as a fallback.
	function isElementorEditor() {
		try {
			if (window.parent && window.parent !== window &&
				window.parent.document && window.parent.document.body &&
				window.parent.document.body.classList.contains('elementor-editor-active')) {
				return true;
			}
		} catch (e) {
			/* cross-origin parent — not the Elementor editor */
		}
		try {
			if (document.body && document.body.classList.contains('elementor-editor-active')) {
				return true;
			}
			if (window.elementorFrontend &&
				typeof window.elementorFrontend.isEditMode === 'function' &&
				window.elementorFrontend.isEditMode()) {
				return true;
			}
		} catch (e2) {
			/* no-op — fall through to normal playback */
		}
		return false;
	}

	// Editor-only: a centred play badge so a still poster is recognisable as a
	// video while editing. Idempotent; inline-styled so it needs no stylesheet.
	function addEditorBadge(wrapper) {
		const host = wrapper.querySelector('.si-video-poster') || wrapper;
		if (host.querySelector('.si-video-editor-badge')) {
			return;
		}
		const badge = document.createElement('div');
		badge.className = 'si-video-editor-badge';
		badge.setAttribute('aria-hidden', 'true');
		badge.style.cssText = [
			'position:absolute', 'top:50%', 'left:50%',
			'transform:translate(-50%,-50%)',
			'width:64px', 'height:64px', 'border-radius:50%',
			'background:rgba(0,0,0,0.45)',
			'display:flex', 'align-items:center', 'justify-content:center',
			'pointer-events:none', 'z-index:3'
		].join(';');
		badge.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
		host.appendChild(badge);
	}

	// In the Elementor editor: show each video's poster (JS-driven, so blank
	// otherwise) plus a play badge, so videos are identifiable while editing.
	// No playback and no video fetch — preload="none" stays as authored. Widgets
	// hydrate late, so keep applying as Elementor renders/re-renders them.
	function initEditor() {
		const apply = function () {
			document.querySelectorAll('.si-video-wrapper').forEach(function (wrapper) {
				setDynamicPoster(wrapper);
				addEditorBadge(wrapper);
			});
		};
		apply();
		if (typeof MutationObserver !== 'undefined') {
			let pending = null;
			const mo = new MutationObserver(function () {
				if (pending) {
					return;
				}
				pending = setTimeout(function () {
					pending = null;
					apply();
				}, 100);
			});
			mo.observe(document.documentElement, { childList: true, subtree: true });
		}
	}

	function init() {
		// Editor: show posters + a play badge; never play or fetch videos.
		if (isElementorEditor()) {
			initEditor();
			return;
		}

		// Playback needs the shared sound/ui state; without it, do nothing.
		if (!ui) {
			return;
		}

		document.addEventListener(SOUND_EVENT, onSoundChange);

		const observer = new IntersectionObserver(onIntersect, { threshold: 0.9 });
		const wrappers = document.querySelectorAll('.si-video-wrapper');

		// Per-wrapper setup that costs no bandwidth: re-assert preload="none" / no
		// autoplay so nothing loads up front, emit the feedback layer, and observe
		// the wrapper for autoplay. The device source is assigned only on intersect
		// (attemptPlay → pickSource), so an off-screen video is left with no src and
		// fetches nothing. The POSTER is set separately, on the ±1 window below, so
		// off-screen posters don't load up front either.
		wrappers.forEach(function (wrapper) {
			const video = wrapper.querySelector('video');
			if (!video) {
				return;
			}
			// Re-assert the markup so a stray autoplay/preload can't drag the whole
			// video payload in up front and starve the LCP image of bandwidth.
			video.preload = 'none';
			video.autoplay = false;
			video.playsInline = true;
			setupFeedback(wrapper, video);
			observer.observe(wrapper);
		});

		const sections = document.querySelectorAll('.section');
		const hasScrollSystem = sections.length &&
			window.EventEmitter && typeof window.EventEmitter.on === 'function';

		if (hasScrollSystem) {
			// Wrappers outside any section (e.g. a hero video) — poster eager, so
			// the first thing on screen never waits on JS timing.
			wrappers.forEach(function (wrapper) {
				if (!wrapper.closest('.section')) {
					setDynamicPoster(wrapper);
				}
			});

			// In-section posters load on the ±1 window, exactly like the images:
			// ready one section before arrival, off the initial payload otherwise.
			// Index into the scroll system's own post-loader list (same array the
			// virtualiser uses) so we never set a poster on a section it still
			// holds content-visibility:hidden.
			const loadWindowPosters = function (active) {
				const ss = window.ScrollSystem;
				const list = (ss && ss.state && ss.state.sections && ss.state.sections.length)
					? ss.state.sections
					: sections;
				[active - 1, active, active + 1].forEach(function (i) {
					if (i >= 0 && i < list.length) {
						list[i].querySelectorAll('.si-video-wrapper').forEach(setDynamicPoster);
					}
				});
			};

			const onChange = function (data) {
				loadWindowPosters(data && typeof data.newSection === 'number' ? data.newSection : 0);
			};

			const start = (window.ScrollSystem && window.ScrollSystem.state &&
				typeof window.ScrollSystem.state.activeSection === 'number')
				? window.ScrollSystem.state.activeSection : 0;
			loadWindowPosters(start);

			window.EventEmitter.on('onStartChangingSection', onChange);
			window.EventEmitter.on('sectionChanged', onChange);
			return;
		}

		// Non-scroll pages: load each poster as its wrapper approaches (a wide
		// margin so it is ready before the 0.9 autoplay threshold fires).
		if (typeof IntersectionObserver === 'undefined') {
			wrappers.forEach(setDynamicPoster);
			return;
		}
		const posterIo = new IntersectionObserver(function (entries) {
			entries.forEach(function (entry) {
				if (!entry.isIntersecting) {
					return;
				}
				setDynamicPoster(entry.target);
				posterIo.unobserve(entry.target);
			});
		}, { rootMargin: '300px 0px' });
		wrappers.forEach(function (wrapper) {
			posterIo.observe(wrapper);
		});
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiSiteVideoController = { init: init };
})();