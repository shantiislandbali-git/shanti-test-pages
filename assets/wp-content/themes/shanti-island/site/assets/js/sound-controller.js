/**
 * Sound controller — the site-wide mute/unmute system for videos, and the owner
 * of the page background track's playback behaviour.
 *
 * Clicking any `.sound-toggle` flips sound on/off, toggles `.is-muted` on each
 * `.sound-toggle` wrapper (which drives the icon swap in CSS), and persists the
 * choice in localStorage so it carries across pages. Turning sound off mutes
 * every video. Turning it on unmutes videos outside `.si-video-wrapper` (the
 * video overlay) directly; the wrapper videos belong to the video controller,
 * which receives the change through the `shanti-site:soundchange` event.
 *
 * Cross-page persistence + the autoplay constraint:
 *   Browsers block autoplay-with-sound and pause a muted-autoplaying video that
 *   is unmuted without user activation, so a video must start muted on every
 *   load regardless of the saved preference. We therefore separate two things:
 *     - soundPref  the user's saved choice (persisted)
 *     - active     soundPref AND audio has been unlocked by a real user gesture
 *                  in this page session
 *   `uiState.isSoundEnabled` mirrors `active` (the state the video controller
 *   reads), and the icon shows `active`. On a fresh load videos stay muted and
 *   the icon shows muted; the saved preference takes effect on the first real
 *   gesture. What counts as that gesture:
 *     - a click on the sound toggle or the Home loader button (setEnabled);
 *     - a tap anywhere — a touchend whose finger moved no more than TAP_SLOP.
 *       A swipe (how the scroll system changes sections on touch screens) is not
 *       a gesture the browser honours for sound, so it never unlocks;
 *     - a click or keydown the browser reports as user activation
 *       (navigator.userActivation.isActive; without that API, any click and any
 *       keydown except Escape / a lone modifier).
 *   Events on the sound controls themselves are left to their own handlers, so
 *   a tap on the toggle is one on/off decision, not an unlock plus a flip.
 *
 *   When the browser still refuses an unmute, the video controller calls
 *   markLocked(): sound goes back to inactive (the icon shows muted, the saved
 *   preference is untouched) and the gesture listeners re-arm, so the next tap
 *   turns sound on inside that tap.
 *
 *   `shanti-site:soundchange` is dispatched on document, synchronously, with
 *   detail { active, fromGesture } every time the state is applied — so an
 *   unmute requested by a gesture runs inside that gesture.
 *
 * Background track (`bgAudio`):
 *   This controller owns *how* the page background track plays — its fade,
 *   ducking under videos, and the grace-delayed resume. Two callers drive it:
 *     - the sound toggle / gesture unlock, via apply();
 *     - the video controller, via the exposed duckBackground() /
 *       resumeBackgroundSoon() so it never has to touch bgAudio itself.
 *   `duckBackground()` fades the track out under a video; `resumeBackgroundSoon()`
 *   brings it back after a short grace period, but only if the caller's predicate
 *   still says it's clear when the timer fires — so a slider moving between two
 *   videos never blips the track on in the gap between them.
 *
 *   `bgAudio` is a page global created by the page's bg-music.js (Home and
 *   Islands Bali). Elsewhere it is undefined and every background helper no-ops.
 *
 *   Level + fades run through a Web Audio GainNode, not HTMLMediaElement.volume,
 *   so they work on iOS (which ignores scripted .volume). This requires the track
 *   to be same-origin or CORS-enabled (crossorigin on the <audio> + the host
 *   sending Access-Control-Allow-Origin) — a cross-origin file without CORS is
 *   silenced by createMediaElementSource, so the code detects that case and falls
 *   back to plain .volume rather than going quiet (desktop keeps working; iOS
 *   just loses the ramp + level separation until CORS is in place).
 *
 * Debugging: `?videodebug=1` on the page URL logs unlock / lock decisions to
 * the console (shared flag with the video controller).
 *
 * Depends on ui-state.js (window.ShantiSiteUiState), loaded in the head.
 *
 * @namespace window.ShantiSiteSound
 */
