/**
 * Attribution capture — URL parameters and referral context into cookies.
 *
 * On DOM ready: sweeps marketing params (utm_*, gclid, fbclid, ttclid) into
 * cookies, mints a persistent visitor_id, records landing page / referrer /
 * user agent, and derives the Facebook `fbc` / `fbp` cookies. All reads/writes
 * go through ShantiCookies.
 *
 * landing_page and referrer are passed through stripSensitiveParams() first, so
 * a password-reset link a visitor lands on or arrives from never enters tracking
 * cookies, order meta, or the CRM payload.
 *
 * @namespace window.ShantiAnalyticsAttribution
 */
(function () {
	'use strict';

	const TTL_TRACKING_DAYS = 90;
	const TTL_VISITOR_DAYS = 365;
	const TTL_UA_DAYS = 7;

	const TRACKING_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'msclkid'];

	/* Every cookie this layer owns, with the lifetime to restore it on. Passed to
	   ShantiCookies.migrateScope() so a browser still holding host-only copies
	   from before the domain attribute existed is reconciled once. */
	const OWNED_COOKIE_TTLS = {
		utm_source: TTL_TRACKING_DAYS,
		utm_medium: TTL_TRACKING_DAYS,
		utm_campaign: TTL_TRACKING_DAYS,
		utm_term: TTL_TRACKING_DAYS,
		utm_content: TTL_TRACKING_DAYS,
		gclid: TTL_TRACKING_DAYS,
		gbraid: TTL_TRACKING_DAYS,
		wbraid: TTL_TRACKING_DAYS,
		fbclid: TTL_TRACKING_DAYS,
		ttclid: TTL_TRACKING_DAYS,
		msclkid: TTL_TRACKING_DAYS,
		fbc: TTL_TRACKING_DAYS,
		fbp: TTL_TRACKING_DAYS,
		ga_client_id: TTL_TRACKING_DAYS,
		visitor_id: TTL_VISITOR_DAYS,
		landing_page: TTL_TRACKING_DAYS,
		referrer: TTL_TRACKING_DAYS,
		user_agent: TTL_UA_DAYS
	};
	const VISITOR_PARAMS = ['visitor_id'];
	const CONTEXT_PARAMS = ['landing_page', 'referrer'];

	/**
	 * UUID v4. Prefers crypto.randomUUID (HTTPS + modern browsers); falls back to
	 * crypto.getRandomValues, then Math.random. Without this guard, a missing
	 * crypto.randomUUID (older Safari / non-secure context) throws and aborts the
	 * rest of init() — so fbc/fbp would silently never run.
	 */
	function uuidv4() {
		try {
			if (window.crypto && typeof window.crypto.randomUUID === 'function') {
				return window.crypto.randomUUID();
			}
			if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
				const b = new Uint8Array(16);
				window.crypto.getRandomValues(b);
				b[6] = (b[6] & 0x0f) | 0x40;
				b[8] = (b[8] & 0x3f) | 0x80;
				const h = [];
				for (let i = 0; i < 16; i++) {
					h.push((b[i] + 0x100).toString(16).slice(1));
				}
				return h[0] + h[1] + h[2] + h[3] + '-' + h[4] + h[5] + '-' + h[6] + h[7] + '-' + h[8] + h[9] + '-' + h[10] + h[11] + h[12] + h[13] + h[14] + h[15];
			}
		} catch (e) {}
		return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
			const r = (Math.random() * 16) | 0;
			const v = c === 'x' ? r : (r & 0x3) | 0x8;
			return v.toString(16);
		});
	}

	/**
	 * Remove credential-shaped query parameters from a URL before it is stored as
	 * landing_page / referrer. A visitor who lands on — or arrives from — a
	 * WordPress password-reset link carries its one-time `key` + `login` in the
	 * URL; without this they would be written to tracking cookies, order meta, and
	 * the CRM payload. Strips reset keys, logins, tokens, secrets, and nonces;
	 * marketing params (utm_*, gclid, …) are left untouched. Returns the URL
	 * unchanged when it carries nothing sensitive.
	 *
	 * @param {string} rawUrl
	 * @returns {string}
	 */
	function stripSensitiveParams(rawUrl) {
		if (!rawUrl) {
			return rawUrl;
		}
		try {
			const u = new URL(rawUrl, window.location.origin);
			const drop = /^(key|login|token|secret|password|passwd|pass|pwd|nonce|_wpnonce|auth|access_token|api[_-]?key)$/i;
			const remove = [];
			u.searchParams.forEach(function (value, name) {
				if (drop.test(name)) {
					remove.push(name);
				}
			});
			if (remove.length === 0) {
				return rawUrl;
			}
			remove.forEach(function (name) {
				u.searchParams.delete(name);
			});
			return u.toString();
		} catch (e) {
			return rawUrl;
		}
	}

	/**
	 * Repair an fbc value written by an earlier version of this script.
	 *
	 * Meta's format is fb.<subdomainIndex>.<creationTime>.<fbclid>, with
	 * creationTime in MILLISECONDS. Earlier versions wrote seconds, and the
	 * variant in the tracking document omitted the subdomain index entirely.
	 * Both are corrected here rather than overwritten, so the timestamp stays at
	 * the time of the click instead of being reset to now.
	 *
	 * @param {string|null} value
	 * @returns {string|null} The corrected value, or null when there is nothing
	 *                        to repair — absent, already valid, or unrecognisable.
	 */
	function repairFbc(value) {
		if (!value) {
			return null;
		}

		const parts = String(value).split('.');
		if (parts[0] !== 'fb') {
			return null;
		}

		let index;
		let time;
		let fbclid;

		if (parts.length >= 4) {
			index = parts[1];
			time = parts[2];
			fbclid = parts.slice(3).join('.');
		} else if (parts.length === 3) {
			// fb.<creationTime>.<fbclid> — written without a subdomain index.
			index = '1';
			time = parts[1];
			fbclid = parts.slice(2).join('.');
		} else {
			return null;
		}

		if (!/^\d+$/.test(index) || !/^\d+$/.test(time) || !fbclid) {
			return null;
		}

		// 10 digits is a second-precision timestamp; 13 is already milliseconds.
		if (time.length === 10) {
			time += '000';
		} else if (time.length !== 13) {
			return null;
		}

		const corrected = 'fb.' + index + '.' + time + '.' + fbclid;
		return corrected === value ? null : corrected;
	}

	function init() {
		const c = window.ShantiCookies;
		if (!c) {
			return;
		}

		// Before anything reads a cookie: move this browser's host-only leftovers
		// onto the shared domain, so a name does not resolve as ambiguous for the
		// rest of its lifetime. No-ops after the first run.
		c.migrateScope(OWNED_COOKIE_TTLS);

		const urlParams = new URLSearchParams(window.location.search);

		TRACKING_PARAMS.forEach(function (param) {
			if (!urlParams.has(param)) {
				return;
			}
			c.set(param, c.getParam(param), TTL_TRACKING_DAYS);
		});

		VISITOR_PARAMS.forEach(function (param) {
			if (c.get(param)) {
				return;
			}
			c.set(param, uuidv4(), TTL_VISITOR_DAYS, true);
		});

		CONTEXT_PARAMS.forEach(function (param) {
			if (param === 'landing_page') {
				c.set(param, stripSensitiveParams(window.location.href), TTL_TRACKING_DAYS, true);
			} else if (document.referrer) {
				c.set('referrer', stripSensitiveParams(document.referrer), TTL_TRACKING_DAYS, true);
			}
		});

		c.set('user_agent', navigator.userAgent, TTL_UA_DAYS);

		// fbc: prefer the real cookie the Meta Pixel sets (_fbc). Otherwise repair
		// a value an earlier version wrote, and synthesize from fbclid only when
		// there is no value at all. Meta's canonical format is
		// fb.<subdomainIndex>.<creationTime>.<fbclid> with creationTime in
		// milliseconds; index 1 is correct for the registrable domain (the cookie
		// is scoped to shantiisland.com).
		//
		// A well-formed value is left untouched. Rewriting it on every page load
		// moved creationTime forward until it no longer described the click.
		const pixelFbc = c.get('_fbc');
		if (pixelFbc) {
			c.set('fbc', pixelFbc, TTL_TRACKING_DAYS);
		} else {
			const currentFbc = c.get('fbc');
			const repairedFbc = repairFbc(currentFbc);

			if (repairedFbc) {
				c.set('fbc', repairedFbc, TTL_TRACKING_DAYS);
			} else if (!currentFbc) {
				const fbclid = c.getParam('fbclid') || c.get('fbclid');
				if (fbclid) {
					c.set('fbc', 'fb.1.' + Date.now() + '.' + fbclid, TTL_TRACKING_DAYS);
				}
			}
		}

		const fbp = c.get('_fbp');
		if (fbp) {
			c.set('fbp', fbp, TTL_TRACKING_DAYS);
		}
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiAnalyticsAttribution = { init: init };
})();