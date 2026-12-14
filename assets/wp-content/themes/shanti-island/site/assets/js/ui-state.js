/**
 * UI state — shared client-side state for the public site's media experience.
 *
 * A tiny in-memory store of the flags that the video controller, sound toggle,
 * and background-audio logic coordinate through:
 *   - isSoundEnabled    sound is currently active (drives video.muted)
 *   - isBgAudioPlaying  the Home background track is playing
 *   - isBgAudioBlocked  the browser blocked background audio (no gesture yet)
 *   - isVideoPlaying    a video is currently playing in the viewport
 *
 * Loaded in the head, site-wide, ahead of every consumer so the global is always
 * present when other scripts run. Exposed three ways:
 *   - window.ShantiSiteUiState  canonical { state, set } handle for new code
 *   - window.uiState            bare-name compatibility for existing scripts
 *   - window.setUIState         "
 *
 * The stored sound preference (localStorage 'soundEnabled') is intentionally NOT
 * applied here. Browsers block autoplay-with-sound, so a video must start muted
 * regardless of the saved choice; the sound controller reads the preference and
 * applies it on the first user gesture. Keeping this file storage-agnostic keeps
 * that policy in one place.
 *
 * @namespace window.ShantiSiteUiState
 */
(function () {
	'use strict';

	const defaultUIState = {
		isSoundEnabled: false,
		isBgAudioPlaying: false,
		isBgAudioBlocked: false,
		isVideoPlaying: false
	};

	const uiState = Object.assign({}, defaultUIState);

	function setUIState(props) {
		Object.assign(uiState, props);
	}

	// Canonical handle for new code.
	window.ShantiSiteUiState = { state: uiState, set: setUIState };

	// Compatibility aliases — the existing Elementor scripts (video observers,
	// sound) reference these bare names; keep them until those scripts migrate.
	window.uiState = uiState;
	window.setUIState = setUIState;
})();