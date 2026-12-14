/**
 * Shanti — GA4 ecommerce events (client side).
 *
 * Pushes GA4 ecommerce events to the GTM dataLayer. This file currently handles
 * add_to_cart on the product/pricing page (the Full Payment / Deposit buy links);
 * the checkout-page events (begin_checkout, add_payment_info) are wired with the
 * order-first flow.
 *
 * Reads product fields from window.ShantiProducts (localised server-side from the
 * same resolver that feeds order meta + the webhook), so values are consistent
 * across add_to_cart, the order, and the webhook.
 */
(function () {
	'use strict';

	function products() {
		return window.ShantiProducts || {};
	}

	function pushAddToCart(p) {
		window.dataLayer = window.dataLayer || [];
		// Clear any previous ecommerce object so GA4 doesn't merge item arrays.
		window.dataLayer.push({ ecommerce: null });
		window.dataLayer.push({
			event: 'add_to_cart',
			ecommerce: {
				currency: p.currency,
				value: p.price,
				items: [{
					item_id: p.item_id,
					item_name: p.item_name,
					item_category: p.item_category,
					item_variant: p.item_variant,
					price: p.price,
					quantity: 1
				}]
			},
			duration: p.duration,
			room_type: p.room_type,
			payment_type: p.payment_type
		});
	}

	function onClick(e) {
		const link = e.target.closest('a[href*="add-to-cart="]');
		if (!link) {
			return;
		}

		let id = null;
		try {
			id = new URL(link.href, window.location.origin).searchParams.get('add-to-cart');
		} catch (err) {
			return;
		}
		if (!id) {
			return;
		}

		const product = products()[id];
		if (!product) {
			return; // unknown product — let the link navigate normally, don't block
		}

		e.preventDefault();

		// Navigate once, whether GTM's callback fires or the timeout does first.
		let navigated = false;
		const go = function () {
			if (navigated) {
				return;
			}
			navigated = true;
			window.location.href = link.href;
		};

		pushAddToCart(product);
		window.dataLayer.push({ event: 'shanti_navigate', eventCallback: go, eventTimeout: 1200 });
		setTimeout(go, 1200); // safety net if no GTM tag acknowledges the push
	}

	document.addEventListener('click', onClick);
})();