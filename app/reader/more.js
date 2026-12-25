// @ts-check
/**
 * /more: the last tab of the navigation (index.html), and the panel of the
 * classic header's person button (core/menu.js):
 *
 *   signed out   sign in with Google, GitHub or Apple (back to this page)
 *   signed in    who, the role, the workspace (with what waits there), sign out
 *   this device  one box: the offline copy, theme, interface language, usage statistics
 *   support      in the iOS and Android apps only: becoming a supporter and
 *                tips, through the store (core/support.js), and restoring
 *                what this store account bought
 *   MyOrdbok     the pages the navigation shown does not already list: under
 *                1024px grammar and support too, from 1024px (sidebar,
 *                header) about, contact, privacy, terms (app.css, data-nav)
 *
 * The offline copy: word lists arrive by themselves (app/data/offline.js);
 * the definitions are a member's to manage at /offline. A visitor sees what
 * this device keeps and, while definitions are for members, a sign-in that
 * leads to them; when an admin opens them to everyone, one button keeps
 * them all.
 */
import { counting, setCounting } from '../core/used.js';
import { h, icon } from '../core/dom.js';
import { ICONS } from '../core/icons.js';
import { member, providerLinks, redrawOnMemberChange, signOut } from '../core/member.js';
import { getTheme, setTheme } from '../core/prefs.js';
import { SUPPORTER, TIPS, buy, products, restore, storeAvailable, supportState } from '../core/support.js';
import { getAppSection } from '../core/get-app.js';
import { deleteAccount, workspaceSummary } from '../data/api.js';
import { install, installed, packsInfo, remove } from '../data/offline.js';
import { MYANMAR_OPEN, getLang, num, setLang, t, tn } from '../i18n/index.js';

/** @typedef {import('../core/member.js').Member} Member */

const DEFINITION_PACKS = ['senses-en', 'senses-my', 'related-en'];

/** "More" is the phone's tab; on a computer the window calls the page Settings (core/desktop.js). */
export function title() {
	return document.documentElement.dataset.app === 'desktop' ? t('Settings') : t('More');
}

/** @param {import('../core/routes.js').ViewContext} ctx */
export async function view(ctx) {
	const me = await member().catch(() => null);
	// Sent here to sign in (rating a meaning): back there afterwards.
	const asked = ctx.query.get('return');
	const back = asked && /^\/(?!\/)[^\\\s]*$/.test(asked) && !asked.startsWith('/api/') ? asked : '/more';
	const page = h(
		'section',
		{ class: 'page you-page' },
		h('h1', { class: 'large-title' }, title()),
		me ? account(me) : signIn(back),
		h('h2', { class: 'you-section' }, t('This device')),
		h('div', { class: 'you-group you-device' }, ...(await offlineRows(me)), themeRow(), languageRow(), statsRow()),
		...(storeAvailable() ? supportSection() : []),
		...getAppSection(),
		// The site's pages: the sidebar lists them all (1024px to 1179px), so there this is not shown (app.css).
		h('h2', { class: 'you-section you-site' }, 'MyOrdbok'),
		h(
			'nav',
			{ class: 'you-group you-links you-site', 'aria-label': 'MyOrdbok' },
			// Listed by the sidebar and the header already: shown under 1024px only (app.css).
			h('a', { href: '/grammar', 'data-in-nav': '' }, icon(ICONS.grammar, 18), h('span', null, t('Grammar')), icon(ICONS.chevron, 14)),
			link('/about', ICONS.info, t('About')),
			link('/contact', ICONS.inbox, t('Contact')),
			link('/privacy', ICONS.document, t('Privacy')),
			link('/terms', ICONS.document, t('Terms of Use')),
			h('a', { href: '/support', 'data-store-hidden': '', 'data-in-nav': '' }, icon(ICONS.like, 18), h('span', null, t('Support MyOrdbok')), icon(ICONS.chevron, 14)),
		),
		h('p', { class: 'you-copy' }, '© MyOrdbok', versionText()),
	);
	redrawOnMemberChange(page, ctx, me);
	return page;
}

