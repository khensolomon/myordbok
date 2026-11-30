// @ts-check
/**
 * /link?code=ABCD-EFGH: linking the MyOrdbok app to the account signed in
 * here (worker/routes/link.js). The app opens this page with its code in
 * the address; signed out, the member signs in first and comes back here.
 * The page names the kind of device asking, so a code sent by someone else
 * is easy to turn down.
 *
 * One card: who is signed in, the code (large, as the app shows it), the
 * device asking, and the two answers. On iOS it opens in the app's own
 * sign-in sheet (sheet=1), which the answer closes.
 */
import { getJSON, postJSON } from '#platform/http.js';
import { h, icon } from '../core/dom.js';
import { ICONS } from '../core/icons.js';
import { DEVICE_NAMES, member, providerLinks, redrawOnMemberChange } from '../core/member.js';
import { t } from '../i18n/index.js';

export function title() {
	return t('Link the app');
}

/** The icon of a kind of device. @param {string} device */
const deviceIcon = (device) => (device === 'desktop' ? ICONS.computer : device === 'android' ? ICONS.phone : ICONS.phone);

/** @param {import('../core/routes.js').ViewContext} ctx */
export async function view(ctx) {
	const given = (ctx.query.get('code') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
	const shown = given.length === 8 ? `${given.slice(0, 4)}-${given.slice(4)}` : '';
	// Opened in the iOS app's sign-in sheet (sheet=1): once answered, the
	// sheet is ended by the app's own address, and the reader is back in it.
	const inSheet = ctx.query.get('sheet') === '1';
	const back = `/link${shown ? `?code=${shown}${inSheet ? '&sheet=1' : ''}` : ''}`;
	const page = h('section', { class: 'page link' }, h('h1', { class: 'large-title' }, t('Link the app')));
	const me = await member().catch(() => null);
	redrawOnMemberChange(page, ctx, me);
	const card = h('div', { class: 'link-card' });
	page.append(card);

	if (!me) {
		card.append(
			h('div', { class: 'link-mark', 'aria-hidden': 'true' }, icon(ICONS.phone, 26)),
			h('h2', null, t('Link the app')),
			h('p', { class: 'link-lead' }, t('Sign in to link the MyOrdbok app on your phone or tablet to your account.')),
			...(shown ? [h('p', { class: 'link-code-still' }, h('span', null, t('The code the app shows')), h('b', null, shown))] : []),
			providerLinks('ws-provider', back),
		);
		return page;
	}

	const field = /** @type {HTMLInputElement} */ (
		h('input', { type: 'text', class: 'link-code-field', value: shown, maxlength: 9, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'ABCD-EFGH', 'aria-label': t('The code the app shows') })
	);
	const asking = h('div', { class: 'link-asking', role: 'status' });
	const result = h('p', { class: 'link-result', role: 'alert' });
	const approve = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', class: 'quiz-btn quiz-primary link-approve', disabled: true }, t('Link this device')));
	const deny = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', class: 'quiz-btn link-deny', disabled: true }, t('Not me: cancel')));
	/** The code checked last, ready to answer. */
	let ready = '';

	const check = async () => {
		const code = field.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
		ready = '';
		approve.disabled = deny.disabled = true;
		result.textContent = '';
		asking.replaceChildren();
		if (code.length !== 8) return;
		asking.replaceChildren(h('p', { class: 'ws-quiet' }, t('Checking the code…')));
		try {
			const ask = await getJSON(`/api/link/code/${code}`);
			ready = code;
			asking.replaceChildren(
				h('div', { class: 'link-device' },
					h('span', { class: 'link-device-icon', 'aria-hidden': 'true' }, icon(deviceIcon(ask.device), 22)),
					h('p', null, h('strong', null, t(DEVICE_NAMES[ask.device] ?? ask.device)), ' ', t('asks to use MyOrdbok as {name}.', { name: me.name })),
				),
				h('p', { class: 'ws-quiet link-warn' }, t('Link it only if it is yours and in your hand now, showing this code.')),
			);
			approve.disabled = deny.disabled = false;
		} catch (err) {
			asking.replaceChildren();
			result.textContent = err instanceof Error ? err.message : String(err);
		}
	};
	field.addEventListener('input', () => {
		// Written as the app shows it: four, a dash, four.
		const raw = field.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
		field.value = raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
		if (raw.length === 8) check();
		else {
			ready = '';
			approve.disabled = deny.disabled = true;
			asking.replaceChildren();
		}
	});

	/** @param {boolean} yes */
	const answer = async (yes) => {
		if (!ready) return;
		approve.disabled = deny.disabled = field.disabled = true;
		try {
			await postJSON(`/api/link/code/${ready}`, { approve: yes });
			if (inSheet) {
				location.assign(`myordbok://linked?approved=${yes ? 1 : 0}`);
				return;
			}
			card.replaceChildren(
				h('div', { class: `link-mark${yes ? ' is-done' : ''}`, 'aria-hidden': 'true' }, icon(yes ? ICONS.check : ICONS.close, 26)),
				h('h2', null, yes ? t('Linked') : t('Cancelled')),
				h('p', { class: 'link-lead' }, yes ? t('Go back to the app: it is signed in as {name}.', { name: me.name }) : t('The device was not linked.')),
				h('p', { class: 'ws-quiet' }, t('Linked devices are listed on your account page, where each can be removed.'), ' ', h('a', { href: '/workspace?s=account' }, t('Account'))),
			);
		} catch (err) {
			field.disabled = false;
			result.textContent = err instanceof Error ? err.message : String(err);
		}
	};
	approve.addEventListener('click', () => answer(true));
	deny.addEventListener('click', () => answer(false));

	card.append(
		h('p', { class: 'link-who' }, face(me), h('span', null, t('Signed in as {name}.', { name: me.name }))),
		h('h2', null, t('Link the app')),
		h('label', { class: 'link-code' }, h('span', null, t('The code the app shows')), field),
		asking,
		h('div', { class: 'link-actions' }, approve, deny),
		result,
	);
	if (shown) check();
	return page;
}

/** The member's picture, or the first letter of the name. @param {import('../core/member.js').Member} m */
function face(m) {
	const slot = h('span', { class: 'you-face-slot', 'aria-hidden': 'true' });
	const initial = () => slot.replaceChildren(h('span', { class: 'you-initial' }, m.name.slice(0, 1).toUpperCase()));
	if (m.avatar_url) {
		const img = /** @type {HTMLImageElement} */ (h('img', { alt: '', referrerpolicy: 'no-referrer', src: m.avatar_url }));
		img.addEventListener('error', initial, { once: true });
		slot.append(img);
	} else initial();
	return slot;
}
