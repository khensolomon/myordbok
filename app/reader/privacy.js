// @ts-check
/**
 * Privacy policy: the text is shared/privacy.js, which the server also
 * writes as HTML for /privacy (worker/routes/page.js); here it is drawn
 * with the usage-counts switch in its place.
 */
import { INTRO, SECTIONS, TITLE, UPDATED } from '#shared/privacy.js';
import { englishOnly, t } from '../i18n/index.js';
import { CHOICE_EVENT, counting, setCounting } from '../core/used.js';
import { h } from '../core/dom.js';

export function title() {
	return t('Privacy Policy');
}

/** @param {import('#shared/privacy.js').Inline[]} inline */
const inline = (inline) =>
	inline.map((i) =>
		typeof i === 'string' ? i : h('a', i.external ? { href: i.href, rel: 'noopener', target: '_blank' } : { href: i.href }, i.text),
	);

/** The switch: Send usage counts, on until turned off on this device. */
function choiceControl() {
	const status = h('span', { class: 'ws-quiet', 'aria-live': 'polite' });
	const sw = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', role: 'switch', class: 'you-switch', 'aria-label': 'Send usage counts' }));
	const render = () => {
		sw.setAttribute('aria-checked', String(counting()));
		status.textContent = counting() ? 'On: this device sends its counts.' : 'Off: this device sends nothing, and keeps nothing to send.';
	};
	render();
	window.addEventListener(CHOICE_EVENT, render);
	sw.addEventListener('click', () => setCounting(!counting()));
	return h('div', { class: 'choice you-row' }, h('span', { class: 'you-label' }, 'Send usage counts', status), sw);
}

/** @param {import('#shared/privacy.js').Block} b */
function block(b) {
	if ('p' in b) return h('p', null, ...inline(b.p));
	if ('ul' in b) return h('ul', null, b.ul.map((li) => h('li', null, ...inline(li))));
	return choiceControl();
}

export function view() {
	return h(
		'article',
		{ class: 'page prose', lang: 'en' },
		englishOnly(),
		h('h1', null, TITLE),
		h('p', { class: 'notice' }, `Updated ${UPDATED}`),
		h('p', null, ...inline(INTRO)),
		SECTIONS.map((s) => h('section', null, h('h2', null, s.heading), ...s.blocks.map(block))),
	);
}
