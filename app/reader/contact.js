// @ts-check
/**
 * /contact, on the stage (reader/stage.js): feedback, questions, problems
 * and words to add, sent to the Inbox in the workspace
 * (worker/routes/messages.js); ideas and bugs pointed to GitHub, where
 * they are followed in the open. MyOrdbok has no email address; a reply
 * goes to the address left here, if any.
 *
 * The capsule holds the five kinds as captioned icons. With none chosen
 * the card asks "What is it about?" and lists them with a line each; once
 * chosen, the card is the form (or, for GitHub, the note), with "change"
 * beside its title. The tray holds the other ways: the Inbox, and adding a
 * meaning straight into an entry.
 *
 *   ?kind=word&word=selfie   opens as "a word to add", with the word written in
 *   ?from=/definition?q=…    the page the message is about
 *
 * The form has a field people never see; anything that fills it is taken
 * for a script and the message is not kept.
 */
import { h, icon } from '../core/dom.js';
import { ICONS } from '../core/icons.js';
import { member } from '../core/member.js';
import { REPOSITORY } from '../core/config.js';
import { noZawgyi } from '../core/zawgyi.js';
import { sendMessage, siteSwitches } from '../data/api.js';
import { getLang, mark, t } from '../i18n/index.js';
import { noteCard, stage } from './stage.js';

/**
 * The kinds: what is sent (the first four, as the Worker knows them), and
 * GitHub for what is better public.
 * @type {ReadonlyArray<{ id: 'feedback' | 'question' | 'problem' | 'word' | 'github', icon: string, label: string, caption: string, line: string, lead: string }>}
 */
const KINDS = [
	{ id: 'feedback', icon: ICONS.comment, label: mark('Feedback'), caption: mark('Feedback'), line: mark('What works, what does not, what you wish it did'), lead: mark('What works, what does not, what you wish the dictionary did.') },
	{ id: 'question', icon: ICONS.question, label: mark('A question'), caption: mark('Question'), line: mark('About a word, the site or the apps'), lead: mark('About a word, the site or the apps. Answers come from the people who run MyOrdbok.') },
	{ id: 'problem', icon: ICONS.warning, label: mark('A problem with the site'), caption: mark('Problem'), line: mark('Something broken or wrong'), lead: mark('Something broken or wrong. Say what you did and what happened; the page it was on helps.') },
	{ id: 'word', icon: ICONS.plus, label: mark('A word to add'), caption: mark('Word'), line: mark('A word the dictionary lacks'), lead: mark('A word the dictionary lacks, or a meaning it misses. A Myanmar word needs its pronunciation too.') },
	{ id: 'github', icon: ICONS.github, label: mark('An idea or a bug, in the open'), caption: mark('Idea · bug'), line: mark('As an issue on GitHub, where anyone can follow it'), lead: mark('MyOrdbok is developed in the open. A feature request, an idea or a bug report is best opened as an issue on GitHub, where anyone can follow it, add to it and see what becomes of it.') },
];
/** @typedef {typeof KINDS[number]['id']} Kind */

export function title() {
	return t('Contact');
}