/**
 * This build's version, as the changelog and the stores name it: the
 * change number is the apps' build number on Play and the App Store too
 * (shared/version.js). An app asking the beta server says so.
 */
function versionText() {
	const meta = (/** @type {string} */ name) => document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? '';
	const m = /^(\d+\.\d+\.\d+)\+(\d+)$/.exec(meta('mo-version'));
	if (!m) return '';
	const beta = /\/\/beta\./.test(meta('mo-api'));
	return h('span', { class: 'you-version' }, ' · ', t('Version {version} ({build})', { version: m[1], build: m[2] }), beta ? ` · ${t('beta server')}` : '');
}

/**
 * A row of the links list.
 * @param {string} href
 * @param {string} glyph
 * @param {string} text
 */
function link(href, glyph, text) {
	return h('a', { href }, icon(glyph, 18), h('span', null, text), icon(ICONS.chevron, 14));
}

/** @param {string} here */
function signIn(here) {
	return h(
		'div',
		{ class: 'you-head' },
		h('strong', null, t('Sign in')),
		h('p', null, t('To rate meanings, suggest corrections and keep the definitions offline. Reading never needs an account.')),
		providerLinks('you-provider', here),
	);
}

/** @param {Member} me */
function account(me) {
	const badge = h('span', { class: 'you-badge', hidden: true });
	// What waits in the workspace: for a member, answers to their own messages;
	// for editors and admins also suggestions to review and unread messages.
	workspaceSummary()
		.then((s) => {
			// An admin's own answers show in the Inbox they already count.
			const answers = s.unread === undefined ? s.answers : 0;
			const n = (s.waiting ?? 0) + (s.unread ?? 0) + answers;
			badge.textContent = num(n);
			badge.title = [s.waiting ? t('{n} waiting', { n: s.waiting }) : '', s.unread ? t('{n} unread', { n: s.unread }) : '', answers ? t('{n} new answers', { n: answers }) : ''].filter(Boolean).join(' · ');
			badge.hidden = n === 0;
		})
		.catch(() => {});
	return h(
		'div',
		{ class: 'you-head you-me' },
		h(
			'div',
			{ class: 'you-who' },
			me.avatar_url ? h('img', { src: me.avatar_url, alt: '', width: 40, height: 40, referrerpolicy: 'no-referrer' }) : h('span', { class: 'you-face' }, me.name.slice(0, 1).toUpperCase()),
			h('div', null, h('strong', null, me.name), h('span', null, me.role === 'owner' ? t('Owner') : me.role === 'admin' ? t('Administrator') : me.role === 'editor' ? t('Editor') : t('Member'))),
			// Beside the account it ends, not among the page links, where it had no room.
			signOutButton(),
		),
		h('a', { class: 'you-workspace', href: '/workspace' }, icon(ICONS.overview, 18), t('Open the workspace'), badge),
		deletion(me),
	);
}

/**
 * Deleting the account, here in the app as in the workspace: behind a
 * typed confirmation (the account's email, or DELETE), so that it is never
 * more than two taps away (the App Store asks it of every app with accounts).
 * @param {Member} me
 */