(function () {
	'use strict';

	const ui = window.ShantiSiteUiState;
	if (!ui) {
		return;
	}

	const STORAGE_KEY = 'soundEnabled';

	// Dispatched on document whenever the sound state is applied.
	const SOUND_EVENT = 'shanti-site:soundchange';

	// Max finger travel (px, each axis) for a touchend to count as a tap.
	const TAP_SLOP = 10;

	const MODIFIER_KEYS = ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn'];

	const DEBUG = /[?&]videodebug=1(?:&|$)/.test(window.location.search);

	function log() {
		if (!DEBUG || !window.console) {
			return;
		}
		console.log.apply(console, ['[ShantiSound]'].concat(Array.prototype.slice.call(arguments)));
	}

	// Background-track tuning.
	const BG_VOLUME = 0.35; // background level for the music track (0–1),
	// deliberately below the videos (which play at full volume). This is the one
	// knob that separates the two — tune to taste for your track's loudness.
	const FADE_MS = 600; // volume ramp length
	const BG_RESUME_DELAY = 1000; // grace period bridging one video leaving and the
	// next arriving; must be longer than the gap between two slides' intersect events

	let soundPref = readPref();
	let unlocked = false;
	let touchStart = null; // { x, y } of the touch in progress, for tap detection

	let bgResumeTimer = null; // pending grace-delayed resume
	let audioCtx = null; // Web Audio context for the bg track (lazily created)
	let bgGain = null; // gain node the fades run on (works on iOS, unlike .volume)
	let bgGraphReady = false; // media-element source wired into the graph
	let bgFadeDoneTimer = null; // fires a ramp's onDone callback when it finishes

	function readPref() {
		try {
			return localStorage.getItem(STORAGE_KEY) === 'true';
		} catch (e) {
			return false;
		}
	}

	function writePref(value) {
		try {
			localStorage.setItem(STORAGE_KEY, value ? 'true' : 'false');
		} catch (e) {
			/* storage unavailable — preference simply won't persist */
		}
	}

	function updateIcon() {
		const muted = !(soundPref && unlocked);
		document.querySelectorAll('.sound-toggle').forEach(function (el) {
			el.classList.toggle('is-muted', muted);
		});
	}

	// --- Background track (pages with bg-music.js; guarded) -----------------
	// Volume + fades run through a Web Audio GainNode rather than
	// HTMLMediaElement.volume, because iOS Safari ignores scripted .volume. A
	// GainNode's gain IS scriptable on iOS, so the fade and the BG_VOLUME level
	// separation work there too, and the ramp is sample-accurate on the audio
	// thread. Falls back to .volume when Web Audio is unavailable or the track
	// can't be routed safely (see bgAudioCorsSafe).

	function hasBgAudio() {
		return typeof bgAudio !== 'undefined' && bgAudio;
	}

	// createMediaElementSource silences cross-origin audio that lacks CORS (the
	// element becomes "tainted" and Web Audio outputs nothing). Only route through
	// the graph when that can't happen — same-origin, or crossorigin set on the
	// <audio>. Otherwise stay on plain .volume: correct on desktop, and on iOS it
	// just won't fade/separate rather than going silent.
	function bgAudioCorsSafe() {
		try {
			const src = bgAudio.currentSrc || bgAudio.src;
			if (!src) {
				return true;
			}
			if (new URL(src, window.location.href).origin === window.location.origin) {
				return true;
			}
			return bgAudio.crossOrigin === 'anonymous' || bgAudio.crossOrigin === 'use-credentials';
		} catch (e) {
			return true;
		}
	}

	// Build the gain graph once and resume the context. Called from within the
	// unlock gesture, so resume() is permitted. Returns true when the gain graph
	// is usable; false means callers fall back to .volume.
	function ensureBgGraph() {
		if (!hasBgAudio()) {
			return false;
		}
		const Ctx = window.AudioContext || window.webkitAudioContext;
		if (!Ctx || !bgAudioCorsSafe()) {
			return false;
		}
		if (!audioCtx) {
			try {
				audioCtx = new Ctx();
			} catch (e) {
				return false;
			}
		}
		if (!bgGraphReady) {
			try {
				const source = audioCtx.createMediaElementSource(bgAudio);
				bgGain = audioCtx.createGain();
				bgGain.gain.value = 0; // silent; fades bring it up
				source.connect(bgGain);
				bgGain.connect(audioCtx.destination);
				bgAudio.volume = 1; // element passes full signal; the gain sets the level
				bgGraphReady = true;
			} catch (e) {
				return bgGraphReady;
			}
		}
		if (audioCtx.state === 'suspended') {
			audioCtx.resume().catch(function () {});
		}
		return bgGraphReady;
	}

	// Ramp the bg level to `to` over FADE_MS, then run `onDone`. Via the GainNode
	// when available (sample-accurate, works on iOS), else an instant .volume set.
	// Every call cancels the previous ramp so interruptions reverse cleanly.
	function fadeBackground(to, onDone) {
		if (!hasBgAudio()) {
			return;
		}
		if (bgFadeDoneTimer) {
			clearTimeout(bgFadeDoneTimer);
			bgFadeDoneTimer = null;
		}
		if (ensureBgGraph() && bgGain && audioCtx) {
			const now = audioCtx.currentTime;
			const gain = bgGain.gain;
			gain.cancelScheduledValues(now);
			gain.setValueAtTime(gain.value, now); // anchor at the live value
			gain.linearRampToValueAtTime(to, now + FADE_MS / 1000);
			if (onDone) {
				bgFadeDoneTimer = setTimeout(function () {
					bgFadeDoneTimer = null;
					onDone();
				}, FADE_MS);
			}
			return;
		}
		// Fallback: no Web Audio / unsafe to route — instant level (iOS ignores this).
		bgAudio.volume = Math.min(1, Math.max(0, to));
		if (onDone) {
			onDone();
		}
	}

	// Start (or keep) the track playing and bring it up to BG_VOLUME. Cancels any
	// pending resume, since we're playing now.
	function playBackgroundFaded() {
		if (!hasBgAudio()) {
			return;
		}
		if (bgResumeTimer) {
			clearTimeout(bgResumeTimer);
			bgResumeTimer = null;
		}
		const graphed = ensureBgGraph(); // route through the gain (at 0) before audio
		// starts, so it never blips at full volume before the graph engages
		if (bgAudio.paused) {
			if (!graphed) {
				bgAudio.volume = 0; // fallback path only: start silent to avoid a blip
			}
			bgAudio.play().then(function () {
				fadeBackground(BG_VOLUME);
			}).catch(function () {});
		} else {
			fadeBackground(BG_VOLUME);
		}
		ui.set({ isBgAudioPlaying: true });
	}

	// A video wants the stage — fade the track out and pause it. Cancels any
	// pending resume so a timer from a previous transition can't fire over the
	// video. No-op fade when it's already paused (e.g. on first load).
	function duckBackground() {
		if (!hasBgAudio()) {
			return;
		}
		if (bgResumeTimer) {
			clearTimeout(bgResumeTimer);
			bgResumeTimer = null;
		}
		if (bgAudio.paused) {
			if (bgFadeDoneTimer) {
				clearTimeout(bgFadeDoneTimer);
				bgFadeDoneTimer = null;
			}
			ui.set({ isBgAudioPlaying: false });
			return;
		}
		fadeBackground(0, function () {
			bgAudio.pause();
		});
		ui.set({ isBgAudioPlaying: false });
	}

	// A video left — resume the track after a grace period, but only if
	// `shouldResume()` still holds when the timer actually fires (i.e. no other
	// video came on screen in the meantime) and sound is still enabled.
	function resumeBackgroundSoon(shouldResume) {
		if (!hasBgAudio()) {
			return;
		}
		if (bgResumeTimer) {
			clearTimeout(bgResumeTimer);
		}
		bgResumeTimer = setTimeout(function () {
			bgResumeTimer = null;
			if (
				(typeof shouldResume !== 'function' || shouldResume()) &&
				ui.state.isSoundEnabled &&
				hasBgAudio()
			) {
				playBackgroundFaded();
			}
		}, BG_RESUME_DELAY);
	}

	// Reconciles the DOM + state to the current (soundPref, unlocked) pair.
	// `fromGesture` is true only when called inside a real user gesture; only
	// then are videos unmuted here. Muting is always safe and always applied.
	function apply(fromGesture) {
		const active = soundPref && unlocked;

		ui.set({ isSoundEnabled: active });

		document.querySelectorAll('video').forEach(function (video) {
			if (!active) {
				video.muted = true;
				return;
			}
			// Wrapper videos are unmuted by the video controller (via the event
			// below), which verifies the result.
			if (fromGesture && !video.closest('.si-video-wrapper')) {
				video.muted = false;
			}
		});

		updateIcon();

		document.dispatchEvent(new CustomEvent(SOUND_EVENT, {
			detail: { active: active, fromGesture: !!fromGesture }
		}));

		// Background track: play (faded) when sound is active and nothing is on
		// screen; otherwise duck it. Both paths run through the same helpers the
		// video controller uses, so there's one source of truth for the track.
		if (active && !ui.state.isVideoPlaying) {
			playBackgroundFaded();
		} else {
			duckBackground();
		}
	}

	function setEnabled(value) {
		soundPref = !!value;
		writePref(soundPref);
		unlocked = true; // an explicit choice is itself a user gesture
		removeGestureListeners();
		apply(true);
	}

	function toggle() {
		// Flip the EFFECTIVE state (what the icon shows), not raw soundPref.
		// On a fresh load with sound saved-on, soundPref is already true but
		// audio is still locked and the icon shows muted; keying off soundPref
		// alone would turn a just-shown "muted" icon OFF on the first click.
		setEnabled(!(soundPref && unlocked));
	}

	// The Home loader "begin" button: entering the experience always turns sound
	// ON — persists the pref, unlocks audio, unmutes, starts the track. A force,
	// never a toggle, so a returning visitor who left muted still enters with
	// sound, and a stray double-fire can't flip it back off (setEnabled(true) is
	// idempotent).
	function enableSound() {
		setEnabled(true);
	}

	// The sound toggle / loader button decide the state themselves (setEnabled);
	// a gesture on them must not also unlock, or one tap becomes unlock + flip.
	function isOwnControl(target) {
		const el = target && (target.nodeType === 1 ? target : target.parentElement);
		return !!(el && el.closest && el.closest('.sound-toggle, .loader-button'));
	}

	function onTouchStart(event) {
		const touch = event.touches && event.touches[0];
		touchStart = touch ? { x: touch.clientX, y: touch.clientY } : null;
	}

	function isTap(event) {
		const touch = event.changedTouches && event.changedTouches[0];
		if (!touch || !touchStart) {
			return false;
		}
		return Math.abs(touch.clientX - touchStart.x) <= TAP_SLOP &&
			Math.abs(touch.clientY - touchStart.y) <= TAP_SLOP;
	}

	// Whether this event is a gesture the browser honours for starting sound.
	function isGenuineGesture(event) {
		if (event.type === 'touchend') {
			return isTap(event);
		}
		const activation = navigator.userActivation;
		if (activation && typeof activation.isActive === 'boolean') {
			return activation.isActive;
		}
		if (event.type === 'keydown') {
			return event.key !== 'Escape' && MODIFIER_KEYS.indexOf(event.key) === -1;
		}
		return true;
	}

	// Gesture audio unlock — lets a saved "on" preference take effect.
	function onGesture(event) {
		if (unlocked) {
			removeGestureListeners();
			return;
		}
		if (event && isOwnControl(event.target)) {
			return;
		}
		if (!event || !isGenuineGesture(event)) {
			log('not an unlocking gesture:', event && event.type);
			return;
		}
		unlocked = true;
		removeGestureListeners();
		log('audio unlocked by', event.type);
		// Build + resume the audio graph now, inside this real user gesture, so the
		// context is born "running". Creating it lazily later can land in a
		// non-gesture call stack — a resume-after-video timer, or a scroll-driven
		// video duck — which trips Chrome's "AudioContext was not allowed to start"
		// warning. No-ops without bgAudio / Web Audio.
		ensureBgGraph();
		// Applied synchronously so the unmute and the track start run inside this
		// gesture. The sound controls are excluded above, so there is no competing
		// toggle handler to wait for.
		apply(true);
	}

	// The browser refused an unmute that this state allowed (called by the video
	// controller): sound is not actually available until the next real gesture.
	function markLocked() {
		if (!unlocked) {
			return;
		}
		unlocked = false;
		log('sound locked until the next tap');
		addGestureListeners();
		apply(false);
	}

	// Listen on click / keydown / touchend — the events that grant user
	// activation (pointerdown does not always count for AudioContext). They stay
	// attached until a genuine gesture unlocks, since a swipe's touchend doesn't.
	function addGestureListeners() {
		document.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
		document.addEventListener('click', onGesture);
		document.addEventListener('keydown', onGesture);
		document.addEventListener('touchend', onGesture);
	}

	function removeGestureListeners() {
		document.removeEventListener('touchstart', onTouchStart, { capture: true });
		document.removeEventListener('click', onGesture);
		document.removeEventListener('keydown', onGesture);
		document.removeEventListener('touchend', onGesture);
		touchStart = null;
	}

	function init() {
		const loaderButton = document.querySelector('.loader-button');

		document.querySelectorAll('.sound-toggle').forEach(function (el) {
			// The loader forces sound ON (below); never also wire it to toggle, or
			// the two handlers fight and cancel out (on → off).
			if (el === loaderButton) {
				return;
			}
			el.addEventListener('click', toggle);
		});

		// Home loader "begin" button (absent elsewhere): always enters with sound on.
		if (loaderButton) {
			loaderButton.addEventListener('click', enableSound);
		}

		addGestureListeners();
		apply(false); // initial state: icon + videos muted until a real gesture
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiSiteSound = {
		toggle: toggle,
		setEnabled: setEnabled,
		enable: enableSound, // force sound ON (the loader / "begin" action)
		isEnabled: function () {
			return soundPref;
		},
		// The browser refused an unmute — show muted and wait for the next tap.
		markLocked: markLocked,
		// Background-track seam for the video controller (and the future Home
		// background-music module). No-ops where bgAudio isn't present.
		duckBackground: duckBackground,
		resumeBackgroundSoon: resumeBackgroundSoon
	};
})();