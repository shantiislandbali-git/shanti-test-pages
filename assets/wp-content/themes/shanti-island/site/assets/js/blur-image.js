/**
 * Blur images.
 *
 * Behaviours for the SVG blur-image effect:
 *   1. Sets the SVG `feGaussianBlur stdDeviation` per device (lighter on mobile).
 *   2. On touch (no hover), tapping a `.si-card-stack .card` toggles `.active`
 *      on its `.blur-image-container` to reveal the blur/scale effect.
 *   3. Responsive, per-section blur `<image>` loading. SVG `<image>` has no
 *      srcset, and the shared top-of-page defs would otherwise fetch EVERY image
 *      (desktop files, on every device) on load. So the `<image>` defs carry NO
 *      `href` — only `data-src-desktop` / `data-src-mobile` — and nothing fetches
 *      until this script sets an `href`, in the current device version.
 *
 *      On the fullpage scroll pages, WHEN to load is driven by the scroll
 *      system's own `sectionChanged` signal, not an IntersectionObserver: the
 *      system moves sections with transforms and virtualizes them, so a viewport
 *      observer reports many sections as "intersecting" at once and loads them
 *      all up front. Instead we load a section's images when it becomes active,
 *      plus its immediate neighbours (so the next section is ready before you
 *      scroll to it). Pages without the scroll system fall back to a lazy
 *      IntersectionObserver.
 *
 *      In the Elementor editor the scroll system loads but never fires
 *      `sectionChanged` (nothing scroll-navigates while editing), so the lazy
 *      ±1 window would leave every non-adjacent section blank. `isElementorEditor()`
 *      detects that context and eager-loads every referenced image up front, so
 *      the layout is fully visible to edit. The frontend stays lazy.
 *
 * @namespace window.ShantiSiteBlurImage
 */
