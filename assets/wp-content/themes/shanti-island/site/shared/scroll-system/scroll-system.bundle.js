// site/shared/scroll-system/core/config.js
var MOVEMENT_UP = -40;
var MOVEMENT_DOWN = 100;
var SUPPORTS_DVH = CSS.supports("height: 100dvh");
var VH_UNIT = SUPPORTS_DVH ? "dvh" : "vh";
var SECTION_MOVEMENT_UP = `${MOVEMENT_UP}${VH_UNIT}`;
var SECTION_MOVEMENT_DOWN = `${MOVEMENT_DOWN}${VH_UNIT}`;
var MOBILE_BREAKPOINT = 768;
var _mobileMedia = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`);
var _touchMedia = window.matchMedia("(pointer: coarse)");
var reducedMotionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");
var UI = {
  isSmall: _mobileMedia.matches,
  hasTouch: _touchMedia.matches
};
function refreshUI() {
  UI.isSmall = _mobileMedia.matches;
  UI.hasTouch = _touchMedia.matches;
}
var prefersReducedMotion = () => reducedMotionMedia.matches;
var CONFIG = {
  /**
   * The v1 wheel listener was {passive:false} but never called preventDefault,
   * paying the cost for nothing. Keep false only if native scroll/zoom is
   * actually suppressed by layout; otherwise true is faster. A/B the "feel".
   */
  passiveWheel: false,
  /**
   * true fixes the off-by-one that always dropped the first scroll sample. It
   * shifts the acceleration threshold on the first ticks of a gesture, so it is
   * opt-in. A/B against the current feel.
   */
  fixAverageBoundary: false,
  /** Keyboard navigation (PageUp/Down, Arrows, Home/End). Additive. */
  enableKeyboardNav: true,
  /** Honor prefers-reduced-motion (adds si-reduced-motion body class; timing
   *  follows --section-move-time which the theme lowers under the media query). */
  respectReducedMotion: true,
  /**
   * ARIA roles/labels, dot keyboard activation, and a polite live-region
   * announcement on section change. Purely additive DOM; safe to leave on.
   */
  enableA11y: true,
  /**
   * Move keyboard focus to the section that just became active. OFF by default:
   * calling .focus() on a transformed full-viewport section can make the browser
   * attempt a native scroll that fights the transform positioning. When enabled
   * we use focus({preventScroll:true}), but it stays opt-in out of caution.
   */
  focusOnSectionChange: false,
  /**
   * Mobile weight: render only the active section and its neighbors
   * (content-visibility) so 20+ full-viewport sections don't relayout/repaint
   * at once on rotation. Requires the CSS in the README. Safe on desktop too.
   */
  virtualizeSections: true,
  /** How many sections on each side of the active one stay rendered. */
  renderRadius: 1
};

// site/shared/scroll-system/core/state.js
function getDefaultState() {
  return {
    sections: [],
    activeSection: 0,
    activeSectionEl: null,
    isMoving: false,
    isJumping: false,
    wheeling: false,
    grabbing: false,
    wheelDirection: null,
    touchDirection: null,
    handlingScroll: false,
    sectionMoveTime: null
  };
}
var state = getDefaultState();
function setState(props) {
  Object.assign(state, props);
}
function getState() {
  return state;
}
function resetState() {
  Object.assign(state, getDefaultState());
}

// site/shared/scroll-system/core/emitter.js
var EventEmitter = {
  events: {},
  on(event, listener) {
    if (!Array.isArray(this.events[event])) {
      this.events[event] = [];
    }
    this.events[event].push(listener);
    return () => this.removeListener(event, listener);
  },
  removeListener(event, listener) {
    const list = this.events[event];
    if (!Array.isArray(list)) return;
    const idx = list.indexOf(listener);
    if (idx > -1) list.splice(idx, 1);
  },
  emit(event, ...args) {
    const list = this.events[event];
    if (!Array.isArray(list)) return;
    list.slice().forEach((listener) => listener.apply(this, args));
  },
  once(event, listener) {
    const remove = this.on(event, (...args) => {
      remove();
      listener.apply(this, args);
    });
    return remove;
  }
};

// site/shared/scroll-system/core/dom.js
var siElements = {
  main: null,
  header: null,
  headerMobile: null,
  footer: null,
  body: null
};
function setElements() {
  siElements.main = document.querySelector(".main");
  siElements.header = document.querySelector(".si-header");
  siElements.headerMobile = document.querySelector(".si-header-mobile");
  siElements.footer = document.querySelector(".si-footer");
  siElements.body = document.body;
}

// site/shared/scroll-system/core/lifecycle.js
var _abortController = null;
var _resizeDebounce = null;
var _resizeRaf = null;
var _started = false;
var _cleanups = /* @__PURE__ */ new Set();
var _resizers = /* @__PURE__ */ new Set();
var _timeouts = /* @__PURE__ */ new Set();
var _intervals = /* @__PURE__ */ new Set();
function getSignal() {
  return _abortController ? _abortController.signal : void 0;
}
function registerCleanup(fn) {
  _cleanups.add(fn);
  return () => _cleanups.delete(fn);
}
function registerResize(fn) {
  _resizers.add(fn);
  return () => _resizers.delete(fn);
}
function setManagedTimeout(fn, ms) {
  const id = setTimeout(() => {
    _timeouts.delete(id);
    fn();
  }, ms);
  _timeouts.add(id);
  return id;
}
function setManagedInterval(fn, ms) {
  const id = setInterval(fn, ms);
  _intervals.add(id);
  return id;
}
function clearManagedTimeout(id) {
  clearTimeout(id);
  _timeouts.delete(id);
}
function clearManagedInterval(id) {
  clearInterval(id);
  _intervals.delete(id);
}
function runResizers() {
  refreshUI();
  _resizers.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      console.error("[scroll-system] resize handler failed", e);
    }
  });
}
function onResize() {
  clearTimeout(_resizeDebounce);
  _resizeDebounce = setTimeout(() => {
    if (_resizeRaf) cancelAnimationFrame(_resizeRaf);
    _resizeRaf = requestAnimationFrame(runResizers);
  }, 150);
}
function startLifecycle() {
  if (_started) destroyLifecycle();
  _abortController = new AbortController();
  _started = true;
  const signal = _abortController.signal;
  window.addEventListener("resize", onResize, { passive: true, signal });
  window.addEventListener("orientationchange", onResize, { passive: true, signal });
}
function destroyLifecycle() {
  clearTimeout(_resizeDebounce);
  if (_resizeRaf) cancelAnimationFrame(_resizeRaf);
  _resizeDebounce = null;
  _resizeRaf = null;
  _timeouts.forEach(clearTimeout);
  _intervals.forEach(clearInterval);
  _timeouts.clear();
  _intervals.clear();
  _cleanups.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      console.error("[scroll-system] cleanup failed", e);
    }
  });
  _cleanups.clear();
  _resizers.clear();
  if (_abortController) _abortController.abort();
  _abortController = null;
  _started = false;
}

// site/shared/scroll-system/core/lock.js
var _locks = /* @__PURE__ */ new Set();
function lock(reason) {
  if (typeof reason !== "string" || reason.length === 0) {
    throw new TypeError("ScrollSystem.lock(reason): reason must be a non-empty string.");
  }
  _locks.add(reason);
}
function unlock(reason) {
  if (typeof reason !== "string" || reason.length === 0) return;
  _locks.delete(reason);
}
function isLocked() {
  return _locks.size > 0;
}
function resetLocks() {
  _locks.clear();
}

// site/shared/scroll-system/shared/nodeState.js
var _map = /* @__PURE__ */ new WeakMap();
function initNodeState(el, factory) {
  const s = factory();
  _map.set(el, s);
  return s;
}
function nodeState(el) {
  return _map.get(el);
}
function hasNodeState(el) {
  return _map.has(el);
}

// site/shared/scroll-system/shared/indicators.js
function buildDots({ container, count, onDotClick, signal, a11y = CONFIG.enableA11y }) {
  const dots = [];
  let indicator = null;
  for (let i = 0; i < count; i++) {
    const el = document.createElement("span");
    if (i === 0) {
      el.classList.add("indicator");
      indicator = el;
      container.appendChild(el);
      continue;
    }
    el.classList.add("dot");
    container.appendChild(el);
    dots.push(el);
    const activate = () => onDotClick(i);
    el.addEventListener("click", activate, { signal });
    if (a11y) {
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", "0");
      el.setAttribute("aria-label", `Go to item ${i + 1}`);
      el.addEventListener(
        "keydown",
        (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            activate();
          }
        },
        { signal }
      );
    }
  }
  return { dots, indicator };
}
function measureDots(st) {
  if (!st.dots.length || !st.indicator) return;
  const dotRect = st.dots[0].getBoundingClientRect();
  const indicatorRect = st.indicator.getBoundingClientRect();
  st.dotSize = dotRect.width;
  st.indicatorSize = indicatorRect.width;
  st.dotsGap = dotRect.width;
}
function repositionRail(st, position) {
  if (!st.dots.length || !st.indicator || !(st.dotSize > 0)) return;
  const dotShift = -(st.indicatorSize + st.dotsGap);
  for (let i = 0; i < st.dots.length; i++) {
    st.dots[i].style.transform = `translateX(${i < position ? dotShift : 0}px)`;
  }
  st.indicator.style.transform = `translateX(${position * (st.dotSize + st.dotsGap)}px)`;
}

// site/shared/scroll-system/shared/scrollLimiter.js
function isLimitReached(st) {
  return st.scrollLimit === 0 || st.hasReachedLimit;
}
function recordScroll(st, requirePositiveLimit = false) {
  st.slidesScrolled += 1;
  const positive = requirePositiveLimit ? st.scrollLimit > 0 : true;
  if (positive && st.slidesScrolled >= st.scrollLimit) {
    st.hasReachedLimit = true;
  }
}

// site/shared/scroll-system/shared/transition.js
function onceTransform(el, fn) {
  let done = false;
  function finish(run) {
    if (done) return;
    done = true;
    el.removeEventListener("transitionend", onEnd);
    clearManagedTimeout(safety);
    if (run) fn();
  }
  function onEnd(e) {
    if (e.target !== el || e.propertyName !== "transform") return;
    finish(true);
  }
  el.addEventListener("transitionend", onEnd);
  const safety = setManagedTimeout(() => finish(true), (state.sectionMoveTime || 600) + 80);
  return () => finish(false);
}
function afterMove(fn) {
  return setManagedTimeout(fn, state.sectionMoveTime);
}

// site/shared/scroll-system/shared/a11y.js
var _liveRegion = null;
function ensureLiveRegion() {
  if (_liveRegion) return _liveRegion;
  const el = document.createElement("div");
  el.setAttribute("aria-live", "polite");
  el.setAttribute("aria-atomic", "true");
  el.className = "si-sr-only";
  el.style.cssText = "position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;";
  document.body.appendChild(el);
  _liveRegion = el;
  return el;
}
function announce(message) {
  if (!CONFIG.enableA11y) return;
  const region = ensureLiveRegion();
  region.textContent = "";
  region.textContent = message;
}
function markRegion(el, label) {
  if (!CONFIG.enableA11y || !el) return;
  el.setAttribute("role", "region");
  el.setAttribute("aria-roledescription", "carousel");
  if (!el.getAttribute("aria-label")) {
    el.setAttribute("aria-label", el.dataset.a11yLabel || label || "Content carousel");
  }
}
function setCurrentDot(dots, oldIndex, newIndex) {
  if (!CONFIG.enableA11y || !dots) return;
  if (dots[oldIndex]) dots[oldIndex].removeAttribute("aria-current");
  if (dots[newIndex]) dots[newIndex].setAttribute("aria-current", "true");
}
function focusSection(sectionEl) {
  if (!CONFIG.focusOnSectionChange || !sectionEl) return;
  if (!sectionEl.hasAttribute("tabindex")) sectionEl.setAttribute("tabindex", "-1");
  try {
    sectionEl.focus({ preventScroll: true });
  } catch {
  }
}
function destroyA11y() {
  if (_liveRegion && _liveRegion.parentNode) {
    _liveRegion.parentNode.removeChild(_liveRegion);
  }
  _liveRegion = null;
}

// site/shared/scroll-system/components/hsection.js
function makeDefaultState() {
  return {
    active: false,
    scrollLimit: 0,
    slidesScrolled: 0,
    hasReachedLimit: false,
    slideMoving: false,
    autoLimit: 0,
    autoRuns: 0,
    autoBlock: false,
    sliderInterval: 1e4,
    dots: [],
    indicator: null,
    dotSize: null,
    indicatorSize: null,
    dotsGap: null,
    position: 0,
    reverse: false,
    sliderTimer: null,
    slidesContainer: null,
    slides: [],
    dotsContainer: null
  };
}
var _hSections = [];
function initHorizontalSections() {
  setHorizontalSections();
  registerResize(remeasureHorizontalSections);
}
function setHorizontalSections() {
  _hSections.length = 0;
  getState().sections.forEach((section) => {
    if (!section.classList.contains("hsection")) return;
    setDefaultState(section);
    initDOM(section);
    _hSections.push(section);
  });
}
function setDefaultState(section) {
  const st = initNodeState(section, makeDefaultState);
  st.scrollLimit = Number(section.dataset.scrolllimit || 0);
  st.autoLimit = Number(section.dataset.autolimit || 0);
}
function initDOM(section) {
  const st = nodeState(section);
  const slidesContainer = section.querySelector(".slides-container");
  const slides = slidesContainer.querySelectorAll(".slide");
  const dotsContainer = section.querySelector(".dots-container");
  const signal = getSignal();
  const { dots, indicator } = buildDots({
    container: dotsContainer,
    count: slides.length,
    onDotClick: (i) => handleDotClick(i, section),
    signal
  });
  st.dots = dots;
  st.indicator = indicator;
  st.slidesContainer = slidesContainer;
  st.slides = slides;
  st.dotsContainer = dotsContainer;
  measureDots(st);
}
function remeasureHorizontalSections() {
  _hSections.forEach((section) => {
    const st = nodeState(section);
    if (st) {
      measureDots(st);
      repositionRail(st, st.position);
    }
  });
}
function updateIndicators(newPosition, section) {
  const st = nodeState(section);
  const indicatorOffset = st.dotSize + st.dotsGap;
  const dotOffset = -(st.indicatorSize + st.dotsGap);
  const forward = newPosition > st.position;
  const indicatorMovement = newPosition * indicatorOffset;
  const dotMovement = forward ? dotOffset : 0;
  const dotToMove = forward ? st.position : st.position - 1;
  if (st.dots[dotToMove]) {
    st.dots[dotToMove].style.transform = `translateX(${dotMovement}px)`;
  }
  st.indicator.style.transform = `translateX(${indicatorMovement}px)`;
  setCurrentDot(st.dots, st.position, newPosition);
  st.position = newPosition;
  updateDirection(newPosition, section);
}
function setDirection(dotClicked, section) {
  const st = nodeState(section);
  st.reverse = dotClicked <= st.position;
}
function updateDirection(newPosition, section) {
  const st = nodeState(section);
  if (newPosition <= 0) st.reverse = false;
  if (newPosition >= st.slides.length - 1) st.reverse = true;
}
function initSliderTimer(section) {
  const st = nodeState(section);
  st.sliderTimer = setManagedInterval(() => handleAutomaticSlide(section), st.sliderInterval);
}
function stopSliderTimer(section) {
  const st = nodeState(section);
  clearManagedInterval(st.sliderTimer);
}
function resetSliderTimer(section) {
  stopSliderTimer(section);
  initSliderTimer(section);
}
function stepHSection(section, dir) {
  const st = nodeState(section);
  if (getState().isMoving) return false;
  const target = st.position + dir;
  if (target < 0 || target >= st.slides.length) return false;
  setState({ isMoving: true });
  const movement = target * 100 + 0.05;
  st.slidesContainer.style.transform = `translateX(-${movement}%)`;
  updateIndicators(target, section);
  afterMove(() => {
    setState({ isMoving: false });
    stopSliderTimer(section);
    st.autoBlock = true;
  });
  return true;
}
function handleVerticalScroll(section, delta) {
  if (delta < 0) return false;
  const st = nodeState(section);
  if (st.position + 1 >= st.slides.length) return false;
  if (isLimitReached(st)) return false;
  const moved = stepHSection(section, 1);
  stopSliderTimer(section);
  recordScroll(st);
  return !!moved;
}
function handleHorizontalScroll(section, delta) {
  const st = nodeState(section);
  const dir = delta < 0 ? -1 : 1;
  if (dir < 0 && st.position <= 0) return true;
  if (dir > 0 && st.position + 1 >= st.slides.length) return false;
  const moved = stepHSection(section, dir);
  stopSliderTimer(section);
  recordScroll(st, true);
  return !!moved;
}
function handleAutomaticSlide(section) {
  const st = nodeState(section);
  const dir = st.reverse ? -1 : 1;
  const target = st.position + dir;
  if (target < 0 || target >= st.slides.length) return;
  stepHSection(section, dir);
  st.autoRuns += 1;
  if (st.autoLimit !== 0 && st.autoRuns >= st.autoLimit) stopSliderTimer(section);
}
function handleDotClick(dotClicked, section) {
  const st = nodeState(section);
  const dir = dotClicked > st.position ? 1 : -1;
  stepHSection(section, dir);
  setDirection(dotClicked, section);
  resetSliderTimer(section);
}

// site/shared/scroll-system/core/sections.js
function scrolling(type) {
  const scrollSection = type === "down" ? goPrevSection : goNextSection;
  scrollSection();
}
function goPrevSection() {
  siElements.main?.classList.add("visible-header");
  siElements.header?.classList.remove("inactive");
  const prev = state.activeSection - 1;
  if (prev < 0) return;
  setSectionScrollPosition(state.sections[prev]);
  scrollToSection(prev);
}
function goNextSection() {
  siElements.main?.classList.remove("visible-header");
  siElements.header?.classList.add("inactive");
  const next = state.activeSection + 1;
  if (next > state.sections.length - 1) return;
  scrollToSection(next);
}
function scrollToSection(sectionId) {
  if (getState().isMoving) return;
  if (typeof sectionId !== "number" || Number.isNaN(sectionId)) return;
  if (sectionId < 0 || sectionId >= state.sections.length) return;
  if (sectionId === state.activeSection) return;
  setState({ isMoving: true, isJumping: false });
  const activeSection = state.activeSection;
  const activeSectionEl = state.sections[activeSection];
  const nextSectionEl = state.sections[sectionId];
  const activeSectionMov = sectionId < activeSection ? SECTION_MOVEMENT_DOWN : SECTION_MOVEMENT_UP;
  if (sectionId - activeSection < -1) {
    placeSections(sectionId);
  }
  EventEmitter.emit("onStartChangingSection", { newSection: sectionId });
  activeSectionEl.style.transform = `translateY(${activeSectionMov})`;
  nextSectionEl.style.transform = "translateY(0)";
  setManagedTimeout(() => {
    if (sectionId - activeSection > 1) {
      placeSections(sectionId);
    }
    setState({
      isMoving: false,
      isJumping: false,
      activeSection: sectionId,
      activeSectionEl: nextSectionEl
    });
    const hState = nodeState(nextSectionEl);
    if (nextSectionEl.classList.contains("hsection") && hState && !hState.autoBlock) {
      initSliderTimer(nextSectionEl);
    }
    announce(`Section ${sectionId + 1} of ${state.sections.length}`);
    focusSection(nextSectionEl);
    EventEmitter.emit("sectionChanged", { newSection: sectionId });
  }, state.sectionMoveTime);
}
function placeSections(targetIndex) {
  const sectionsTransition = state.sections[0].style.transition;
  state.sections.forEach((section, index) => {
    section.style.transition = "none";
    if (index !== state.activeSection) {
      if (index < targetIndex) {
        section.style.transform = `translateY(${SECTION_MOVEMENT_UP})`;
      } else if (index > targetIndex) {
        section.style.transform = `translateY(${SECTION_MOVEMENT_DOWN})`;
      }
    }
  });
  document.body.getBoundingClientRect();
  state.sections.forEach((section) => {
    section.style.transition = sectionsTransition;
  });
}
function setSectionScrollPosition(section) {
  const scrollElement = section.querySelector(".overflow");
  if (!scrollElement) return;
  const maxScroll = scrollElement.scrollHeight - scrollElement.clientHeight;
  if (maxScroll <= 0) return;
  scrollElement.scrollTop = maxScroll;
}

// site/shared/scroll-system/core/utils.js
function getAverage(elements, number) {
  const len = elements.length;
  if (len === 0) return 0;
  const lowerBound = CONFIG.fixAverageBoundary ? 0 : 1;
  const start = Math.max(len - number, lowerBound);
  const count = len - start;
  if (count <= 0) return 0;
  let sum = 0;
  for (let i = start; i < len; i++) sum += elements[i];
  return Math.ceil(sum / count);
}

// site/shared/scroll-system/components/overflow.js
var _timeBeforeReachingLimit = null;
var _timeLastScroll = null;
var _scrollings = [];
var _prevTime = Date.now();
function initOverflowSections() {
  getState().sections.forEach((section) => {
    if (section.classList.contains("scrollable")) {
      section.addEventListener("wheel", preventHijackScroll, {
        passive: false,
        signal: getSignal()
      });
    }
  });
}
function isAccelerating(delta) {
  const curTime = Date.now();
  const value = Math.abs(delta);
  if (_scrollings.length > 149) _scrollings.shift();
  _scrollings.push(value);
  const timeDiff = curTime - _prevTime;
  _prevTime = curTime;
  if (timeDiff > 200) _scrollings = [];
  const averageEnd = getAverage(_scrollings, 10);
  const averageMiddle = getAverage(_scrollings, 70);
  return averageEnd >= averageMiddle;
}
function isAtBottom(el) {
  const positionY = el.scrollTop;
  return el.scrollHeight <= Math.ceil(el.offsetHeight + positionY);
}
function isScrolled(dir, el) {
  const offsetY = 1;
  const positionY = el.scrollTop;
  const isTopReached = dir === "down" && positionY <= 0;
  const isBottomReached = dir === "up" && el.scrollHeight <= Math.ceil(el.offsetHeight + positionY) + offsetY;
  const reached = isTopReached || isBottomReached;
  if (!reached && dir !== "none") {
    _timeBeforeReachingLimit = Date.now();
  }
  return reached;
}
function shouldMovePage() {
  _timeLastScroll = Date.now();
  const timeDiff = _timeLastScroll - _timeBeforeReachingLimit;
  const isNotFirstTimeReachingLimit = state.wheeling && timeDiff > 600;
  return state.grabbing && timeDiff > 400 || isNotFirstTimeReachingLimit;
}
function preventHijackScroll(e) {
  setState({ grabbing: false, wheeling: true });
  const dir = e.deltaY < 0 ? "down" : "up";
  const horizontalMovement = Math.abs(e.deltaX) > Math.abs(e.deltaY);
  const scrollableEl = e.currentTarget.querySelector(".overflow");
  const activeSectionEl = getState().activeSectionEl;
  if (horizontalMovement && activeSectionEl && (activeSectionEl.querySelector(".si-slider") || activeSectionEl.querySelector(".si-carousel"))) {
    return;
  }
  if (isAccelerating(e.deltaY) && isScrolled(dir, scrollableEl) && shouldMovePage()) {
    return;
  }
  e.stopPropagation();
}
var handleScrollOverflow = {
  isAtBottom,
  isScrolled,
  shouldMovePage
};

// site/shared/scroll-system/core/visibility.js
var _observers = /* @__PURE__ */ new Map();
var _cleanupRegistered = false;
function observeOnce(el, callback, threshold = 0) {
  let entry = _observers.get(threshold);
  if (!entry) {
    const handlers = /* @__PURE__ */ new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          const fn = handlers.get(e.target);
          if (!fn) return;
          handlers.delete(e.target);
          observer.unobserve(e.target);
          fn();
        });
      },
      { threshold }
    );
    entry = { observer, handlers };
    _observers.set(threshold, entry);
  }
  entry.handlers.set(el, callback);
  entry.observer.observe(el);
  if (!_cleanupRegistered) {
    _cleanupRegistered = true;
    registerCleanup(() => {
      _observers.forEach(({ observer }) => observer.disconnect());
      _observers.clear();
      _cleanupRegistered = false;
    });
  }
}

// site/shared/scroll-system/components/slider/timer.js
function slideInitSliderTimer(slider) {
  const st = nodeState(slider);
  st.sliderTimer = setManagedTimeout(() => st.strat.auto(slider), st.sliderInterval);
}
function slideStopSliderTimer(slider) {
  const st = nodeState(slider);
  clearManagedTimeout(st.sliderTimer);
}

// site/shared/scroll-system/components/slider/strategies/standard.js
function sliderStep(slider, dir) {
  const st = nodeState(slider);
  if (getState().isMoving) return false;
  setState({ isMoving: true });
  const target = st.position + dir;
  if (target >= st.slides.length) {
    sliderWrapTo(slider, 0);
    return false;
  }
  if (target < 0) {
    sliderWrapTo(slider, st.slides.length - 1);
    return false;
  }
  st.slidesContainer.style.transform = `translateX(-${target * 100}%)`;
  if (st.indicator) slideUpdateIndicators(slider, target);
  setCurrentDot(st.dots, st.position, target);
  st.position = target;
  afterMove(() => {
    setState({ isMoving: false });
    slideStopSliderTimer(slider);
  });
  return true;
}
function sliderWrapTo(slider, index) {
  const st = nodeState(slider);
  st.slidesContainer.style.transform = `translateX(-${index * 100}%)`;
  if (st.indicator) slideUpdateIndicators(slider, index);
  setCurrentDot(st.dots, st.position, index);
  st.position = index;
  afterMove(() => {
    setState({ isMoving: false });
    slideStopSliderTimer(slider);
  });
}
function slideUpdateIndicators(slider, newPosition) {
  const st = nodeState(slider);
  if (!st.indicator) return;
  const movPositions = newPosition - st.position;
  const indicatorOffset = st.dotSize + st.dotsGap;
  const indicatorMovement = newPosition * indicatorOffset;
  const dotMovement = movPositions > 0 ? -(st.indicatorSize + st.dotsGap) : 0;
  const fromIndex = movPositions > 0 ? st.position : st.position - 1;
  const toIndexExclusive = movPositions > 0 ? newPosition : newPosition - 1;
  const stepDirection = movPositions > 0 ? 1 : -1;
  for (let i = fromIndex; i !== toIndexExclusive; i += stepDirection) {
    if (st.dots[i]) st.dots[i].style.transform = `translateX(${dotMovement}px)`;
  }
  st.indicator.style.transform = `translateX(${indicatorMovement}px)`;
}
var standardStrategy = {
  vertical: (s) => sliderStep(s, 1),
  horizontal: (s, delta) => sliderStep(s, delta < 0 ? -1 : 1),
  arrow: (s, dir) => sliderStep(s, dir === "left" ? -1 : 1),
  auto: (s) => sliderStep(s, nodeState(s).reverse ? -1 : 1)
};

// site/shared/scroll-system/shared/centerMid.js
function centerOffset(frameEl, midSlideEl, extraOffset = 0) {
  const midSlideWidth = midSlideEl.offsetWidth;
  const midSlideCenter = midSlideEl.offsetLeft + midSlideWidth / 2;
  const frameCenter = frameEl.offsetWidth / 2;
  return {
    midSlideWidth,
    targetOffset: frameCenter - midSlideCenter + extraOffset
  };
}

// site/shared/scroll-system/components/slider/strategies/centered.js
function endMove(st) {
  if (st && st.slidesContainer) st.slidesContainer.classList.remove("is-moving");
}
function slideMoveSliderNext(slider) {
  const st = nodeState(slider);
  if (getState().isMoving) return false;
  setState({ isMoving: true });
  if (st.position >= st.slides.length - 1) {
    slideMoveToFirstSlideV2(slider);
    return false;
  }
  st.slides[st.position].classList.remove("mid");
  st.slides[st.position].classList.add("left");
  st.position = (st.position + 1) % st.slides.length;
  st.slides[st.position].classList.remove("right");
  st.slides[st.position].classList.add("mid");
  slideCenterCurrentMid(slider);
  return true;
}
function slideMoveSliderPrev(slider) {
  const st = nodeState(slider);
  if (getState().isMoving) return false;
  setState({ isMoving: true });
  if (st.position <= 0) {
    if (st.slideOffsets.length === st.slides.length) {
      slideMoveToLastSlideV2(slider);
      return false;
    }
    setState({ isMoving: false });
    return true;
  }
  st.slides[st.position].classList.remove("mid");
  st.slides[st.position].classList.add("right");
  st.position = (st.position - 1 + st.slides.length) % st.slides.length;
  st.slides[st.position].classList.remove("left");
  st.slides[st.position].classList.add("mid");
  slideCenterCurrentMid(slider);
  return true;
}
function slideMoveToFirstSlideV2(slider) {
  const st = nodeState(slider);
  st.slides.forEach((slide, i) => {
    if (i === 0) {
      slide.classList.remove("left", "right");
      slide.classList.add("mid");
    } else {
      slide.classList.remove("left", "right", "mid");
      slide.classList.add("right");
    }
  });
  st.position = 0;
  slideCenterCurrentMid(slider);
}
function slideMoveToLastSlideV2(slider) {
  const st = nodeState(slider);
  st.slides.forEach((slide, i) => {
    if (i === st.slides.length - 1) {
      slide.classList.remove("left", "right");
      slide.classList.add("mid");
    } else {
      slide.classList.remove("left", "right", "mid");
      slide.classList.add("left");
    }
  });
  st.position = st.slides.length - 1;
  slideCenterCurrentMid(slider);
}
function withMeasurementClone(slider, read) {
  const st = nodeState(slider);
  const container = st && st.slidesContainer;
  const frame = slider.querySelector(".slider-frame");
  if (!container || !container.parentNode || !frame) return null;
  const clone = container.cloneNode(true);
  clone.classList.remove("is-moving");
  clone.setAttribute("aria-hidden", "true");
  clone.style.position = "absolute";
  clone.style.top = "0";
  clone.style.left = "0";
  clone.style.transform = "none";
  clone.style.transition = "none";
  clone.style.pointerEvents = "none";
  clone.style.visibility = "hidden";
  if (clone.id) clone.removeAttribute("id");
  clone.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  clone.querySelectorAll("img, svg, picture, video, iframe, canvas").forEach((el) => el.remove());
  clone.querySelectorAll("*").forEach((el) => el.style.transition = "none");
  container.parentNode.appendChild(clone);
  try {
    return read(clone, frame);
  } finally {
    clone.remove();
  }
}
function readCloneOffset(clone, frame) {
  const cloneMid = clone.querySelector(".slide.mid");
  if (!cloneMid || cloneMid.offsetWidth <= 0) return void 0;
  return frame.offsetWidth / 2 - (cloneMid.offsetLeft + cloneMid.offsetWidth / 2);
}
function applyPositionClasses(slides, position) {
  slides.forEach((slide, i) => {
    slide.classList.remove("left", "mid", "right");
    if (i < position) {
      slide.classList.add("left");
    } else if (i > position) {
      slide.classList.add("right");
    } else {
      slide.classList.add("mid");
    }
  });
}
function measureSettledOffsets(slider) {
  const st = nodeState(slider);
  if (!st || !st.slides || !st.slides.length) return;
  st.settledOffsets = [];
  if (window.innerWidth <= 767) return;
  withMeasurementClone(slider, (clone, frame) => {
    const cloneSlides = clone.querySelectorAll(".slide");
    if (cloneSlides.length !== st.slides.length) return null;
    const measured = [];
    for (let position = 0; position < cloneSlides.length; position++) {
      applyPositionClasses(cloneSlides, position);
      const offset = readCloneOffset(clone, frame);
      if (offset === void 0) return null;
      measured[position] = offset;
    }
    st.settledOffsets = measured;
    return null;
  });
}
function slideCenterCurrentMid(slider) {
  const st = nodeState(slider);
  const midSlide = slider.querySelector(".slide.mid");
  const frame = slider.querySelector(".slider-frame");
  if (!midSlide || !frame) {
    endMove(st);
    setState({ isMoving: false });
    return;
  }
  const midSlideWidth = midSlide.offsetWidth;
  let targetOffset;
  if (window.innerWidth <= 767) {
    const gap = st.slides[1] ? st.slides[1].offsetLeft - (st.slides[0].offsetLeft + st.slides[0].offsetWidth) : 0;
    targetOffset = -(st.position * (midSlideWidth + gap));
  } else if (st.slideOffsets[st.position] !== void 0) {
    targetOffset = st.slideOffsets[st.position];
  } else if (st.settledOffsets && st.settledOffsets[st.position] !== void 0) {
    targetOffset = st.settledOffsets[st.position];
  } else {
    const measured = withMeasurementClone(slider, readCloneOffset);
    targetOffset = typeof measured === "number" ? measured : centerOffset(frame, midSlide, 0).targetOffset;
  }
  st.slidesContainer.classList.add("is-moving");
  st.slidesContainer.style.left = `${targetOffset}px`;
  slideUpdateSlideOffsets(slider, targetOffset);
  if (st.indicator) slideUpdateIndicatorsV2(slider, st.position);
  afterMove(() => {
    st.slidesContainer.classList.remove("is-moving");
    setState({ isMoving: false });
    slideStopSliderTimer(slider);
  });
}
function slideUpdateSlideOffsets(slider, targetOffset) {
  const st = nodeState(slider);
  if (st.slideOffsets[st.position] === void 0) {
    st.slideOffsets[st.position] = targetOffset;
  }
}
function slideUpdateIndicatorsV2(slider, newPosition) {
  const st = nodeState(slider);
  if (!st.indicator) return;
  const movPositions = newPosition - st.lastPosition;
  const indicatorOffset = st.dotSize + st.dotsGap;
  const indicatorMovement = newPosition * indicatorOffset;
  const dotMovement = movPositions > 0 ? -(st.indicatorSize + st.dotsGap) : 0;
  const fromIndex = movPositions > 0 ? st.lastPosition : st.lastPosition - 1;
  const toIndexExclusive = movPositions > 0 ? newPosition : newPosition - 1;
  const stepDirection = movPositions > 0 ? 1 : -1;
  for (let i = fromIndex; i !== toIndexExclusive; i += stepDirection) {
    if (st.dots[i]) st.dots[i].style.transform = `translateX(${dotMovement}px)`;
  }
  st.indicator.style.transform = `translateX(${indicatorMovement}px)`;
  st.lastPosition = newPosition;
}
var centeredStrategy = {
  vertical: (s) => slideMoveSliderNext(s),
  horizontal: (s, delta) => delta < 0 ? slideMoveSliderPrev(s) : slideMoveSliderNext(s),
  arrow: (s, dir) => dir === "left" ? slideMoveSliderPrev(s) : slideMoveSliderNext(s),
  auto: (s) => nodeState(s).reverse ? slideMoveSliderPrev(s) : slideMoveSliderNext(s)
};

// site/shared/scroll-system/components/slider/index.js
function makeDefaultState2() {
  return {
    active: false,
    scrollLimit: 1,
    slidesScrolled: 0,
    hasReachedLimit: false,
    sliderInterval: 1e4,
    sliderTimer: null,
    slidesContainer: null,
    slides: [],
    slideOffsets: [],
    dots: [],
    indicator: null,
    dotSize: null,
    indicatorSize: null,
    dotsGap: null,
    position: 0,
    lastPosition: 0,
    reverse: false,
    isCentered: false,
    isPanoramic: false,
    // Settled centre offset per position, measured off-screen at init/resize.
    // Separate from slideOffsets (the runtime cache) so pre-filling it can't
    // change when slideMoveSliderPrev's backwards wrap becomes available.
    settledOffsets: [],
    // Live track position in px, and the frame handle animating it. The
    // centered track is moved per frame from JS, not by a CSS transition —
    // see the header of strategies/centered.js for why.
    trackOffset: null,
    trackRaf: null,
    dotsContainer: null,
    strat: null
  };
}
var _sliders = [];
function initSliders() {
  setSliders();
  registerResize(remeasureSliders);
}
function setSliders() {
  _sliders.length = 0;
  document.querySelectorAll(".si-slider").forEach((slider) => {
    slideSetDefaultState(slider);
    slideInitDOM(slider);
    const st = nodeState(slider);
    if (st.isCentered) {
      measureSettledOffsets(slider);
      slideCenterCurrentMid(slider);
    }
    observeSliderVisibility(slider);
    _sliders.push(slider);
  });
}
function slideSetDefaultState(slider) {
  const st = initNodeState(slider, makeDefaultState2);
  st.isCentered = slider.classList.contains("slider-centered");
  st.isPanoramic = slider.classList.contains("slider-panoramic");
  st.strat = st.isCentered ? centeredStrategy : standardStrategy;
}
function slideInitDOM(slider) {
  const st = nodeState(slider);
  const slidesContainer = slider.querySelector(".slides-container");
  const slides = slidesContainer.querySelectorAll(".slide");
  const dotsContainer = slider.querySelector(".dots-container");
  const arrowLeft = slider.querySelector(".left-arrow");
  const arrowRight = slider.querySelector(".right-arrow");
  const signal = getSignal();
  markRegion(slider, "Slider");
  if (dotsContainer) {
    const { dots, indicator } = buildDots({
      container: dotsContainer,
      count: slides.length,
      onDotClick: (i) => slideHandleDotClick(i, slider),
      signal
    });
    st.dots = dots;
    st.indicator = indicator;
    st.dotsContainer = dotsContainer;
  }
  arrowLeft?.addEventListener("click", () => slideHandleArrowClick("left", slider), { signal });
  arrowRight?.addEventListener("click", () => slideHandleArrowClick("right", slider), { signal });
  st.slidesContainer = slidesContainer;
  st.slides = slides;
  measureDots(st);
  st.measuredVw = window.innerWidth;
}
function remeasureSliders() {
  _sliders.forEach((slider) => {
    const st = nodeState(slider);
    if (!st) return;
    st.slideOffsets = [];
    st.settledOffsets = [];
  });
  const active = getState().activeSectionEl;
  if (!active) return;
  active.querySelectorAll(".si-slider").forEach((slider) => {
    const st = nodeState(slider);
    if (!st) return;
    measureDots(st);
    repositionRail(st, st.position);
    st.lastPosition = st.position;
    st.measuredVw = window.innerWidth;
    if (st.isCentered) {
      measureSettledOffsets(slider);
      slideCenterCurrentMid(slider);
    }
  });
}
function freshenRail(st) {
  if (!st.dots || !st.dots.length) return;
  if (st.measuredVw === window.innerWidth && st.dotSize > 0) return;
  measureDots(st);
  repositionRail(st, st.position);
  st.lastPosition = st.position;
  st.measuredVw = window.innerWidth;
}
function observeSliderVisibility(slider) {
  observeOnce(slider, () => slideInitSliderTimer(slider), 0.8);
}
function slideHandleDotClick(dotClicked, slider) {
  if (state.isMoving) return;
  const st = nodeState(slider);
  freshenRail(st);
  st.strat.arrow(slider, dotClicked > st.position ? "right" : "left");
}
function slideHandleArrowClick(arrowClicked, slider) {
  if (state.isMoving) return;
  const st = nodeState(slider);
  freshenRail(st);
  st.strat.arrow(slider, arrowClicked);
}
function sliderArrow(el, dir) {
  if (!el || !hasNodeState(el)) return;
  if (dir !== "left" && dir !== "right") return;
  slideHandleArrowClick(dir, el);
}
function slideHandleVerticalScroll(section, delta) {
  if (state.isMoving) return false;
  const slider = section.querySelector(".si-slider");
  if (!slider || !hasNodeState(slider)) return false;
  const st = nodeState(slider);
  if (delta < 0) return false;
  if (isLimitReached(st)) return false;
  freshenRail(st);
  const moved = st.strat.vertical(slider);
  slideStopSliderTimer(slider);
  recordScroll(st);
  return !!moved;
}
function slideHandleHorizontalScroll(section, delta) {
  if (state.handlingScroll || state.isMoving) return false;
  setState({ handlingScroll: true });
  const slider = section.querySelector(".si-slider");
  if (!slider || !hasNodeState(slider)) {
    setState({ handlingScroll: false });
    return false;
  }
  const st = nodeState(slider);
  freshenRail(st);
  const moved = st.strat.horizontal(slider, delta);
  slideStopSliderTimer(slider);
  recordScroll(st, true);
  setState({ handlingScroll: false });
  return !!moved;
}

// site/shared/scroll-system/components/carousel/slide-types/normal.js
function applyNormalFrames(st, { current, desiredPosition, newPosition, infiniteLoop }) {
  st.normalSlides.forEach((frame) => {
    if (!infiniteLoop) {
      frame.style.transform = `translateX(-${newPosition * 100}%)`;
      return;
    }
    const transition = frame.style.transition;
    if (current > desiredPosition) {
      frame.style.transition = "none";
      frame.insertBefore(frame.lastElementChild, frame.firstElementChild);
      frame.style.transform = "translateX(-100%)";
      frame.getBoundingClientRect();
      frame.style.transition = transition;
      frame.style.transform = "translateX(0)";
    } else {
      frame.style.transform = `translateX(-${newPosition * 100}%)`;
      onceTransform(frame, () => {
        frame.appendChild(frame.firstElementChild);
        frame.style.transition = "none";
        frame.style.transform = "translateX(0)";
        frame.getBoundingClientRect();
        frame.style.transition = transition;
      });
    }
  });
}
function resetNormalFrames(st) {
  st.normalSlides.forEach((frame) => {
    frame.style.transform = "translateX(0)";
  });
}
function placeNormalFramesAt(st, position) {
  const movement = position * 100;
  st.normalSlides.forEach((frame) => {
    frame.style.transform = `translateX(-${movement}%)`;
  });
}

// site/shared/scroll-system/components/carousel/slide-types/custom-size.js
var CUSTOM_OFFSET_MOBILE = "83.33vw";
var CUSTOM_OFFSET_DESKTOP = "43.486vw";
var CUSTOM_BASE_MOBILE = "-73.33vw";
var CUSTOM_BASE_DESKTOP = "-100vw";
var VIEWPORT_VW = 100;
var CUSTOM_SLIDE_VW_DESKTOP = 41.75;
var CUSTOM_SLIDE_VW_MOBILE = 80;
var CUSTOM_PITCH_VW_DESKTOP = parseFloat(CUSTOM_OFFSET_DESKTOP);
var CUSTOM_PITCH_VW_MOBILE = parseFloat(CUSTOM_OFFSET_MOBILE);
var CUSTOM_BASE_VW_DESKTOP = Math.abs(parseFloat(CUSTOM_BASE_DESKTOP));
var CUSTOM_BASE_VW_MOBILE = Math.abs(parseFloat(CUSTOM_BASE_MOBILE));
function customCenterSlot(isSmall) {
  const slide = isSmall ? CUSTOM_SLIDE_VW_MOBILE : CUSTOM_SLIDE_VW_DESKTOP;
  const pitch = isSmall ? CUSTOM_PITCH_VW_MOBILE : CUSTOM_PITCH_VW_DESKTOP;
  const base = isSmall ? CUSTOM_BASE_VW_MOBILE : CUSTOM_BASE_VW_DESKTOP;
  return Math.round((VIEWPORT_VW / 2 - slide / 2 + base) / pitch);
}
function rotateCustomTrackRight(frame, steps) {
  const n = frame.children.length;
  if (n === 0) return;
  let r = (Math.round(steps) % n + n) % n;
  while (r-- > 0) frame.insertBefore(frame.lastElementChild, frame.firstElementChild);
}
function cloneCustomFramesForLoop(carousel) {
  carousel.querySelectorAll(".carousel-frame.slide-custom-size").forEach((cframe) => {
    const slides = Array.from(cframe.querySelectorAll(".slide"));
    for (let i = slides.length - 1; i >= 0; i--) {
      cframe.prepend(slides[i].cloneNode(true));
    }
  });
}
function animateCustomFrames(st, { current, desiredPosition, infiniteLoop }) {
  st.customSizeSlides.forEach((frame) => {
    if (!infiniteLoop) return;
    const direction = current > desiredPosition ? "right" : "left";
    animateCustomFrame(
      frame,
      direction,
      UI.isSmall ? CUSTOM_OFFSET_MOBILE : CUSTOM_OFFSET_DESKTOP
    );
  });
}
function animateCustomFrame(frame, direction, offsetVW) {
  const baseValue = UI.isSmall ? CUSTOM_BASE_MOBILE : CUSTOM_BASE_DESKTOP;
  const transition = frame.style.transition;
  frame.classList.add("is-moving");
  if (direction === "right") {
    frame.style.transition = "none";
    frame.insertBefore(frame.lastElementChild, frame.firstElementChild);
    frame.style.transform = `translateX(calc(${baseValue} - ${offsetVW}))`;
    frame.getBoundingClientRect();
    frame.style.transition = transition;
    frame.style.transform = `translateX(${baseValue})`;
    onceTransform(frame, () => {
      frame.classList.remove("is-moving");
    });
    return;
  }
  frame.style.transition = transition;
  frame.style.transform = `translateX(calc(${baseValue} - ${offsetVW}))`;
  onceTransform(frame, () => {
    frame.appendChild(frame.firstElementChild);
    frame.style.transition = "none";
    frame.style.transform = `translateX(${baseValue})`;
    frame.getBoundingClientRect();
    frame.style.transition = transition;
    frame.classList.remove("is-moving");
  });
}
function wrapNearest(delta, n) {
  if (n <= 0) return 0;
  let d = (delta % n + n) % n;
  if (d > n / 2) d -= n;
  return d;
}
function setupVirtualLoop(st) {
  st.virtualPosition = st.initialSlide || 0;
  st.virtualFrames = Array.from(st.customSizeSlides).map((el) => ({
    el,
    slides: Array.from(el.querySelectorAll(".slide")),
    appliedTx: [],
    // last translateX (px) applied per slide (measure back-out)
    flowLeft: [],
    // each slide's flow left edge, viewport px
    centre: 0,
    // panoramic-frame centre X, viewport px
    pitch: 0,
    // adjacent-slide spacing, px
    width: 0,
    // slide width, px
    measured: false
  }));
}
function measureVirtualFrame(rec) {
  const slides = rec.slides;
  if (!slides.length) return false;
  const w = slides[0].offsetWidth;
  if (!w) return false;
  const pano = rec.el.closest(".panoramic-frame") || rec.el;
  const fr = pano.getBoundingClientRect();
  const flow = [];
  for (let i = 0; i < slides.length; i++) {
    const tx = rec.appliedTx[i] || 0;
    flow.push(slides[i].getBoundingClientRect().left - tx);
  }
  rec.width = w;
  rec.centre = fr.left + fr.width / 2;
  rec.flowLeft = flow;
  rec.pitch = slides.length > 1 ? flow[1] - flow[0] : w;
  rec.measured = true;
  return true;
}
function targetTx(rec, i, position, n) {
  const dw = wrapNearest(i - position, n);
  return rec.centre - rec.width / 2 + dw * rec.pitch - rec.flowLeft[i];
}
function placeVirtualFrame(rec, position, n) {
  for (let i = 0; i < rec.slides.length; i++) {
    const tx = targetTx(rec, i, position, n);
    rec.slides[i].style.transition = "none";
    rec.slides[i].style.transform = `translateX(${tx}px)`;
    rec.appliedTx[i] = tx;
  }
  rec.el.getBoundingClientRect();
  for (let i = 0; i < rec.slides.length; i++) rec.slides[i].style.transition = "";
}
function layoutVirtualLoop(st) {
  if (typeof st.virtualPosition !== "number") st.virtualPosition = st.initialSlide || 0;
  const position = st.virtualPosition;
  (st.virtualFrames || []).forEach((rec) => {
    if (measureVirtualFrame(rec)) placeVirtualFrame(rec, position, st.numSlides);
  });
}
function moveVirtualLoop(st, oldPosition, newPosition) {
  const n = st.numSlides;
  if (typeof st.virtualPosition !== "number") st.virtualPosition = st.initialSlide || 0;
  const step = newPosition < oldPosition ? -1 : 1;
  const from = st.virtualPosition;
  const to = from + step;
  st.virtualPosition = to;
  (st.virtualFrames || []).forEach((rec) => {
    if (!rec.measured && !measureVirtualFrame(rec)) return;
    rec.el.classList.add("is-moving");
    for (let i = 0; i < rec.slides.length; i++) {
      const s = rec.slides[i];
      const oldDw = wrapNearest(i - from, n);
      const newDw = wrapNearest(i - to, n);
      const tx = targetTx(rec, i, to, n);
      if (Math.abs(newDw - oldDw) > 1) {
        s.style.transition = "none";
        s.style.transform = `translateX(${tx}px)`;
        s.getBoundingClientRect();
        s.style.transition = "";
      } else {
        s.style.transform = `translateX(${tx}px)`;
      }
      rec.appliedTx[i] = tx;
    }
    afterMove(() => rec.el.classList.remove("is-moving"));
  });
}

// site/shared/scroll-system/components/carousel/slide-types/center.js
function updateCenterClasses(frameEl, newIndex) {
  const elements = frameEl.querySelectorAll(".slide");
  elements.forEach((el, i) => {
    el.classList.remove("left", "right", "mid");
    if (i === newIndex) el.classList.add("mid");
    else if (i < newIndex) el.classList.add("left");
    else el.classList.add("right");
  });
}
function centerCurrentMid(frame, index = 0, asymmetric = false) {
  const frameEl = frame.el;
  const midSlide = frameEl.querySelector(".slide.mid");
  if (!midSlide) {
    setState({ isMoving: false });
    return;
  }
  const midSlideWidth = midSlide.offsetWidth;
  let targetOffset;
  if (frame.offsets[index] !== void 0) {
    targetOffset = frame.offsets[index];
  } else {
    const extra = index !== 0 && asymmetric ? -midSlideWidth : 0;
    targetOffset = centerOffset(frameEl, midSlide, extra).targetOffset;
  }
  frameEl.style.transform = `translateX(${targetOffset}px)`;
  updateSlideOffsets(frame, index, targetOffset);
}
function updateSlideOffsets(frame, index, targetOffset) {
  if (frame.offsets[index] === void 0) {
    frame.offsets[index] = targetOffset;
  }
}

// site/shared/scroll-system/components/carousel/dot-window.js
var DOT_WINDOW_START = 0;
var DOT_WINDOW_END = 2;
function initMobileDots(carousel) {
  const st = nodeState(carousel);
  const dotContainer = carousel.querySelector(".navigation-dots .container-dots");
  const dots = [];
  dotContainer.innerHTML = "";
  dotContainer.style.transform = "";
  for (let i = 0; i < st.numSlides; i++) {
    const dot = document.createElement("span");
    dot.classList.add("dot");
    if (st.numSlides > 5) {
      if (i === 3) dot.classList.add("mid");
      if (i === 4) dot.classList.add("small");
      if (i > 4) dot.classList.add("inactive");
    }
    dotContainer.appendChild(dot);
    dots.push(dot);
  }
  dots[0].className = "dot active";
  st.dots = dots;
  st.dotsPositioner = DOT_WINDOW_START;
}
function moveDotsRight(carousel, index) {
  resetDots(carousel);
  const dots = nodeState(carousel).dots;
  if (index === 0) {
    const elements = 4;
    for (let i = 0; i <= elements; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    dots[3].classList.add("mid");
    dots[4].classList.add("small");
    animateDots(carousel, -5, 0);
  } else if (index === 3) {
    const elements = 5;
    const start = 0;
    const end = elements;
    if (end + 1 < dots.length) dots[end + 1].className = "dot";
    for (let i = start; i <= end; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    dots[start].classList.add("mid");
    dots[end - 1].classList.add("mid");
    dots[end].classList.add("small");
    if (end + 1 < dots.length) dots[end + 1].classList.add("minus");
    animateDots(carousel, 10, 5);
  } else if (index > 3 && index + 2 < dots.length - 1) {
    const elements = 6;
    const end = index + 2;
    const start = end - elements;
    if (start - 1 >= 0) dots[start - 1].className = "dot";
    if (end + 1 < dots.length) dots[end + 1].className = "dot";
    for (let i = start; i <= end; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    if (start - 1 >= 0) dots[start - 1].classList.add("minus");
    dots[start].classList.add("small");
    dots[start + 1].classList.add("mid");
    dots[end - 1].classList.add("mid");
    dots[end].classList.add("small");
    if (end + 1 < dots.length) dots[end + 1].classList.add("minus");
    let initTranslate;
    let endTranslate;
    if (index === 4) {
      initTranslate = 10;
      endTranslate = 5;
    } else {
      initTranslate = 10;
      endTranslate = 0;
    }
    animateDots(carousel, initTranslate, endTranslate);
  } else if (index + 2 === dots.length - 1) {
    const elements = 6;
    const end = dots.length - 1;
    const start = end - elements;
    if (start - 1 >= 0) dots[start - 1].className = "dot";
    if (end + 1 < dots.length) dots[end + 1].className = "dot";
    for (let i = start; i <= end; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    if (start - 1 >= 0) dots[start - 1].classList.add("minus");
    dots[start].classList.add("small");
    dots[start + 1].classList.add("mid");
    dots[end - 1].classList.add("mid");
    dots[end].classList.add("small");
    animateDots(carousel, 5, -5);
  } else if (index + 1 === dots.length - 1) {
    const elements = 5;
    const end = dots.length - 1;
    const start = end - elements;
    if (start - 1 >= 0) dots[start - 1].className = "dot";
    if (end + 1 < dots.length) dots[end + 1].className = "dot";
    for (let i = start; i <= end; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    if (start - 1 >= 0) dots[start - 1].classList.add("minus");
    dots[start].classList.add("small");
    dots[start + 1].classList.add("mid");
    dots[end].classList.add("mid");
    animateDots(carousel, 0, -5);
  } else {
    const elements = 4;
    const end = dots.length - 1;
    const start = end - elements;
    if (start - 1 >= 0) dots[start - 1].className = "dot";
    if (end + 1 < dots.length) dots[end + 1].className = "dot";
    for (let i = start; i <= end; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    if (start - 1 >= 0) dots[start - 1].classList.add("minus");
    dots[start].classList.add("small");
    dots[start + 1].classList.add("mid");
    animateDots(carousel, 0, -5);
  }
}
function moveDotsLeft(carousel, index) {
  resetDots(carousel);
  const dots = nodeState(carousel).dots;
  if (index === 0) {
    const elements = 4;
    for (let i = 0; i <= elements; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    dots[3].classList.add("mid");
    dots[4].classList.add("small");
    animateDots(carousel, -5, 0);
  } else if (index === 1) {
    const elements = 5;
    for (let i = 0; i <= elements; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    dots[0].classList.add("mid");
    dots[4].classList.add("mid");
    dots[5].classList.add("small");
    animateDots(carousel, -5, 0);
  } else if (index > 1 && index + 3 < dots.length - 1) {
    const elements = 6;
    const start = index - 2;
    const end = start + elements;
    if (start - 1 >= 0) dots[start - 1].className = "dot";
    if (end + 1 < dots.length) dots[end + 1].className = "dot";
    for (let i = start; i <= end; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    if (start - 1 >= 0) dots[start - 1].classList.add("minus");
    dots[start].classList.add("small");
    dots[start + 1].classList.add("mid");
    dots[end - 1].classList.add("mid");
    dots[end].classList.add("small");
    if (end + 1 < dots.length) dots[end + 1].classList.add("minus");
    let initTranslate;
    let endTranslate;
    if (index + 4 === dots.length - 1) {
      initTranslate = -10;
      endTranslate = -5;
    } else if (index === 2) {
      initTranslate = -5;
      endTranslate = 5;
    } else {
      initTranslate = -10;
      endTranslate = 0;
    }
    animateDots(carousel, initTranslate, endTranslate);
  } else if (index === dots.length - 1) {
    const elements = 4;
    const end = dots.length - 1;
    const start = end - elements;
    if (start - 1 >= 0) dots[start - 1].className = "dot";
    if (end + 1 < dots.length) dots[end + 1].className = "dot";
    for (let i = start; i <= end; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    if (start - 1 >= 0) dots[start - 1].classList.add("minus");
    dots[start].classList.add("small");
    dots[start + 1].classList.add("mid");
    animateDots(carousel, 0, -5);
  } else {
    const elements = 5;
    const end = dots.length - 1;
    const start = end - elements;
    for (let i = start; i <= end; i++) {
      dots[i].className = "dot";
      if (i === index) dots[i].classList.add("active");
    }
    if (start - 1 >= 0) dots[start - 1].classList.add("minus");
    dots[start].classList.add("small");
    dots[start + 1].classList.add("mid");
    dots[end].classList.add("mid");
    animateDots(carousel, -5, 0);
  }
}
function updateDotsIndicator(carousel, newPosition) {
  const st = nodeState(carousel);
  st.dots[st.position].classList.remove("active");
  st.dots[newPosition].classList.add("active");
}
function resetDots(carousel) {
  nodeState(carousel).dots.forEach((dot) => dot.className = "dot inactive");
}
function animateDots(carousel, from, to) {
  const dotContainer = carousel.querySelector(".navigation-dots .container-dots");
  dotContainer.style.transition = "none";
  dotContainer.style.transform = `translateX(${from}px)`;
  requestAnimationFrame(() => {
    dotContainer.style.transition = "transform 0.6s ease";
    dotContainer.style.transform = `translateX(${to}px)`;
  });
}

// site/shared/scroll-system/components/carousel/index.js
function makeDefaultState3() {
  return {
    active: false,
    // Movement
    slidesMoving: false,
    scrollLimit: 1,
    slidesScrolled: 0,
    hasReachedLimit: false,
    position: 0,
    // Slides
    numSlides: 0,
    normalSlides: [],
    customSizeSlides: [],
    centerPositioningSlides: [],
    useCenterPositioning: false,
    // Initial centred slide (0-based). Default 0 reproduces the historical
    // behaviour exactly; set via data-initial-slide. customIsSmall records the
    // breakpoint the panoramic loop was last centred at, so a breakpoint flip
    // can re-centre (the centred slot differs desktop vs mobile).
    initialSlide: 0,
    customIsSmall: null,
    // Transform-only virtual loop (opt-in: `carousel-virtual-loop`). When on,
    // the custom-size frames are driven by moveVirtualLoop instead of the
    // clone-and-rotate movers; virtualFrames holds their measured records.
    virtualLoop: false,
    virtualFrames: null,
    // Navigation
    hasNavigation: false,
    navigationEl: null,
    // Dots (desktop)
    hasDots: false,
    dotsEl: null,
    dots: [],
    indicator: null,
    dotsContainer: null,
    // Labels / timeline
    hasLabels: false,
    labelsEl: null,
    labelsContainer: null,
    indicators: null,
    daysNavigation: false,
    // set on first labels update; undefined compares false in the window test
    // (matches v1, which always seeds position 0 at init).
    windowStart: void 0,
    windowEnd: void 0,
    // Timeline label chunking (windowed labels with "..." markers).
    // Triggered by data-chunk-size (preferred) or the legacy .days-navigation
    // class. chunkFit === true means data-chunk-size="auto" (measure & fit).
    chunked: false,
    chunkFit: false,
    chunkSize: 7,
    // fixed-mode window size (data-chunk-size="N" or default)
    // Auto-fit ("auto"): each label's natural width, measured once; the window
    // is then fit by RENDERING candidates and detecting when a label is squeezed.
    naturalWidths: null,
    winLo: null,
    // current visible middle-window range (inclusive); shifts only
    winHi: null,
    // when the active label crosses an edge
    chunkFadeTimer: null,
    // in-flight crossfade timer
    chunkRendered: false,
    // false until the first window paint (so the first
    // fixed-mode render doesn't crossfade — there's nothing to fade from)
    chunkItemsKey: null,
    // signature of the currently rendered window items, so
    // a position change that resolves to the SAME visible window doesn't fade
    // Mobile dot windowing
    dotsPositioner: DOT_WINDOW_START,
    // Autoplay
    sliderInterval: 1e4,
    sliderTimer: null,
    // Behaviour
    infiniteLoop: false,
    reverse: false
  };
}
var _carousels = [];
function getActiveCarousel(section) {
  if (!section) return { carousels: [], carousel: null };
  const carousels = section.querySelectorAll(".si-carousel");
  if (carousels.length === 0) return { carousels, carousel: null };
  const carousel = carousels.length === 1 ? carousels[0] : nodeState(carousels[0])?.active ? carousels[0] : carousels[1];
  return { carousels, carousel };
}
function initCarousels() {
  setCarousels();
  registerResize(remeasureCarousels);
  scheduleChunkFitRemeasure();
}
function setCarousels() {
  _carousels.length = 0;
  document.querySelectorAll(".si-carousel").forEach((carousel) => {
    initNodeState(carousel, makeDefaultState3);
    carouselSetStates(carousel);
    carouselInitDOM(carousel);
    const st = nodeState(carousel);
    if (!st.virtualLoop) centerCustomFramesAtInit(carousel);
    if (st.useCenterPositioning) {
      st.centerPositioningSlides.forEach((frame) => {
        if (st.initialSlide !== 0) updateCenterClasses(frame.el, st.initialSlide);
        centerCurrentMid(frame, st.initialSlide);
      });
    }
    if (st.initialSlide !== 0) seedInitialPosition(carousel);
    observeCarouselVisibility(carousel);
    if (st.virtualLoop) bindVirtualEarlyLayout(carousel);
    if (st.chunkFit) watchArrowResize(carousel);
    _carousels.push(carousel);
  });
}
function carouselSetStates(carousel) {
  const st = nodeState(carousel);
  const isVirtualLoop = carousel.classList.contains("carousel-virtual-loop");
  const isInfiniteLoop = carousel.classList.contains("infinite-loop") || isVirtualLoop;
  const navigationEl = carousel.querySelector(".navigation-container");
  const dotsEl = navigationEl?.querySelector(".dots-container");
  const labelsEl = navigationEl?.querySelector(".labels-container");
  const normalSlides = carousel.querySelectorAll(
    ".carousel-frame:not(.center-positioning):not(.slide-custom-size)"
  );
  const customSizeSlides = carousel.querySelectorAll(".carousel-frame.slide-custom-size");
  const centerSlides = carousel.querySelectorAll(".carousel-frame.center-positioning");
  let useCenterPositioning = false;
  let numSlides = 0;
  if (isInfiniteLoop && !isVirtualLoop) {
    cloneCustomFramesForLoop(carousel);
  }
  if (normalSlides.length > 0) {
    numSlides = normalSlides[0].querySelectorAll(".slide").length;
  }
  if (centerSlides.length > 0) {
    st.centerPositioningSlides = Array.from(centerSlides).map((el) => ({ el, offsets: [] }));
    useCenterPositioning = true;
    if (!numSlides) numSlides = centerSlides[0].querySelectorAll(".slide").length;
  }
  st.normalSlides = normalSlides;
  st.customSizeSlides = customSizeSlides;
  st.hasNavigation = !!navigationEl;
  st.hasDots = !!dotsEl;
  st.hasLabels = !!labelsEl;
  st.navigationEl = navigationEl;
  st.dotsEl = dotsEl;
  st.labelsEl = labelsEl;
  st.useCenterPositioning = useCenterPositioning;
  st.numSlides = numSlides;
  st.infiniteLoop = isInfiniteLoop;
  st.virtualLoop = isVirtualLoop;
  if (isVirtualLoop) setupVirtualLoop(st);
  let initialSlide = parseInt(carousel.dataset.initialSlide, 10);
  if (!Number.isFinite(initialSlide) || initialSlide < 0) initialSlide = 0;
  if (numSlides > 0) initialSlide = Math.min(initialSlide, numSlides - 1);
  st.initialSlide = initialSlide;
}
function carouselInitDOM(carousel) {
  const st = nodeState(carousel);
  const navigationContainer = st.navigationEl;
  const arrowLeft = navigationContainer?.querySelector(".left-arrow");
  const arrowRight = navigationContainer?.querySelector(".right-arrow");
  const signal = getSignal();
  markRegion(carousel, "Carousel");
  if (navigationContainer && st.hasDots) {
    const { dots, indicator } = buildDots({
      container: st.dotsEl,
      count: st.numSlides,
      onDotClick: (i) => carouselHandleDotClick(i, carousel),
      signal
    });
    st.dots = dots;
    st.indicator = indicator;
    st.dotsContainer = st.dotsEl;
  }
  arrowLeft?.addEventListener("click", () => carouselHandleArrowClick("left"), { signal });
  arrowRight?.addEventListener("click", () => carouselHandleArrowClick("right"), { signal });
  if (navigationContainer && st.hasLabels) {
    const labelsContainer = st.labelsEl;
    const indicators = labelsContainer.querySelectorAll(".indicator");
    if (!indicators || indicators.length <= 0) return;
    if (UI.isSmall) {
      initMobileDots(carousel);
    } else {
      indicators.forEach((indicator, index) => {
        indicator.addEventListener(
          "click",
          () => carouselHandleIndicatorClick(index, carousel),
          { signal }
        );
      });
    }
    st.indicators = indicators;
    st.labelsContainer = labelsContainer;
    if (labelsContainer.classList.contains("days-navigation")) st.daysNavigation = true;
    const chunkAttr = carousel.dataset.chunkSize;
    st.chunkFit = chunkAttr === "auto";
    st.chunked = st.daysNavigation || chunkAttr !== void 0;
    if (!st.chunkFit && chunkAttr) {
      const n = parseInt(chunkAttr, 10);
      if (Number.isFinite(n) && n > 0) st.chunkSize = n;
    }
    carouselUpdateIndicators(0, carousel);
  }
}
function centerCustomFramesAtInit(carousel) {
  const st = nodeState(carousel);
  if (!st.infiniteLoop) return;
  if (!carousel.classList.contains("carousel-panoramic")) return;
  const n = st.numSlides;
  if (!n || !st.customSizeSlides || !st.customSizeSlides.length) return;
  const isSmall = UI.isSmall;
  const slot = customCenterSlot(isSmall);
  const rotation = ((slot - st.initialSlide) % n + n) % n;
  st.customSizeSlides.forEach((frame) => {
    if (frame.children.length % n === 0) rotateCustomTrackRight(frame, rotation);
  });
  st.customIsSmall = isSmall;
}
function seedInitialPosition(carousel) {
  const st = nodeState(carousel);
  const pos = st.initialSlide;
  if (!st.infiniteLoop) {
    st.normalSlides.forEach((frame) => {
      frame.style.transform = `translateX(-${pos * 100}%)`;
    });
  }
  if (st.indicators && st.indicators[pos]) {
    st.indicators[0]?.classList.remove("active");
    st.indicators[pos].classList.add("active");
  }
  if (st.dots && st.dots.length) {
    repositionRail(st, pos);
  }
  st.position = pos;
}
function bindVirtualEarlyLayout(carousel) {
  const EE = window.EventEmitter;
  if (!EE || typeof EE.on !== "function") return;
  const st = nodeState(carousel);
  const sectionEl = carousel.closest(".section");
  if (!sectionEl) return;
  const layoutIfNear = (data) => {
    const ss2 = window.ScrollSystem;
    const list = ss2 && ss2.state && ss2.state.sections;
    if (!list || !list.length) return;
    const myIndex = Array.prototype.indexOf.call(list, sectionEl);
    if (myIndex < 0) return;
    const target = data && typeof data.newSection === "number" ? data.newSection : 0;
    if (Math.abs(myIndex - target) <= 1) {
      requestAnimationFrame(() => layoutVirtualLoop(st));
    }
  };
  EE.on("onStartChangingSection", layoutIfNear);
  EE.on("sectionChanged", layoutIfNear);
  const ss = window.ScrollSystem;
  const start = ss && ss.state && typeof ss.state.activeSection === "number" ? ss.state.activeSection : 0;
  layoutIfNear({ newSection: start });
}
function observeCarouselVisibility(carousel) {
  observeOnce(
    carousel,
    () => {
      const st = nodeState(carousel);
      if (st.virtualLoop) {
        requestAnimationFrame(() => layoutVirtualLoop(st));
      }
      if (st.chunkFit && !UI.isSmall) {
        scheduleFitAndReflow(carousel);
      }
      if (st.dots && st.dots.length) {
        requestAnimationFrame(() => {
          measureDots(st);
          repositionRail(st, st.position);
        });
      }
      carouselInitTimer(carousel);
      st.active = true;
    },
    UI.isSmall ? 0.1 : 0.7
  );
}
function setCarouselActive(el, active) {
  if (!el || !hasNodeState(el)) return;
  nodeState(el).active = !!active;
}
function remeasureCarousels() {
  _carousels.forEach((carousel) => {
    const st = nodeState(carousel);
    if (!st) return;
    if (st.virtualLoop) {
      layoutVirtualLoop(st);
    } else if (
      // Legacy panoramic loop: the centred slot differs desktop vs mobile. On
      // a breakpoint flip the base offset moves the centred slot from oldSlot
      // to newSlot; the currently-centred logical slide is physically at
      // oldSlot, so rotating right by (newSlot - oldSlot) keeps it centred.
      st.infiniteLoop && st.customIsSmall !== null && carousel.classList.contains("carousel-panoramic") && st.numSlides > 0
    ) {
      const isSmall = UI.isSmall;
      if (isSmall !== st.customIsSmall) {
        const oldSlot = customCenterSlot(st.customIsSmall);
        const newSlot = customCenterSlot(isSmall);
        const delta = ((newSlot - oldSlot) % st.numSlides + st.numSlides) % st.numSlides;
        st.customSizeSlides.forEach((frame) => {
          if (frame.children.length % st.numSlides === 0) {
            rotateCustomTrackRight(frame, delta);
          }
        });
        st.customIsSmall = isSmall;
      }
    }
    (st.centerPositioningSlides || []).forEach((s) => {
      s.offsets = [];
    });
    if (st.chunkFit && !UI.isSmall && st.indicators) {
      scheduleFitAndReflow(carousel);
    }
  });
  const active = getState().activeSectionEl;
  if (!active) return;
  active.querySelectorAll(".si-carousel").forEach((carousel) => {
    const st = nodeState(carousel);
    if (!st) return;
    if (st.dots && st.dots.length) {
      measureDots(st);
      repositionRail(st, st.position);
    }
    if (!st.useCenterPositioning) return;
    const asymmetric = carousel.classList.contains("carousel-asymmetric");
    st.centerPositioningSlides.forEach((frame) => {
      centerCurrentMid(frame, st.position, asymmetric);
    });
  });
}
function carouselHandleAutomaticSlide() {
  const { carousels, carousel } = getActiveCarousel(getState().activeSectionEl);
  if (!carousel) return;
  const st = nodeState(carousel);
  const desiredPosition = st.reverse ? st.position - 1 : st.position + 1;
  if (isLimitReached(st)) return;
  if (carousels.length > 1) carouselsMoveSlides(desiredPosition, carousels);
  else carouselMoveSlides(desiredPosition, carousel);
}
function carouselHandleDotClick(dotClicked, carousel) {
  if (state.isMoving) return;
  const st = nodeState(carousel);
  const desiredPosition = dotClicked > st.position ? st.position + 1 : st.position - 1;
  carouselMoveSlides(desiredPosition, carousel);
}
function carouselHandleIndicatorClick(indicatorClicked, carousel) {
  if (state.isMoving) return;
  const { carousels } = getActiveCarousel(getState().activeSectionEl);
  if (carousels.length === 0) return;
  if (carousels.length > 1) carouselsMoveSlides(indicatorClicked, carousels);
  else carouselMoveSlides(indicatorClicked, carousel);
}
function carouselHandleArrowClick(arrowClicked) {
  if (state.isMoving) return;
  const { carousels, carousel } = getActiveCarousel(getState().activeSectionEl);
  if (!carousel) return;
  const st = nodeState(carousel);
  const desiredPosition = arrowClicked === "left" ? st.position - 1 : st.position + 1;
  if (carousels.length > 1) carouselsMoveSlides(desiredPosition, carousels);
  else carouselMoveSlides(desiredPosition, carousel);
}
function carouselMoveSlides(desiredPosition, carousel) {
  const st = nodeState(carousel);
  if (getState().isMoving || !st.active) return;
  setState({ isMoving: true });
  st.slidesMoving = true;
  const current = st.position;
  const infiniteLoop = st.infiniteLoop;
  const newPosition = desiredPosition === 0 && current === 0 ? -1 : desiredPosition;
  if (!infiniteLoop && newPosition >= st.numSlides) {
    carouselWrapToStart(carousel);
    return;
  }
  if (!infiniteLoop && newPosition < 0) {
    carouselWrapToEnd(carousel);
    return;
  }
  const asymmetric = carousel.classList.contains("carousel-asymmetric");
  st.centerPositioningSlides.forEach((frame) => {
    updateCenterClasses(frame.el, newPosition);
    centerCurrentMid(frame, newPosition, asymmetric);
  });
  applyNormalFrames(st, { current, desiredPosition, newPosition, infiniteLoop });
  if (st.virtualLoop) moveVirtualLoop(st, current, newPosition);
  else animateCustomFrames(st, { current, desiredPosition, infiniteLoop });
  carouselUpdateIndicators(newPosition, carousel);
  setManagedTimeout(() => {
    setState({ isMoving: false });
    carouselStopTimer(carousel);
    st.slidesMoving = false;
  }, state.sectionMoveTime);
}
function carouselsMoveSlides(desiredPosition, carousels) {
  if (getState().isMoving) return;
  const carouselArray = Array.from(carousels);
  const anyActive = carouselArray.some((carousel) => nodeState(carousel)?.active);
  if (!anyActive) return;
  setState({ isMoving: true });
  carouselArray.forEach((carousel) => {
    const st = nodeState(carousel);
    st.slidesMoving = true;
    const current = st.position;
    const infiniteLoop = st.infiniteLoop;
    const newPosition = desiredPosition === 0 && current === 0 ? -1 : desiredPosition;
    if (!infiniteLoop && newPosition >= st.numSlides) {
      carouselWrapToStart(carousel);
      return;
    }
    if (!infiniteLoop && newPosition < 0) {
      carouselWrapToEnd(carousel);
      return;
    }
    applyNormalFrames(st, { current, desiredPosition, newPosition, infiniteLoop });
    carouselUpdateIndicators(newPosition, carousel);
  });
  setManagedTimeout(() => {
    setState({ isMoving: false });
    carouselArray.forEach((carousel) => {
      carouselStopTimer(carousel);
      nodeState(carousel).slidesMoving = false;
    });
  }, state.sectionMoveTime);
}
function carouselWrapToStart(carousel) {
  const st = nodeState(carousel);
  const asymmetric = carousel.classList.contains("carousel-asymmetric");
  st.centerPositioningSlides.forEach((frame) => {
    updateCenterClasses(frame.el, 0);
    centerCurrentMid(frame, 0, asymmetric);
  });
  resetNormalFrames(st);
  carouselUpdateIndicators(0, carousel);
  st.dotsPositioner = DOT_WINDOW_START;
  setManagedTimeout(() => {
    setState({ isMoving: false });
    carouselStopTimer(carousel);
  }, state.sectionMoveTime);
}
function carouselWrapToEnd(carousel) {
  const st = nodeState(carousel);
  const newPosition = st.numSlides - 1;
  const asymmetric = carousel.classList.contains("carousel-asymmetric");
  for (let index = 0; index < st.centerPositioningSlides.length; index++) {
    const frame = st.centerPositioningSlides[index];
    if (frame.offsets[newPosition] === void 0) {
      setState({ isMoving: false });
      return;
    }
    updateCenterClasses(frame.el, newPosition);
    centerCurrentMid(frame, newPosition, asymmetric);
  }
  placeNormalFramesAt(st, newPosition);
  carouselUpdateIndicators(newPosition, carousel);
  st.dotsPositioner = DOT_WINDOW_END;
  setManagedTimeout(() => {
    setState({ isMoving: false });
    carouselStopTimer(carousel);
  }, state.sectionMoveTime);
}
function carouselUpdateIndicators(newPosition, carousel) {
  const st = nodeState(carousel);
  if (!st.dotsContainer && !st.labelsContainer) return;
  if (st.dotsContainer) {
    const movPositions = newPosition - st.position;
    const indicatorOffset = st.dotSize + st.dotsGap;
    const indicatorMovement = newPosition * indicatorOffset;
    const dotMovement = movPositions > 0 ? -(st.indicatorSize + st.dotsGap) : 0;
    const fromIndex = movPositions > 0 ? st.position : st.position - 1;
    const toIndexExclusive = movPositions > 0 ? newPosition : newPosition - 1;
    const stepDirection = movPositions > 0 ? 1 : -1;
    for (let i = fromIndex; i !== toIndexExclusive; i += stepDirection) {
      if (st.dots[i]) st.dots[i].style.transform = `translateX(${dotMovement}px)`;
    }
    st.indicator.style.transform = `translateX(${indicatorMovement}px)`;
  }
  if (st.labelsContainer) {
    let direction = "none";
    if (newPosition !== st.position) {
      const isWrapForward = newPosition === 0 && st.position !== 1;
      const isWrapBackward = newPosition > 1 && st.position === 0;
      direction = !isWrapBackward && (newPosition > st.position || isWrapForward) ? "forward" : "backward";
    }
    if (!UI.isSmall && st.chunked) {
      if (st.chunkFit && renderFitWindow(carousel, newPosition, direction)) {
      } else if (newPosition === 0 || newPosition <= st.windowStart || newPosition > st.windowEnd) {
        const wElements = Array.from(st.indicators).slice(1, -1);
        const chunk = getChunk(wElements, newPosition, direction, st.chunkSize);
        const key = chunk.items.join(",");
        const changed = key !== st.chunkItemsKey;
        if (changed || !st.chunkRendered) {
          st.chunkItemsKey = key;
          const doSwap = () => {
            st.windowStart = chunk.startIndex;
            st.windowEnd = chunk.endIndex;
            updateTimelineFromChunk(wElements, chunk);
          };
          const animate = changed && st.chunkRendered && !(CONFIG.respectReducedMotion && prefersReducedMotion()) && typeof requestAnimationFrame !== "undefined";
          if (animate) crossfadeShift(carousel, doSwap);
          else doSwap();
          st.chunkRendered = true;
        }
      }
    }
    if (UI.isSmall) {
      updateDotsIndicator(carousel, newPosition);
      if (st.numSlides > 5) {
        let positioner = st.dotsPositioner;
        if (direction === "forward") {
          if (positioner === DOT_WINDOW_END) moveDotsRight(carousel, newPosition);
          positioner = positioner < DOT_WINDOW_END ? positioner + 1 : positioner;
        }
        if (direction === "backward") {
          if (positioner === DOT_WINDOW_START) moveDotsLeft(carousel, newPosition);
          positioner = positioner > DOT_WINDOW_START ? positioner - 1 : positioner;
        }
        st.dotsPositioner = positioner;
      }
    }
    st.indicators[st.position].classList.remove("active");
    st.indicators[newPosition].classList.add("active");
  }
  st.position = newPosition;
}
function getChunk(elements, startIndex, direction, chunkSize = 7) {
  const total = elements.length;
  let start = direction === "forward" ? startIndex : startIndex - chunkSize;
  start = Math.max(0, Math.min(start, total - chunkSize));
  const end = start + chunkSize;
  const hasLeft = start > 0;
  const hasRight = end < total;
  if (hasLeft && hasRight) {
    start += direction === "forward" ? -1 : 2;
  } else if (hasLeft && !hasRight) {
    start += 1;
  }
  const visible = [];
  if (hasLeft) visible.push("dots");
  const realCount = chunkSize - (hasLeft ? 1 : 0) - (hasRight ? 1 : 0);
  for (let i = 0; i < realCount; i++) {
    visible.push(start + i);
  }
  if (hasRight) visible.push("dots");
  return { startIndex: start, endIndex: start + realCount, items: visible };
}
function updateTimelineFromChunk(elements, chunkData) {
  const indicators = elements;
  const container = indicators[0].parentNode;
  container.querySelectorAll(".dots").forEach((d) => d.remove());
  indicators.forEach((el) => el.style.display = "none");
  chunkData.items.forEach((item, index) => {
    if (item === "dots") {
      const dotsPosition = index < chunkData.items.length / 2 ? 0 : -1;
      const dots = document.createElement("span");
      dots.className = "dots";
      dots.textContent = "...";
      container.insertBefore(dots, indicators.at(dotsPosition));
    } else {
      indicators[item].style.display = "";
      indicators[item].style.opacity = "";
      indicators[item].style.transition = "";
    }
  });
}
var CHUNK_FADE_MS = 150;
var CHUNK_FIT_DEBOUNCE_MS = 60;
function measureChunkFit(carousel) {
  const st = nodeState(carousel);
  const list = st.indicators;
  if (!list || list.length < 3) return false;
  const track = list[0].parentNode;
  if (!track || track.clientWidth <= 0) return false;
  track.querySelectorAll(".dots").forEach((d) => d.remove());
  const savedCss = new Array(list.length);
  for (let i = 0; i < list.length; i++) {
    savedCss[i] = list[i].style.cssText;
    list[i].style.display = "";
    list[i].style.setProperty("flex", "0 0 auto", "important");
    list[i].style.setProperty("white-space", "nowrap", "important");
  }
  const naturals = [];
  for (let i = 0; i < list.length; i++) naturals.push(list[i].getBoundingClientRect().width);
  for (let i = 0; i < list.length; i++) list[i].style.cssText = savedCss[i];
  let anyPositive = false;
  for (const w of naturals) if (w > 0) anyPositive = true;
  if (!anyPositive) return false;
  st.naturalWidths = naturals;
  if (carousel.dataset.chunkDebug !== void 0) {
    console.log("[chunk-fit] naturals", naturals);
  }
  return true;
}
function windowItems(lo, hi, n) {
  const items = [];
  if (lo > 0) items.push("dots");
  for (let k = lo; k <= hi; k++) items.push(k);
  if (hi < n - 1) items.push("dots");
  return items;
}
function renderFitWindow(carousel, position, direction) {
  const st = nodeState(carousel);
  const naturals = st.naturalWidths;
  if (!naturals || !st.indicators) return false;
  const n = st.indicators.length - 2;
  if (n <= 0) return false;
  const active = Math.max(0, Math.min(position - 1, n - 1));
  if (st.winLo != null && active >= st.winLo && active <= st.winHi) return true;
  const animate = st.winLo != null && !(CONFIG.respectReducedMotion && prefersReducedMotion()) && typeof requestAnimationFrame !== "undefined";
  if (animate) crossfadeShift(carousel, () => growFit(carousel, active, direction, position));
  else growFit(carousel, active, direction, position);
  return true;
}
function growFit(carousel, active, direction, position) {
  const st = nodeState(carousel);
  const naturals = st.naturalWidths;
  const list = st.indicators;
  const wElements = Array.from(list).slice(1, -1);
  const n = wElements.length;
  const rectW = (e) => e.getBoundingClientRect().width;
  const squeezed = (lo2, hi2) => {
    updateTimelineFromChunk(wElements, { items: windowItems(lo2, hi2, n) });
    if (rectW(list[0]) < naturals[0] - 1) return true;
    if (rectW(list[list.length - 1]) < naturals[list.length - 1] - 1) return true;
    for (let k = lo2; k <= hi2; k++) {
      if (rectW(wElements[k]) < naturals[k + 1] - 1) return true;
    }
    return false;
  };
  let lo = active;
  let hi = active;
  if (direction === "backward") {
    while (lo > 0 && !squeezed(lo - 1, hi)) lo--;
    while (hi < n - 1 && !squeezed(lo, hi + 1)) hi++;
  } else {
    while (hi < n - 1 && !squeezed(lo, hi + 1)) hi++;
    while (lo > 0 && !squeezed(lo - 1, hi)) lo--;
  }
  updateTimelineFromChunk(wElements, { items: windowItems(lo, hi, n) });
  st.winLo = lo;
  st.winHi = hi;
  st.windowStart = lo;
  st.windowEnd = hi + 1;
  if (carousel.dataset.chunkDebug !== void 0) {
    console.log("[chunk-fit] window @pos", position, "->", windowItems(lo, hi, n));
  }
}
function crossfadeShift(carousel, doFit) {
  const st = nodeState(carousel);
  const list = st.indicators;
  const track = list[0].parentNode;
  const wElements = Array.from(list).slice(1, -1);
  const showing = () => [
    ...wElements.filter((e) => e.style.display !== "none"),
    ...track.querySelectorAll(".dots")
  ];
  if (st.chunkFadeTimer) clearManagedTimeout(st.chunkFadeTimer);
  showing().forEach((e) => {
    e.style.transition = `opacity ${CHUNK_FADE_MS}ms ease`;
    e.style.opacity = "0";
  });
  st.chunkFadeTimer = setManagedTimeout(() => {
    doFit();
    const next = showing();
    next.forEach((e) => {
      e.style.transition = "none";
      e.style.opacity = "0";
    });
    track.getBoundingClientRect();
    requestAnimationFrame(() => {
      next.forEach((e) => {
        e.style.transition = `opacity ${CHUNK_FADE_MS}ms ease`;
        e.style.opacity = "";
      });
    });
    st.chunkFadeTimer = null;
  }, CHUNK_FADE_MS);
}
function fitAndReflow(carousel) {
  measureChunkFit(carousel);
  reflowTimeline(carousel);
}
function scheduleFitAndReflow(carousel) {
  const st = nodeState(carousel);
  if (!st || !st.chunkFit || UI.isSmall) return;
  if (st.fitReflowTimer) clearManagedTimeout(st.fitReflowTimer);
  st.fitReflowTimer = setManagedTimeout(() => {
    st.fitReflowTimer = null;
    fitAndReflow(carousel);
  }, CHUNK_FIT_DEBOUNCE_MS);
}
function reflowTimeline(carousel) {
  const st = nodeState(carousel);
  if (UI.isSmall || !st.chunked || !st.indicators) return;
  if (st.chunkFit) {
    st.winLo = null;
    if (renderFitWindow(carousel, st.position, "forward")) return;
  }
  const wElements = Array.from(st.indicators).slice(1, -1);
  const chunk = getChunk(wElements, st.position, "forward", st.chunkSize);
  st.windowStart = chunk.startIndex;
  st.windowEnd = chunk.endIndex;
  updateTimelineFromChunk(wElements, chunk);
}
function isCarouselInActiveSection(carousel) {
  const activeEl = state.activeSectionEl;
  if (!activeEl) return true;
  return carousel.closest(".section") === activeEl;
}
function scheduleChunkFitRemeasure() {
  if (typeof document === "undefined" || !document.fonts || !document.fonts.ready) return;
  document.fonts.ready.then(() => {
    _carousels.forEach((carousel) => {
      const st = nodeState(carousel);
      if (st && st.chunkFit && !UI.isSmall && isCarouselInActiveSection(carousel)) {
        scheduleFitAndReflow(carousel);
      }
    });
  });
}
function watchArrowResize(carousel) {
  if (typeof ResizeObserver === "undefined") return;
  const arrows = [carousel.querySelector(".left-arrow"), carousel.querySelector(".right-arrow")].filter(
    Boolean
  );
  if (arrows.length === 0) return;
  let seeded = false;
  const ro = new ResizeObserver(() => {
    if (!seeded) {
      seeded = true;
      return;
    }
    const st = nodeState(carousel);
    if (st && st.chunkFit && !UI.isSmall) scheduleFitAndReflow(carousel);
  });
  arrows.forEach((a) => ro.observe(a));
  registerCleanup(() => ro.disconnect());
}
function carouselInitTimer(carousel) {
  const st = nodeState(carousel);
  st.sliderTimer = setManagedTimeout(() => carouselHandleAutomaticSlide(), st.sliderInterval);
}
function carouselStopTimer(carousel) {
  clearManagedTimeout(nodeState(carousel).sliderTimer);
}
function carouselHandleVerticalScroll(section, delta) {
  if (state.isMoving) return false;
  const { carousels, carousel } = getActiveCarousel(section);
  if (!carousel) return false;
  if (delta < 0) return false;
  const st = nodeState(carousel);
  if (isLimitReached(st)) return false;
  let movement = false;
  if (carousels.length > 1) {
    carouselsMoveSlides(st.position + 1, carousels);
    movement = true;
  } else {
    movement = carouselMoveSlides(st.position + 1, carousel);
  }
  recordScroll(st);
  return !!movement;
}
function carouselHandleHorizontalScroll(section, delta) {
  if (state.handlingScroll || state.isMoving) return false;
  setState({ handlingScroll: true });
  const { carousels, carousel } = getActiveCarousel(section);
  if (!carousel) {
    setState({ handlingScroll: false });
    return false;
  }
  const st = nodeState(carousel);
  const desiredPosition = delta < 0 ? st.position - 1 : st.position + 1;
  let movement = false;
  if (carousels.length > 1) {
    carouselsMoveSlides(desiredPosition, carousels);
    movement = true;
  } else {
    movement = carouselMoveSlides(desiredPosition, carousel);
  }
  st.slidesScrolled += 1;
  st.hasReachedLimit = true;
  setState({ handlingScroll: false });
  return !!movement;
}

// site/shared/scroll-system/components/cards.js
var _cards = /* @__PURE__ */ new WeakMap();
function initCards() {
  getState().sections.forEach((section) => {
    const cards = section.querySelectorAll(".card");
    if (!cards.length) return;
    _cards.set(section, {
      activeCard: 0,
      activeCardEl: cards[0] || null,
      cards
    });
  });
}
function handleCardsParallax(el, section) {
  const cs = section && _cards.get(section);
  if (!cs) return false;
  if (getState().isMoving) return false;
  if (state.touchDirection !== "up" && state.touchDirection !== "down") return false;
  let nextCard;
  let nextCardEl;
  if (state.touchDirection === "up") {
    el.style.overflow = "hidden";
    nextCard = cs.activeCard + 1;
    if (nextCard >= cs.cards.length) return false;
    nextCardEl = cs.cards[nextCard];
    setState({ isMoving: true });
    nextCardEl.style.transform = "translateY(-100%)";
  } else {
    nextCard = cs.activeCard - 1;
    if (nextCard === 0) el.style.overflow = "auto";
    if (nextCard < 0) return false;
    nextCardEl = cs.cards[nextCard];
    setState({ isMoving: true });
    cs.cards[cs.activeCard].style.transform = "translateY(0)";
  }
  setManagedTimeout(() => {
    cs.activeCard = nextCard;
    cs.activeCardEl = cs.cards[nextCard];
    setState({ isMoving: false });
  }, state.sectionMoveTime);
  return true;
}

// site/shared/scroll-system/core/loader.js
var LOADER_DISMISS_MS = 500;
function handleLoaderSection(onReady) {
  const loader = document.querySelector(".si-loader");
  if (!loader) {
    onReady();
    return;
  }
  const signal = getSignal();
  const cameFromInternalPage = document.referrer && new URL(document.referrer).origin === window.location.origin;
  function commitLoaderRemoval() {
    loader.remove();
    const [, ...sections] = state.sections;
    setState({
      isMoving: false,
      sections,
      activeSection: 0,
      activeSectionEl: sections[0]
    });
    onReady();
  }
  if (sessionStorage.getItem("si_loader_seen") === "true" || cameFromInternalPage) {
    const section = state.sections[1];
    if (section) {
      const previousTransition = section.style.transition;
      section.style.transition = "none";
      section.style.transform = "translateY(0)";
      section.getBoundingClientRect();
      section.style.transition = previousTransition;
    }
    commitLoaderRemoval();
    return;
  }
  const loaderButton = loader.querySelector(".loader-button");
  if (!loaderButton) {
    onReady();
    return;
  }
  function handleLoaderClick() {
    sessionStorage.setItem("si_loader_seen", "true");
    loader.classList.remove("loading");
    setManagedTimeout(goNextSection, LOADER_DISMISS_MS);
    loader.addEventListener("transitionend", removeLoader, { signal });
    loaderButton.removeEventListener("click", handleLoaderClick);
  }
  function removeLoader(e) {
    if (e.target !== loader) return;
    commitLoaderRemoval();
  }
  loaderButton.addEventListener(
    "animationend",
    () => loaderButton.addEventListener("click", handleLoaderClick, { signal }),
    { signal }
  );
}

// site/shared/scroll-system/core/input.js
var prevTime = Date.now();
var scrollings = [];
function addMouseWheelHandler() {
  document.addEventListener("wheel", handleWheelScroll, {
    passive: CONFIG.passiveWheel,
    signal: getSignal()
  });
}
function handleWheelScroll(e) {
  if (isLocked()) return;
  const curTime = Date.now();
  setState({ grabbing: false, wheeling: true });
  const valueY = e.deltaY;
  const valueX = e.deltaX;
  const deltaY = Math.sign(valueY);
  const deltaX = Math.sign(valueX);
  const horizontalMovement = typeof e.wheelDeltaX !== "undefined" || typeof e.deltaX !== "undefined";
  const verticallyScrolling = Math.abs(e.deltaX) < Math.abs(e.deltaY) || !horizontalMovement;
  const directionV = deltaY < 0 ? "down" : "up";
  const directionH = deltaX < 0 ? "right" : "left";
  const value = verticallyScrolling ? valueY : valueX;
  const direction = verticallyScrolling ? directionV : directionH;
  if (scrollings.length > 149) scrollings.shift();
  scrollings.push(Math.abs(value));
  const timeDiff = curTime - prevTime;
  prevTime = curTime;
  if (timeDiff > 200) scrollings = [];
  setState({ wheelDirection: direction });
  if (state.isMoving) return;
  const averageEnd = getAverage(scrollings, 10);
  const averageMiddle = getAverage(scrollings, 70);
  const isAccelerating2 = averageEnd >= averageMiddle;
  if (!isAccelerating2) return;
  const section = getState().activeSectionEl;
  const isHorizontalSection = section.classList.contains("hsection");
  const sectionHasSliderControl = section.classList.contains("slider-control");
  const sectionHasCarouselControl = section.classList.contains("carousel-control");
  if (verticallyScrolling) {
    if (sectionHasSliderControl && slideHandleVerticalScroll(section, deltaY)) return;
    if (sectionHasCarouselControl && carouselHandleVerticalScroll(section, deltaY)) return;
    if (isHorizontalSection && handleVerticalScroll(section, deltaY)) return;
    scrolling(directionV);
  } else {
    if (sectionHasSliderControl && slideHandleHorizontalScroll(section, deltaX)) return;
    if (sectionHasCarouselControl && carouselHandleHorizontalScroll(section, deltaX)) return;
    if (isHorizontalSection) {
      const handled = handleHorizontalScroll(section, deltaX);
      if (handled === false) goNextSection();
    }
  }
}
var touchStartY = 0;
var touchStartX = 0;
var touchEndY = 0;
var touchEndX = 0;
function addTouchHandler() {
  const signal = getSignal();
  const body = siElements.body;
  const main = siElements.main;
  body.addEventListener("touchmove", removeBounce, { passive: false, signal });
  main.addEventListener("touchstart", touchStartHandler, { passive: false, signal });
  main.addEventListener("touchmove", touchMoveHandler, { passive: false, signal });
  document.addEventListener("touchend", touchEndHandler, { signal });
}
function touchStartHandler(e) {
  touchStartY = e.pageY;
  touchStartX = e.pageX;
}
function touchMoveHandler(e) {
  if (isLocked()) return;
  const activeSectionEl = getState().activeSectionEl;
  const isOverflowSection = activeSectionEl.querySelector(".overflow");
  setState({ grabbing: true, wheeling: false });
  if (isOverflowSection) e.stopPropagation();
  touchEndY = e.pageY;
  touchEndX = e.pageX;
  const isVerticalLong = Math.abs(touchStartY - touchEndY) > window.innerHeight / 100 * 5;
  const isHorizontalLong = Math.abs(touchStartX - touchEndX) > window.innerWidth / 100 * 5;
  const isVerticallyLonger = Math.abs(touchStartY - touchEndY) > Math.abs(touchStartX - touchEndX);
  const deltaY = Math.sign(touchStartY - touchEndY);
  const deltaX = Math.sign(touchStartX - touchEndX);
  const directionV = deltaY < 0 ? "down" : "up";
  const directionH = deltaX < 0 ? "right" : "left";
  const direction = isVerticallyLonger ? directionV : directionH;
  setState({ touchDirection: direction });
  if (state.isMoving) return;
  const section = getState().activeSectionEl;
  const isHorizontalSection = section.classList.contains("hsection");
  const sectionHasSliderControl = section.classList.contains("slider-control");
  const sectionHasCarouselControl = section.classList.contains("carousel-control");
  if (isVerticallyLonger) {
    if (!isVerticalLong) return;
    if (isHorizontalSection && handleVerticalScroll(section, deltaY)) return;
    const scrollableEl = section.querySelector(".overflow");
    if (scrollableEl) {
      const hasCards = section.querySelector(".cards-container");
      if (hasCards && handleScrollOverflow.isAtBottom(scrollableEl)) {
        const handled = handleCardsParallax(scrollableEl, section);
        if (handled) return;
        if (directionV === "up") scrolling(directionV);
      }
      if (handleScrollOverflow.isScrolled(directionV, scrollableEl) && handleScrollOverflow.shouldMovePage()) {
        if (sectionHasSliderControl && slideHandleVerticalScroll(section, deltaY)) return;
        if (sectionHasCarouselControl && carouselHandleVerticalScroll(section, deltaY)) return;
        scrolling(directionV);
      }
      return;
    }
    if (sectionHasSliderControl && slideHandleVerticalScroll(section, deltaY)) return;
    if (sectionHasCarouselControl && carouselHandleVerticalScroll(section, deltaY)) return;
    scrolling(directionV);
  } else {
    if (!isHorizontalLong) return;
    if (sectionHasSliderControl && slideHandleHorizontalScroll(section, deltaX)) return;
    if (sectionHasCarouselControl && carouselHandleHorizontalScroll(section, deltaX)) return;
    if (isHorizontalSection) {
      const handled = handleHorizontalScroll(section, deltaX);
      if (handled === false) goNextSection();
    }
  }
}
function touchEndHandler() {
  setState({ grabbing: false });
}
function removeBounce(e) {
  if (isLocked()) return;
  if (state.isMoving) e.preventDefault();
}
function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable === true;
}
function handleKeydown(e) {
  if (!CONFIG.enableKeyboardNav) return;
  if (isLocked()) return;
  if (state.isMoving) return;
  if (isTypingTarget(e.target)) return;
  switch (e.key) {
    case "PageDown":
    case "ArrowDown":
      e.preventDefault();
      goNextSection();
      break;
    case "PageUp":
    case "ArrowUp":
      e.preventDefault();
      goPrevSection();
      break;
    case "Home":
      e.preventDefault();
      scrollToSection(0);
      break;
    case "End":
      e.preventDefault();
      scrollToSection(state.sections.length - 1);
      break;
    default:
      break;
  }
}
function addKeyboardHandler() {
  document.addEventListener("keydown", handleKeydown, { signal: getSignal() });
}
function setHijackScrolling(value) {
  if (!value) {
    return;
  }
  addMouseWheelHandler();
  addTouchHandler();
  if (CONFIG.enableKeyboardNav) addKeyboardHandler();
}

// site/shared/scroll-system/core/virtualize.js
var OFFSCREEN_CLASS = "si-offscreen";
function windowIndices(center, radius) {
  const set = /* @__PURE__ */ new Set();
  for (let i = center - radius; i <= center + radius; i++) {
    if (i >= 0 && i < state.sections.length) set.add(i);
  }
  return set;
}
function apply(renderSet) {
  state.sections.forEach((section, i) => {
    section.classList.toggle(OFFSCREEN_CLASS, !renderSet.has(i));
  });
}
function initVirtualization() {
  if (!CONFIG.virtualizeSections) return;
  if (!state.sections || state.sections.length === 0) return;
  const radius = CONFIG.renderRadius;
  apply(windowIndices(state.activeSection, radius));
  const offStart = EventEmitter.on("onStartChangingSection", ({ newSection }) => {
    const union = windowIndices(state.activeSection, radius);
    windowIndices(newSection, radius).forEach((i) => union.add(i));
    apply(union);
  });
  const offChanged = EventEmitter.on("sectionChanged", ({ newSection }) => {
    apply(windowIndices(newSection, radius));
  });
  registerCleanup(() => {
    offStart();
    offChanged();
    state.sections.forEach((s) => s.classList.remove(OFFSCREEN_CLASS));
  });
}

// site/shared/scroll-system/core/index.js
var _booted = false;
function isElementorEditor() {
  if (typeof window === "undefined") return false;
  if (/[?&]elementor-preview=/.test(window.location.search)) return true;
  if (typeof document !== "undefined" && document.body && document.body.classList.contains("elementor-editor-active")) {
    return true;
  }
  return false;
}
function readSectionMoveTime() {
  return parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--section-move-time")
  );
}
function initParallaxScroll() {
  initHorizontalSections();
  initOverflowSections();
  initVirtualization();
  setHijackScrolling(true);
}
function setParallaxScroll() {
  if (isElementorEditor()) return;
  if (_booted) destroyScrollSystem();
  _booted = true;
  startLifecycle();
  setElements();
  const sections = Array.from(document.querySelectorAll(".section"));
  setState({
    sections,
    activeSectionEl: sections[0],
    sectionMoveTime: readSectionMoveTime()
  });
  applyReducedMotion();
  reducedMotionMedia.addEventListener(
    "change",
    () => {
      setState({ sectionMoveTime: readSectionMoveTime() });
      applyReducedMotion();
    },
    { signal: getSignal() }
  );
  initSliders();
  initCarousels();
  initCards();
  handleLoaderSection(initParallaxScroll);
}
function applyReducedMotion() {
  if (CONFIG.respectReducedMotion && prefersReducedMotion()) {
    document.body.classList.add("si-reduced-motion");
  } else {
    document.body.classList.remove("si-reduced-motion");
  }
}
function destroyScrollSystem() {
  setHijackScrolling(false);
  destroyLifecycle();
  destroyA11y();
  resetState();
  resetLocks();
  _booted = false;
}
var ScrollSystem = {
  init: setParallaxScroll,
  destroy: destroyScrollSystem,
  goNextSection,
  goPrevSection,
  scrollToSection,
  sliderArrow,
  setCarouselActive,
  lock,
  unlock,
  isLocked,
  config: CONFIG,
  get state() {
    return state;
  }
};
if (typeof window !== "undefined") {
  window.ScrollSystem = ScrollSystem;
  window.EventEmitter = EventEmitter;
}
function autoInit() {
  if (_booted) return;
  if (isElementorEditor()) return;
  if (!document.querySelector(".section")) return;
  setParallaxScroll();
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoInit, { once: true });
  } else {
    autoInit();
  }
}
var index_default = ScrollSystem;
export {
  index_default as default,
  destroyScrollSystem,
  setParallaxScroll
};