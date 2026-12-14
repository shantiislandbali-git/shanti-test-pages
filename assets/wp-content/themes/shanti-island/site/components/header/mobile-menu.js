/**
 * Mobile menu.
 *
 * Toggles the mobile header menu (hamburger trigger <-> slide-down panel), and
 * when a "pick a course" button is tapped, jumps to the courses section and
 * closes the menu. Self-guards: no-ops when there's no `.si-header-mobile`.
 *
 * Migrated from the header template's "JS - Mobile Menu" Elementor block.
 *
 * @namespace window.ShantiSiteMobileMenu
 */
(function () {
	'use strict';

	function init() {
		const header = document.querySelector('.si-header-mobile');
		if (!header) {
			return;
		}

		const menuTrigger = header.querySelector('.menu-trigger');
		const menuMobile = header.querySelector('.si-menu-mobile');

		menuTrigger?.addEventListener('click', function () {
			menuTrigger.classList.toggle('active');
			menuMobile?.classList.toggle('active');
		});

		document.querySelectorAll('.si-pickcourse-button').forEach(function (button) {
			button.addEventListener('click', function () {
				ScrollSystem.scrollToSection(1);
				menuTrigger?.classList.remove('active');
				menuMobile?.classList.remove('active');
			});
		});
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiSiteMobileMenu = { init: init };
})();