(function () {
	'use strict';

	var mq = window.matchMedia('(max-width: 767px)');

	function updateBlur() {
		var value = mq.matches ? 5 : 10;
		document.querySelectorAll('.blur-image feGaussianBlur').forEach(function (fe) {
			fe.setAttribute('stdDeviation', value);
		});
	}

	// The device URL for an <image> def (falls back to desktop when no mobile).
	function chosenSrc(def) {
		var mobile = def.getAttribute('data-src-mobile');
		if (mq.matches && mobile) {
			return mobile;
		}
		return def.getAttribute('data-src-desktop') || '';
	}

	function isResponsiveImageDef(el) {
		return !!el && el.tagName && el.tagName.toLowerCase() === 'image' &&
			(el.hasAttribute('data-src-desktop') || el.hasAttribute('data-src-mobile'));
	}

	// Point an <image> def at its device source — this is what triggers the fetch.
	// If the chosen file fails to load — e.g. a mobile-only version that isn't
	// uploaded yet — fall back to the desktop source so the frame isn't left blank.
	function loadDef(def) {
		var src = chosenSrc(def);
		if (!src || def.getAttribute('href') === src) {
			return;
		}
		var desktop = def.getAttribute('data-src-desktop') || '';
		if (desktop && desktop !== src && !def.__blurFallbackBound) {
			def.__blurFallbackBound = true;
			def.addEventListener('error', function () {
				if (def.getAttribute('href') !== desktop) {
					def.setAttribute('href', desktop);
				}
			});
		}
		def.setAttribute('href', src);
	}

	// iOS Safari (WebKit) doesn't re-render a <use> when its referenced element
	// gains an href after first paint — the instance stays blank. Removing and
	// re-inserting the <use> in place rebuilds its shadow tree so the now-loaded
	// image appears. Harmless where the engine already updates live (Chrome/FF).
	function refreshUse(use) {
		var parent = use.parentNode;
		if (!parent) {
			return;
		}
		var next = use.nextSibling;
		parent.removeChild(use);
		parent.insertBefore(use, next);
	}

	// Resolve a .blur-image's <use> refs to their shared <image> defs and load them.
	function loadReferenced(svg) {
		svg.querySelectorAll('use').forEach(function (use) {
			var ref = use.getAttribute('href') || use.getAttribute('xlink:href');
			if (!ref || ref.charAt(0) !== '#') {
				return;
			}
			var def = document.getElementById(ref.slice(1));
			if (!isResponsiveImageDef(def)) {
				return;
			}
			loadDef(def);
			// Once the def has an href, rebuild this <use> once so WebKit shows it.
			if (def.getAttribute('href') && !use.__blurRefreshed) {
				use.__blurRefreshed = true;
				refreshUse(use);
			}
		});
	}

	// Load every .blur-image inside one section element.
	function loadSection(sectionEl) {
		if (!sectionEl) {
			return;
		}
		sectionEl.querySelectorAll('.blur-image').forEach(loadReferenced);
	}

	// Load only the `--soft` blur placeholders referenced inside one .blur-image.
	// The soft images are tiny; loading them up front means a section shows its
	// blur immediately, while the full-resolution image below stays deferred to
	// the ±1 window — so a section is never an empty box before its image lands.
	function loadSoftReferenced(svg) {
		svg.querySelectorAll('use').forEach(function (use) {
			var ref = use.getAttribute('href') || use.getAttribute('xlink:href');
			if (!ref || ref.charAt(0) !== '#' || ref.slice(-6) !== '--soft') {
				return;
			}
			var def = document.getElementById(ref.slice(1));
			if (!isResponsiveImageDef(def)) {
				return;
			}
			loadDef(def);
			if (def.getAttribute('href') && !use.__blurRefreshed) {
				use.__blurRefreshed = true;
				refreshUse(use);
			}
		});
	}

	function loadSoftPlaceholders() {
		document.querySelectorAll('.blur-image').forEach(loadSoftReferenced);
	}

	// True inside the Elementor editor's preview render. The page runs in a
	// preview IFRAME; the editor chrome that carries `elementor-editor-active`
	// is the PARENT frame, not this one — so we check the parent's body first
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

	function initResponsiveImages() {
		// Editor: sectionChanged never fires while editing, so the lazy ±1 window
		// would leave non-adjacent sections blank. Load every blur image up front,
		// and keep loading any that Elementor renders or re-renders after init
		// (widgets hydrate late and re-render on edit), so nothing stays blank.
		if (isElementorEditor()) {
			var loadAll = function () {
				document.querySelectorAll('.blur-image').forEach(loadReferenced);
			};
			loadAll();
			if (typeof MutationObserver !== 'undefined') {
				var pending = null;
				var mo = new MutationObserver(function () {
					if (pending) {
						return;
					}
					pending = setTimeout(function () {
						pending = null;
						loadAll();
					}, 100);
				});
				mo.observe(document.documentElement, { childList: true, subtree: true });
			}
			return;
		}

		var blurSvgs = document.querySelectorAll('.blur-image');
		if (!blurSvgs.length) {
			return;
		}

		// Frontend: show every section's blur placeholder immediately; only the
		// full-resolution images stay deferred to the ±1 window below.
		loadSoftPlaceholders();

		var sections = document.querySelectorAll('.section');
		var hasScrollSystem = sections.length &&
			window.EventEmitter && typeof window.EventEmitter.on === 'function';

		if (hasScrollSystem) {
			// Blur images outside any section aren't scroll-managed — load now.
			blurSvgs.forEach(function (svg) {
				if (!svg.closest('.section')) {
					loadReferenced(svg);
				}
			});

			// Load the active section plus its immediate neighbours: the previous
			// one (for scrolling back) and the NEXT one (preloaded before arrival).
			//
			// Index into the scroll system's OWN list (window.ScrollSystem.state.sections
			// — "ordered section elements, post-loader"), read at call time. That is
			// the same array `newSection` and the virtualiser index. Indexing our own
			// document.querySelectorAll('.section') here drifts by the loader's reslice
			// offset, so we'd set href on the wrong node — one the virtualiser still
			// has `si-offscreen` (content-visibility:hidden) — and a hidden subtree
			// never fetches, so it wouldn't download until you actually arrived.
			var loadWindow = function (active) {
				var ss = window.ScrollSystem;
				var list = (ss && ss.state && ss.state.sections && ss.state.sections.length)
					? ss.state.sections
					: sections;
				[active - 1, active, active + 1].forEach(function (i) {
					if (i >= 0 && i < list.length) {
						loadSection(list[i]);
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
			// renders the incoming section, so it is the earliest point that section
			// can start downloading; sectionChanged is the settle backstop.
			window.EventEmitter.on('onStartChangingSection', onChange);
			window.EventEmitter.on('sectionChanged', onChange);
			return;
		}

		// Non-scroll pages (and the Elementor editor): lazy via IntersectionObserver.
		if (typeof IntersectionObserver === 'undefined') {
			blurSvgs.forEach(loadReferenced);
			return;
		}
		var io = new IntersectionObserver(function (entries) {
			entries.forEach(function (entry) {
				if (!entry.isIntersecting) {
					return;
				}
				loadReferenced(entry.target);
				io.unobserve(entry.target);
			});
		}, { rootMargin: '300px 0px' });
		blurSvgs.forEach(function (svg) {
			io.observe(svg);
		});
	}

	// On a breakpoint crossing, re-point images that are ALREADY loaded to the new
	// device version. Not-yet-loaded defs stay untouched until their section loads.
	function updateLoadedSources() {
		document.querySelectorAll('image[data-src-desktop], image[data-src-mobile]').forEach(function (def) {
			if (def.getAttribute('href')) {
				loadDef(def);
			}
		});
	}

	function initMobileReveal() {
		document.querySelectorAll('.si-card-stack .card').forEach(function (card) {
			card.addEventListener('click', function () {
				var container = card.querySelector('.blur-image-container');
				if (!container) {
					return;
				}
				container.classList.toggle('active');
			});
		});
	}

	// Everything that depends on the breakpoint, on load + on each crossing.
	function onBreakpoint() {
		updateBlur();
		updateLoadedSources();
	}

	function init() {
		updateBlur();
		initResponsiveImages();
		initMobileReveal();
	}

	// React to breakpoint crossings only, not every resize event.
	if (typeof mq.addEventListener === 'function') {
		mq.addEventListener('change', onBreakpoint);
	} else if (typeof mq.addListener === 'function') {
		mq.addListener(onBreakpoint); // older Safari
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiSiteBlurImage = {
		init: init,
		updateBlur: updateBlur,
		updateLoadedSources: updateLoadedSources
	};
})();