/** @param {import('../core/routes.js').ViewContext} ctx */
export async function view(ctx) {
	const page = h('section', { class: 'page contact' }, h('h1', { class: 'large-title' }, t('Contact')));
	const asked = ctx.query.get('kind');
	/** @type {Kind | null} */
	let kind = KINDS.some((k) => k.id === asked) ? /** @type {Kind} */ (asked) : null;
	const word = ctx.query.get('word')?.trim().slice(0, 100) ?? '';
	const from = ctx.query.get('from');
	let about = from && from.startsWith('/') && !from.startsWith('//') ? from.slice(0, 300) : '';
	// Closed in Settings: the note instead of the form (the Worker refuses messages either way).
	const site = await siteSwitches().catch(() => null);
	const closed = Boolean(site && !site.contact);

	const st = stage({ page: 'contact', ctx, onChoose: () => {} });
	page.append(st.root);
	st.setWays([
		{ href: '/workspace?s=inbox', title: t('Your Inbox'), note: t('Answers to what you sent, on this site') },
		{ href: '/definition', title: t('Add a missing meaning'), note: t('Straight into the entry, for review') },
	]);

	/** The address follows the kind, so Back and a reload keep it. @param {Kind | null} k */
	const setKind = (k) => {
		kind = k;
		const url = new URL(location.href);
		if (k) url.searchParams.set('kind', k);
		else url.searchParams.delete('kind');
		history.replaceState(history.state, '', url.pathname + url.search);
		st.setPalette(tools());
		show();
	};
	const tools = () =>
		KINDS.map((k, i) => ({ id: k.id, icon: k.icon, label: t(k.label), caption: t(k.caption), pressed: kind === k.id, filter: i < 4, press: () => setKind(k.id) }));

	/** The card: the question, the note, or the form. */
	const show = () => {
		const chosen = KINDS.find((k) => k.id === kind);
		if (!chosen) return st.card.replaceChildren(ask());
		const head = h('header', { class: 'stage-card-head contact-head' }, h('p', { class: 'stage-pos' }, t('Contact')), h('h2', null, t(chosen.label), ' ', button(t('change'), 'contact-change', () => setKind(null))), h('p', { class: 'contact-lead' }, t(chosen.lead)));
		if (chosen.id === 'github') {
			return st.card.replaceChildren(
				head,
				h('div', { class: 'stage-buttons' }, h('a', { class: 'quiz-btn quiz-primary', href: `${REPOSITORY}/issues`, target: '_blank', rel: 'noopener' }, t('Open the issues on GitHub'), ' ↗'), h('span', { class: 'ws-quiet' }, t('A GitHub account is needed to write there.'))),
				h('p', { class: 'contact-small' }, t('The other kinds are for anything else, and for what should not be public.')),
			);
		}
		if (closed) return st.card.replaceChildren(head, h('p', { class: 'notice' }, t('The contact form is closed for now. Please try again later.')));
		st.card.replaceChildren(head, form(chosen.id));
		/** @type {HTMLElement | null} */ (st.card.querySelector('textarea'))?.focus({ preventScroll: true });
	};

	/** "What is it about?": the kinds as rows, a line each. */
	const ask = () =>
		h(
			'div',
			{ class: 'contact-ask' },
			h('p', { class: 'stage-pos' }, t('Contact')),
			h('h2', null, t('What is it about?')),
			h('p', { class: 'contact-lead' }, t('Pick one; the message goes to the people who run MyOrdbok.')),
			h(
				'ul',
				{ class: 'contact-kinds' },
				...KINDS.map((k) => {
					const b = h('button', { type: 'button' }, icon(k.icon, 20), h('span', null, h('b', null, t(k.label)), h('small', null, t(k.line))), icon(ICONS.chevron, 16));
					b.addEventListener('click', () => setKind(k.id));
					return h('li', null, b);
				}),
			),
		);

	/**
	 * The form for a kind that is sent.
	 * @param {'feedback' | 'question' | 'problem' | 'word'} k
	 */
	const form = (k) => {
		const body = /** @type {HTMLTextAreaElement} */ (h('textarea', { name: 'body', rows: 6, maxlength: 4000, required: true }, k === 'word' && word ? t('Please add “{word}”.', { word }) : ''));
		const reply = /** @type {HTMLInputElement} */ (h('input', { type: 'email', name: 'reply_to', autocomplete: 'email', maxlength: 254, inputmode: 'email' }));
		// People never see this field; scripts that fill every field do.
		const trap = /** @type {HTMLInputElement} */ (h('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' }));
		const send = /** @type {HTMLButtonElement} */ (h('button', { type: 'submit', class: 'quiz-btn quiz-primary contact-send' }, t('Send')));
		const result = h('p', { class: 'contact-result', role: 'status' });
		// The page the message is about: a pill that can be taken off.
		const pill = about ? h('p', { class: 'contact-about' }, h('i', null, t('about')), ' ', h('span', null, about), button('✕', 'contact-about-off', () => { about = ''; pill?.remove(); })) : null;
		if (pill) pill.querySelector('button')?.setAttribute('aria-label', t('Not about this page'));

		// Signed in, the answer is read on the site (the workspace Inbox); a visitor is told so.
		let signedIn = false;
		const where = h('small', { class: 'contact-where' });
		member()
			.then((m) => {
				signedIn = m !== null;
				if (m?.email && !reply.value) reply.placeholder = m.email;
				where.replaceChildren(
					...(m
						? [t('An answer shows in your Inbox on this site; no email is needed.')]
						: [h('a', { href: `/workspace?s=account&return=${encodeURIComponent('/contact?kind=' + k)}` }, t('Sign in')), ' ', t('to read the answer on this site, without leaving an address.')]),
				);
			})
			.catch(() => {});

		const el = h(
			'form',
			{ class: 'contact-form', novalidate: true },
			pill,
			h('label', null, t('Message'), body),
			h('label', null, h('span', null, t('Your email, for a reply'), ' ', h('small', null, '· ', t('optional'))), reply, h('small', null, t('Only to answer this message; never for anything else.')), where),
			h('div', { class: 'contact-trap', 'aria-hidden': 'true' }, h('label', null, 'Website', trap)),
			h('div', { class: 'stage-buttons contact-actions' }, send, h('span', { class: 'ws-quiet' }, t('Read by the people who run MyOrdbok.'))),
			result,
		);
		el.addEventListener('submit', async (ev) => {
			ev.preventDefault();
			result.className = 'contact-result';
			if (!body.value.trim()) {
				result.className = 'contact-result contact-failed';
				result.textContent = t('Write a message first.');
				body.focus();
				return;
			}
			if (!(await noZawgyi([body], result))) return;
			send.disabled = true;
			result.textContent = t('Sending…');
			try {
				await sendMessage({ kind: k, body: body.value, reply_to: reply.value.trim() || undefined, page: about || undefined, lang: getLang(), website: trap.value });
				const address = reply.value.trim();
				st.card.replaceChildren(
					h('div', { class: 'contact-done', role: 'status' },
						h('div', { class: 'contact-ok', 'aria-hidden': 'true' }, icon(ICONS.check, 22)),
						noteCard(t('Sent. Thank you.'), [
							signedIn ? t('An answer, if one is needed, shows in your Inbox on this site.') : address ? t('A reply, if one is needed, goes to {email}.', { email: address }) : t('Sign in next time to read answers on this site.'),
						], [
							signedIn ? h('a', { class: 'quiz-btn quiz-primary', href: '/workspace?s=inbox' }, t('Open the Inbox')) : null,
							h('a', { class: 'quiz-btn', href: '/' }, t('Back to the dictionary')),
						]),
					),
				);
			} catch (err) {
				send.disabled = false;
				result.className = 'contact-result contact-failed';
				result.textContent = err instanceof Error ? err.message : String(err);
			}
		});
		return el;
	};

	st.setPalette(tools());
	show();
	return page;
}

/** @param {string} label @param {string} cls @param {() => void} press */
function button(label, cls, press) {
	const b = h('button', { type: 'button', class: cls }, label);
	b.addEventListener('click', press);
	return b;
}
