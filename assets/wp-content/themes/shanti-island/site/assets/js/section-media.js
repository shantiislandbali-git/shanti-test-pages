/**
 * section-media.js — scroll-aware lazy loader for PLAIN section images.
 *
 * Companion to blur-image.js, deliberately independent. blur-image.js owns the
 * SVG blur-up defs; this owns ordinary <img>/<picture> that must defer on the
 * fullpage-scroll layout, where native loading="lazy" cannot work: every
 * off-screen section is stacked one viewport down at the SAME offset, so the
 * browser's viewport heuristic loads them all at once. The reliable signal on
 * this layout is the scroll system's ±1 section window, so we reuse it here —
 * container-agnostic: a section may hold one image, a slider, or a carousel; we
 * load every deferred image inside it, not per slide.
 *
 * Opt-in contract (the data-attribute is the marker — nothing else is touched):
 *
 *   <picture class="si-media si-media--full-screen">
 *     <source media="(max-width: 767px)" data-srcset="…-Img001m.webp">
 *     <img data-src="…-Img001.webp"
 *          src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
 *          alt="…" width="1920" height="1080" decoding="async">
 *   </picture>
 *
 * Rules: put the real URLs in data-src / data-srcset; give the <img> a 1×1
 * transparent placeholder `src` (no broken-image icon before load, and the
 * width/height keep the box's aspect ratio so there is no layout shift); do NOT
 * use loading="lazy". Images that must stay eager (e.g. the section-1 hero) keep
 * a real `src` and no data-src, so this controller ignores them entirely.
 *
 * When a section enters the ±1 window (previous / active / next) each deferred
 * image inside it is promoted once — data-srcset → srcset on every <source>
 * first, then data-src → src on the <img>, so the browser re-runs <picture>
 * selection. Section indices come from window.ScrollSystem.state.sections
 * (post-loader reslice) — the same list the virtualiser uses — so we never set
 * src on a section the virtualiser still holds content-visibility:hidden (a
 * hidden subtree never fetches). Responsive selection is native to <picture>,
 * so there is no breakpoint bookkeeping here.
 *
 * Non-scroll pages: IntersectionObserver fallback. Elementor editor: eager-load
 * everything (sectionChanged never fires while editing) and keep loading late
 * or re-rendered widgets.
 *
 * Self-gating: if a page has no data-src images, init returns immediately.
 *
 * @global ShantiSiteSectionMedia
 */
(function () {
	'use strict';

	// Promote one <img data-src> or <source data-srcset> to its real attribute,
	// once. Idempotent via the __mediaLoaded flag.
	function promote(el) {
		if (!el || el.__mediaLoaded) {
			return;
		}
		var srcset = el.getAttribute('data-srcset');
		var src = el.getAttribute('data-src');
		if (srcset) {
			el.setAttribute('srcset', srcset);
		}
		if (src) {
			el.setAttribute('src', src);
		}
		if (srcset || src) {
			el.__mediaLoaded = true;
		}
	}

	// Load every deferred image inside one container. <source>s first, so the
	// browser has candidates before the <img> src triggers <picture> selection.
	function loadContainer(el) {
		if (!el || !el.querySelectorAll) {
			return;
		}
		el.querySelectorAll('source[data-srcset]').forEach(promote);
		el.querySelectorAll('img[data-src]').forEach(promote);
	}

	// A container OR a bare deferred image (IntersectionObserver target).
	function loadTarget(el) {
		if (el && el.matches &&
			(el.matches('img[data-src]') || el.matches('source[data-srcset]'))) {
			promote(el);
			return;
		}
		loadContainer(el);
	}

	function loadEverything() {
		document.querySelectorAll('source[data-srcset]').forEach(promote);
		document.querySelectorAll('img[data-src]').forEach(promote);
	}

	// True inside the Elementor editor's preview render. The page runs in a
	// preview IFRAME; the editor chrome that carries `elementor-editor-active`
	// is the PARENT frame, not this one — so check the parent's body first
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
			/* no-op — fall through to the normal lazy paths */
		}
		return false;
	}

	function init() {
		// Editor FIRST, before the self-gate below: Elementor hydrates HTML
		// widgets progressively, so at init there may be zero data-src images yet.
		// Self-gating here would return before wiring the observer, and it would
		// never run again once the slides appear. sectionChanged never fires while
		// editing either, so load everything up front and keep loading anything
		// Elementor renders or re-renders.
		if (isElementorEditor()) {
			loadEverything();
			if (typeof MutationObserver !== 'undefined') {
				var moPending = null;
				var mo = new MutationObserver(function () {
					if (moPending) {
						return;
					}
					moPending = setTimeout(function () {
						moPending = null;
						loadEverything();
					}, 100);
				});
				mo.observe(document.documentElement, { childList: true, subtree: true });
			}
			return;
		}

		var pending = document.querySelectorAll('img[data-src], source[data-srcset]');
		if (!pending.length) {
			return;
		}

		var sections = document.querySelectorAll('.section');
		var hasScrollSystem = sections.length &&
			window.EventEmitter && typeof window.EventEmitter.on === 'function';

		if (hasScrollSystem) {
			// Deferred images outside any section aren't scroll-managed — load now.
			pending.forEach(function (el) {
				if (!el.closest('.section')) {
					promote(el);
				}
			});

			// Load the active section plus its immediate neighbours (previous for
			// scrolling back, next preloaded before arrival). Index into the scroll
			// system's OWN post-loader list, read at call time — the same array
			// `newSection` and the virtualiser use. Indexing our own
			// querySelectorAll('.section') would drift by the loader's reslice
			// offset, so we'd set src on a section the virtualiser still holds
			// content-visibility:hidden and it wouldn't fetch until arrival.
			var loadWindow = function (active) {
				var ss = window.ScrollSystem;
				var list = (ss && ss.state && ss.state.sections && ss.state.sections.length)
					? ss.state.sections
					: sections;
				[active - 1, active, active + 1].forEach(function (i) {
					if (i >= 0 && i < list.length) {
						loadContainer(list[i]);
					}
				});
			};

			var onChange = function (data) {
				loadWindow(data && typeof data.newSection === 'number' ? data.newSection : 0);
			};

			var start = (window.ScrollSystem && window.ScrollSystem.state &&
				typeof window.ScrollSystem.state.activeSection === 'number')
				? window.ScrollSystem.state.activeSection : 0;
			loadWindow(start);

			// onStartChangingSection fires when the move begins and the virtualiser
			// renders the incoming section, so it is the earliest that section can
			// start downloading; sectionChanged is the settle backstop.
			window.EventEmitter.on('onStartChangingSection', onChange);
			window.EventEmitter.on('sectionChanged', onChange);
			return;
		}

		// Non-scroll pages: lazy via IntersectionObserver.
		if (typeof IntersectionObserver === 'undefined') {
			loadEverything();
			return;
		}
		var io = new IntersectionObserver(function (entries) {
			entries.forEach(function (entry) {
				if (!entry.isIntersecting) {
					return;
				}
				loadTarget(entry.target);
				io.unobserve(entry.target);
			});
		}, { rootMargin: '300px 0px' });
		pending.forEach(function (el) {
			io.observe(el.closest('.section') || el);
		});
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}

	window.ShantiSiteSectionMedia = { init: init };
})();