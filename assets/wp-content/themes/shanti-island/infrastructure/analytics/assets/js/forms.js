/**
 * Form tracking for `.si-form` marketing forms. Two parts:
 *
 *   - stampDataAttrs (DOM ready) writes the data-* attributes GTM reads. On every
 *     field (`form_fields[<key>]`): `data-field-name` (the field key), a constant
 *     `data-element-name="form_field"`, and the form-level `data-content-id` /
 *     `data-content-name` relayed from the `.si-form` wrapper. On the submit button
 *     (`.elementor-button`): `data-element-name="form_submit"` plus the same content
 *     id/name. The inner <form> also carries the form-level element/content
 *     attributes the submit handler reads.
 *   - bindSubmit pushes `form_submit_success` to the dataLayer on Elementor's
 *     `submit_success`, with page / section / content context, a constant
 *     `element_name:"form_submit"`, and the submit button's text as `element_text`.
 *
 * Values are authored in Elementor: the field key is the field's ID;
 * `data-content-id` / `data-content-name` on the `.si-form`; `data-section-name` /
 * `data-section-index` on the section GTM resolves via the closest ancestor.
 *
 * @namespace window.ShantiAnalyticsForms
 */
(function () {
	'use strict';

	function stampDataAttrs() {
		document.querySelectorAll('.si-form').forEach(function (wrapper) {
			const elementName = wrapper.dataset.elementName;
			const contentId = wrapper.dataset.contentId;
			const contentName = wrapper.dataset.contentName;

			const formElement = wrapper.querySelector('form');
			if (!formElement) {
				return;
			}

			// Inner <form>: the element/content context the submit handler reads.
			if (elementName) {
				formElement.setAttribute('data-element-name', elementName);
			}
			if (contentId) {
				formElement.setAttribute('data-content-id', contentId);
			}
			if (contentName) {
				formElement.setAttribute('data-content-name', contentName);
			}

			// Each field: field_name from the Elementor field key, a constant
			// element_name so GTM's field trigger can select it, and the form-level
			// content id/name relayed down so GTM can read them off the field itself.
			formElement.querySelectorAll('[name^="form_fields["]').forEach(function (field) {
				const match = /^form_fields\[([^\]]+)\]/.exec(field.getAttribute('name') || '');
				if (match) {
					field.setAttribute('data-field-name', match[1]);
				}
				field.setAttribute('data-element-name', 'form_field');
				if (contentId) {
					field.setAttribute('data-content-id', contentId);
				}
				if (contentName) {
					field.setAttribute('data-content-name', contentName);
				}
			});

			// Submit button: same content context, tagged as the submit element so
			// GTM's form_submit trigger can read it off the click.
			const submitButton = formElement.querySelector('.elementor-button');
			if (submitButton) {
				submitButton.setAttribute('data-element-name', 'form_submit');
				if (contentId) {
					submitButton.setAttribute('data-content-id', contentId);
				}
				if (contentName) {
					submitButton.setAttribute('data-content-name', contentName);
				}
			}
		});
	}

	function bindSubmit() {
		if (typeof jQuery === 'undefined') {
			return;
		}
		jQuery(document).on('submit_success', function (event) {
			window.dataLayer = window.dataLayer || [];

			const main = document.querySelector('.main');
			const formElement = event.target;
			const parentSection = formElement.closest('[data-section-name]');

			const submitButton = formElement.querySelector('.elementor-button');
			const buttonTextEl = submitButton ? submitButton.querySelector('.elementor-button-text') : null;
			const elementText = buttonTextEl
				? buttonTextEl.textContent.trim()
				: (submitButton ? submitButton.textContent.trim() : undefined);

			window.dataLayer.push({
				event: 'form_submit_success',
				page_type: main?.dataset.pageType,
				page_name: main?.dataset.pageName,
				section_name: parentSection?.dataset.sectionName,
				section_index: parentSection?.dataset.sectionIndex ? Number(parentSection.dataset.sectionIndex) : undefined,
				element_name: 'form_submit',
				element_text: elementText,
				content_id: formElement.dataset.contentId,
				content_name: formElement.dataset.contentName
			});
		});
	}

	function init() {
		stampDataAttrs();
		bindSubmit();
	}

	if (document.readyState !== 'loading') {
		init();
	} else {
		document.addEventListener('DOMContentLoaded', init);
	}

	window.ShantiAnalyticsForms = { init: init };
})();