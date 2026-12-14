/**
 * Cookie helpers — shared by the analytics capture scripts.
 *
 * Exposes window.ShantiCookies: a small read/write API over document.cookie used
 * by attribution.js (URL params -> cookies) and ga-client-id.js (GA client id ->
 * cookie + checkout field). Consolidates the two duplicate helper sets that lived
 * in the Elementor "Cookies F" and "GA to Cookie" blocks, and corrects the
 * `SameSite` attribute — the original write helper had a `SamSite` typo, so the
 * flag was silently dropped by the browser.
 *
 * @namespace window.ShantiCookies
 */
(function () {
	'use strict';

	// Bumping SCOPE_VERSION re-runs migrateScope() once for every browser.
	const SCOPE_MARKER = 'shanti_cookie_scope';
	const SCOPE_VERSION = '3';
	const SCOPE_MARKER_DAYS = 365;

	function getParam(param) {
		return new URLSearchParams(window.location.search).get(param);
	}

	/**
	 * Every distinct value the browser lists under this name.
	 *
	 * A name can carry two cookies at once: a host-only one written before this
	 * helper set a domain attribute, plus the domain-scoped one written since.
	 * document.cookie shows both and gives no way to tell which scope each came
	 * from, so the count of distinct values is all there is to work with.
	 *
	 * @param {string} key
	 * @returns {string[]}
	 */
	function values(key) {
		const prefix = key + '=';
		const found = [];

		document.cookie.split(/;\s*/).forEach(function (pair) {
			if (pair.indexOf(prefix) !== 0) {
				return;
			}
			let value = pair.slice(prefix.length);
			try {
				value = decodeURIComponent(value);
			} catch (e) {}
			if (found.indexOf(value) === -1) {
				found.push(value);
			}
		});

		return found;
	}

	/**
	 * Whether the name is present at any scope.
	 *
	 * @param {string} key
	 * @returns {boolean}
	 */
	function has(key) {
		return values(key).length > 0;
	}

	/**
	 * The value, or null when the name is absent or carries conflicting values.
	 *
	 * A regex match returns whichever copy the browser happens to list first,
	 * which on a name carrying both scopes is arbitrary. Returning null instead
	 * means a caller reading an ambiguous name gets nothing rather than silently
	 * getting the stale copy.
	 *
	 * @param {string} key
	 * @returns {string|null}
	 */
	function get(key) {
		const found = values(key);
		return found.length === 1 ? found[0] : null;
	}

	/**
	 * ';Secure' on HTTPS, empty otherwise so local development over plain HTTP
	 * still gets its cookies.
	 *
	 * @returns {string}
	 */
	function secure() {
		return 'https:' === window.location.protocol ? ';Secure' : '';
	}

	/**
	 * Write a cookie.
	 *
	 * @param {string} key
	 * @param {string} value
	 * @param {number} days            Lifetime in days.
	 * @param {boolean} [once=false]   When true, skip if a cookie by this key already exists.
	 */
	/**
	 * The registrable domain to scope cookies to, as a ';domain=' fragment.
	 *
	 * Attribution is captured on the marketing site and read again on the LMS
	 * host, so a host-only cookie would be lost at the boundary and every
	 * cross-host purchase would attribute to direct. Derived from the current
	 * hostname rather than hard-coded, so staging hosts and any future domain
	 * keep working.
	 *
	 * Returns '' (host-only, the browser default) for a single-label host,
	 * for an IP address, and for localhost — none of which may carry a Domain
	 * attribute. Public two-part suffixes (co.uk, com.au, com.br) are handled
	 * so the cookie is not written to a suffix the browser would reject.
	 *
	 * @returns {string} e.g. ';domain=.shantiisland.com', or '' when host-only.
	 */
	function cookieDomain() {
		const host = String(window.location.hostname || '').toLowerCase();

		if (!host || host === 'localhost' || /^[0-9.]+$/.test(host) || host.indexOf(':') !== -1) {
			return '';
		}

		const parts = host.split('.');
		if (parts.length < 2) {
			return '';
		}

		// Second-level public suffixes: keep three labels (foo.co.uk -> .foo.co.uk).
		const SECOND_LEVEL = ['co', 'com', 'net', 'org', 'gov', 'edu', 'ac'];
		let keep = 2;
		if (parts.length > 2 && SECOND_LEVEL.indexOf(parts[parts.length - 2]) !== -1
			&& parts[parts.length - 1].length === 2) {
			keep = 3;
		}
		if (parts.length < keep) {
			return '';
		}

		return ';domain=.' + parts.slice(-keep).join('.');
	}

	function set(key, value, days, once) {
		// has() rather than a substring test on document.cookie: 'fbc=' occurs
		// inside '_fbc=', so the substring form reported a cookie as already
		// present when only a differently-named one was.
		if (once && has(key)) {
			return;
		}
		if (value == null || String(value).trim() === '') {
			return;
		}

		const domain = cookieDomain();

		// Drop a host-only copy of this name before writing. The value about to
		// be written is definitive, so removing the narrower duplicate loses
		// nothing and stops the name reading as ambiguous afterwards.
		if (domain) {
			document.cookie = key + '=;path=/;expires=Thu, 01 Jan 1970 00:00:00 GMT;SameSite=Lax';
		}

		const d = new Date();
		d.setTime(d.getTime() + (days * 24 * 60 * 60 * 1000));
		document.cookie = key + '=' + encodeURIComponent(String(value)) +
			';expires=' + d.toUTCString() + ';path=/' + domain + ';SameSite=Lax' + secure();
	}

	/**
	 * One-time move of this browser's tracking cookies onto the shared domain.
	 *
	 * Cookies written before the domain attribute existed are host-only, so a
	 * visitor carries one set on the marketing site and a different set on the
	 * LMS. Once the writers are domain-scoped those leftovers sit beside the new
	 * cookies for the rest of their lifetime and make every affected name read
	 * as ambiguous.
	 *
	 * A name still carrying exactly one value is rewritten on the shared domain,
	 * which also removes the host-only copy. A name already carrying two values
	 * is left alone: which of them is the domain-scoped one cannot be determined
	 * from document.cookie, and picking wrongly would discard the live value.
	 *
	 * Guarded by a marker cookie so it runs once per browser. Rewriting resets a
	 * cookie's expiry, and the first-touch names (landing_page, referrer) must
	 * not have their window pushed forward on every page load.
	 *
	 * @param {Object} ttls  Cookie name -> lifetime in days.
	 * @returns {void}
	 */
	function migrateScope(ttls) {
		if (!cookieDomain() || get(SCOPE_MARKER) === SCOPE_VERSION) {
			return;
		}

		Object.keys(ttls).forEach(function (key) {
			let found = values(key);

			// Two values means a host-only cookie sitting beside the domain-scoped
			// one. Which is which cannot be read off document.cookie, but it does
			// not need to be: an expiry written without a Domain attribute can only
			// match the host-only cookie, so removing it leaves the shared-domain
			// value by elimination. Anything still ambiguous afterwards was not a
			// host-only duplicate and is left untouched.
			if (found.length > 1) {
				document.cookie = key + '=;path=/;expires=Thu, 01 Jan 1970 00:00:00 GMT;SameSite=Lax';
				found = values(key);
			}

			if (found.length === 1) {
				set(key, found[0], ttls[key]);
			}
		});

		// Written host-only, deliberately, and not through set(). The leftovers this
		// clears are host-only themselves, so a browser carries a separate set on
		// each host and each host has to migrate its own. A domain-scoped marker
		// would be visible to both, and whichever site ran first would suppress the
		// other's migration and leave its leftovers in place for good.
		const d = new Date();
		d.setTime(d.getTime() + (SCOPE_MARKER_DAYS * 24 * 60 * 60 * 1000));
		document.cookie = SCOPE_MARKER + '=' + SCOPE_VERSION +
			';expires=' + d.toUTCString() + ';path=/;SameSite=Lax' + secure();
	}

	/**
	 * Delete a cookie.
	 *
	 * Cleared at BOTH scopes: a host-only expiry cannot remove a domain-scoped
	 * cookie (the browser treats them as different cookies), and cookies written
	 * before the domain attribute existed are still host-only.
	 */
	function del(key) {
		document.cookie = key + '=;path=/;expires=Thu, 01 Jan 1970 00:00:00 GMT;SameSite=Lax';

		const domain = cookieDomain();
		if (domain) {
			document.cookie = key + '=;path=/' + domain +
				';expires=Thu, 01 Jan 1970 00:00:00 GMT;SameSite=Lax';
		}
	}

	window.ShantiCookies = {
		getParam: getParam,
		get: get,
		values: values,
		has: has,
		set: set,
		del: del,
		migrateScope: migrateScope
	};
})();