function deletion(me) {
	const expected = me.email ?? 'DELETE';
	const field = /** @type {HTMLInputElement} */ (h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-describedby': 'you-delete-help' }));
	const go = /** @type {HTMLButtonElement} */ (h('button', { type: 'submit', class: 'you-delete-go', disabled: true }, t('Delete the account')));
	const result = h('p', { class: 'you-delete-result', role: 'alert' });
	field.addEventListener('input', () => (go.disabled = field.value.trim().toLowerCase() !== expected.toLowerCase()));
	const form = h(
		'form',
		{ class: 'you-delete-form' },
		h('p', { id: 'you-delete-help' }, t('Removes the sign-ins, ratings, comments and suggestions still waiting. Suggestions already reviewed stay in the dictionary’s history as “Former member”. This cannot be undone.')),
		h('label', null, t('Type {text} to confirm', { text: expected }), field),
		go,
		result,
	);
	form.addEventListener('submit', async (ev) => {
		ev.preventDefault();
		go.disabled = true;
		try {
			await deleteAccount(field.value.trim());
			await member({ fresh: true }).catch(() => null);
			location.assign('/more');
		} catch (err) {
			go.disabled = false;
			result.textContent = err instanceof Error ? err.message : String(err);
		}
	});
	return h('details', { class: 'you-delete' }, h('summary', null, t('Delete the account')), form);
}

function signOutButton() {
	const b = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', class: 'you-signout' }, t('Sign out')));
	b.addEventListener('click', async () => {
		b.disabled = true;
		try {
			await signOut();
			location.assign('/more');
		} catch (err) {
			b.disabled = false;
			b.title = err instanceof Error ? err.message : String(err);
		}
	});
	return b;
}

/**
 * A row of choices, one pressed.
 * @param {string} label
 * @param {Array<{ value: string, text: string | Node, lang?: string, title?: string }>} choices
 * @param {string} current
 * @param {(value: string) => void} choose
 */
function choiceRow(label, choices, current, choose) {
	const buttons = choices.map((c) =>
		h('button', { type: 'button', class: 'you-choice', 'aria-pressed': String(c.value === current), lang: c.lang ?? null, title: c.title ?? null, 'data-value': c.value }, c.text),
	);
	const group = h('div', { class: 'you-choices', role: 'group', 'aria-label': label }, buttons);
	group.addEventListener('click', (e) => {
		const b = /** @type {HTMLElement} */ (e.target).closest('button');
		if (!b || b.getAttribute('aria-pressed') === 'true') return;
		buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
		choose(/** @type {string} */ (b.dataset.value));
	});
	return h('div', { class: 'you-row' }, h('span', { class: 'you-label' }, label), group);
}

/** The language choice; while Myanmar is paused, only a reviewer in Myanmar has one (app/i18n/index.js). */
function languageRow() {
	if (!MYANMAR_OPEN && getLang() !== 'my') return null;
	return choiceRow(
		t('Language'),
		[
			{ value: 'en', text: 'English', lang: 'en' },
			{ value: 'my', text: 'မြန်မာ', lang: 'my' },
		],
		getLang(),
		(v) => setLang(/** @type {'en' | 'my'} */ (v)),
	);
}

function themeRow() {
	return choiceRow(
		t('Theme'),
		[
			{ value: 'system', text: icon(ICONS.contrast, 16), title: t('As the device') },
			{ value: 'light', text: icon(ICONS.sun, 16), title: t('Light') },
			{ value: 'dark', text: icon(ICONS.moon, 16), title: t('Dark') },
		],
		getTheme(),
		(v) => setTheme(/** @type {'system' | 'light' | 'dark'} */ (v)),
	);
}

/** Usage statistics (Google Analytics), on or off. */
/** Send usage counts: plain numbers of the app's use, nothing that names the device (core/counting.js). */
function statsRow() {
	const sw = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', role: 'switch', class: 'you-switch', 'aria-checked': String(counting()), 'aria-label': t('Send usage counts') }));
	sw.addEventListener('click', () => {
		const next = sw.getAttribute('aria-checked') !== 'true';
		sw.setAttribute('aria-checked', String(next));
		setCounting(next);
	});
	return h('div', { class: 'you-row' }, h('span', { class: 'you-label' }, t('Send usage counts'), h('a', { class: 'you-hint', href: '/privacy' }, t('What is sent'))), sw);
}

/** The tips, in the order shown, with their names. */
const TIP_NAMES = /** @type {Record<string, () => string>} */ ({ tip_small: () => t('Small tip'), tip_medium: () => t('Kind tip'), tip_large: () => t('Generous tip') });

/**
 * A tip's name, and under it, once given from this device, how often (a
 * heart and the count, this tip's own) and when last: thanked, and free to
 * be given again. Kept on this device, never on the server.
 * @param {string} id
 * @param {{ count: number, last: number } | undefined} given
 */
function tipLabel(id, given) {
	if (!given?.count) return h('span', { class: 'you-label' }, TIP_NAMES[id]());
	const days = Math.floor((startOfDay(Date.now()) - startOfDay(given.last)) / 86_400_000);
	const when = days <= 0 ? t('last today') : days === 1 ? t('last yesterday') : tn('last {n} day ago', 'last {n} days ago', days);
	return h(
		'span',
		{ class: 'you-label support-label' },
		TIP_NAMES[id](),
		h('span', { class: 'you-hint support-given' }, h('span', { class: 'support-count', 'aria-label': tn('given {n} time', 'given {n} times', given.count) }, h('span', { class: 'support-heart', 'aria-hidden': 'true' }, icon(ICONS.like, 14)), h('span', { 'aria-hidden': 'true' }, num(given.count))), ` · ${when}`),
	);
}

/** @param {number} ms */
function startOfDay(ms) {
	const d = new Date(ms);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
}

/**
 * Supporting MyOrdbok, in the apps: the Supporter purchase (or the thanks
 * for it), the tips, and restoring what the store account bought. The
 * prices are the store's, in the reader's currency; until they arrive the
 * buttons wait.
 */
function supportSection() {
	const group = h('div', { class: 'you-group you-support' });
	const note = h('p', { class: 'you-note support-note', role: 'status' });
	/** @type {Map<string, HTMLButtonElement>} */
	const buttons = new Map();
	/** @param {string} id */
	const priceButton = (id) => {
		const b = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', class: 'support-price', disabled: true }, '…'));
		b.addEventListener('click', async () => {
			for (const each of buttons.values()) each.disabled = true;
			note.textContent = '';
			try {
				const state = await buy(id);
				if (state) note.textContent = id === SUPPORTER ? t('Thank you for supporting MyOrdbok.') : t('Thank you for the tip.');
				draw();
			} catch (err) {
				note.textContent = err instanceof Error ? err.message : String(err);
			} finally {
				for (const each of buttons.values()) each.disabled = !each.dataset.price;
			}
		});
		buttons.set(id, b);
		return b;
	};
	for (const id of [SUPPORTER, ...TIPS]) priceButton(id);
	const restoreButton = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', class: 'support-restore' }, t('Restore purchases')));
	restoreButton.addEventListener('click', async () => {
		restoreButton.disabled = true;
		note.textContent = t('Asking the store…');
		try {
			const state = await restore();
			note.textContent = state.supporter ? t('You are a MyOrdbok supporter. Thank you.') : t('The store has no MyOrdbok purchases for this account.');
			draw();
		} catch (err) {
			note.textContent = err instanceof Error ? err.message : String(err);
		} finally {
			restoreButton.disabled = false;
		}
	});

	const draw = () => {
		const state = supportState();
		group.replaceChildren(
			state.supporter
				? h('div', { class: 'you-row support-thanks-row' }, h('span', { class: 'you-label' }, h('span', { class: 'support-heart', 'aria-hidden': 'true' }, icon(ICONS.like, 18)), t('You support MyOrdbok')), h('span', { class: 'you-status' }, t('Thank you')))
				: h('div', { class: 'you-row' }, h('span', { class: 'you-label support-label' }, t('Become a supporter'), h('span', { class: 'you-hint' }, t('Once, for good'))), /** @type {HTMLButtonElement} */ (buttons.get(SUPPORTER))),
			...TIPS.map((id) => h('div', { class: 'you-row' }, tipLabel(id, state.given[id]), /** @type {HTMLButtonElement} */ (buttons.get(id)))),
			h('div', { class: 'you-row' }, restoreButton),
		);
	};
	draw();
	products()
		.then((found) => {
			for (const [id, b] of buttons) {
				const price = found.get(id)?.formattedPrice;
				if (!price) continue;
				b.textContent = price;
				b.dataset.price = price;
				b.disabled = false;
			}
			const missing = [...buttons.keys()].filter((id) => !found.get(id)?.formattedPrice);
			if (missing.length) note.textContent = t('The store did not give a price for: {list}.', { list: missing.join(', ') });
		})
		.catch((err) => {
			note.textContent = err instanceof Error ? err.message : String(err);
		});
	// Drawn again when the store says more (the quiet restore at launch); let go once the page is left.
	/** @param {Event} e */
	const onChange = (e) => {
		if (!group.isConnected) return document.removeEventListener('mo:support', onChange);
		draw();
		// A purchase the store reported by itself (completed outside the button's call): thanked here too.
		const last = /** @type {CustomEvent<{ last?: string | null }>} */ (e).detail?.last;
		if (last) note.textContent = last === 'supporter' ? t('Thank you for supporting MyOrdbok.') : t('Thank you for the tip.');
	};
	document.addEventListener('mo:support', onChange);
	return [
		h('h2', { class: 'you-section' }, t('Support MyOrdbok')),
		group,
		note,
		h('p', { class: 'you-foot support-foot' }, t('Everything in MyOrdbok is free and stays free. Supporting unlocks nothing: it helps keep the dictionary growing.')),
	];
}

/**
 * What this device keeps, and the way to keep more: the first rows of the
 * device's box, the button under the status.
 * @param {Member | null} me
 * @returns {Promise<Node[]>}
 */
async function offlineRows(me) {
	const have = await installed().catch(() => []);
	const words = have.some((p) => p.id.startsWith('words-'));
	const defs = have.filter((p) => DEFINITION_PACKS.includes(p.id));
	const status = defs.length ? t('Definitions kept on this device') : words ? t('Word lists kept on this device') : t('Nothing kept on this device yet');
	const row = h('div', { class: 'you-offline' }, h('div', { class: 'you-row' }, h('span', { class: 'you-label' }, icon(ICONS.download, 16), t('Offline')), h('span', { class: 'you-status' }, status)));
	if (me) {
		row.append(h('a', { class: 'you-action', href: '/offline' }, defs.length ? t('Manage the offline copy') : t('Keep the definitions offline')));
		return [row];
	}
	const info = await packsInfo().catch(() => null);
	if (!info) return [row];
	const packs = info.packs.filter((p) => DEFINITION_PACKS.includes(p.id));
	const size = packs.reduce((a, p) => a + p.bytes, 0);
	if (info.access === 'members') {
		row.append(
			h('p', { class: 'you-note' }, t('Members can keep every definition on the device, {size}, and look words up without a connection.', { size: megabytes(size) })),
			h('p', { class: 'you-note' }, t('Sign in above to download.')),
		);
		return [row];
	}
	// Open to everyone: one button keeps them all; a visitor's copy is removed the same way.
	const current = defs.length === packs.length && defs.every((d) => d.build === info.build);
	const act = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', class: 'you-action' }, current ? t('Remove the definitions') : t('Keep the definitions offline ({size})', { size: megabytes(size) })));
	const bar = /** @type {HTMLProgressElement} */ (h('progress', { max: 1, value: 0, hidden: true }));
	let sure = false;
	act.addEventListener('click', async () => {
		// Removing asks twice: a click by mistake should not cost a download.
		if (current && !sure) {
			sure = true;
			act.textContent = t('Choose again to remove');
			setTimeout(() => {
				sure = false;
				if (act.isConnected && !act.disabled) act.textContent = t('Remove the definitions');
			}, 4000);
			return;
		}
		act.disabled = true;
		try {
			if (current) {
				for (const p of packs) await remove(p.id);
			} else {
				bar.hidden = false;
				let done = 0;
				for (const p of packs) {
					await install(p, info.build, (f) => (bar.value = (done + f * p.bytes) / size));
					done += p.bytes;
				}
			}
			act.textContent = current ? t('Removed.') : t('Kept on this device.');
		} catch (err) {
			act.textContent = err instanceof Error ? err.message : String(err);
		} finally {
			bar.hidden = true;
		}
	});
	row.append(act, bar);
	return [row];
}

/** @param {number} bytes */
const megabytes = (bytes) => (bytes >= 1048576 ? t('{n} MB', { n: Math.round(bytes / 104857.6) / 10 }) : t('{n} KB', { n: Math.max(1, Math.round(bytes / 1024)) }));
