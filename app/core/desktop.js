// @ts-check
/**
 * The Mac app's window (docs/desktop.md): what the pages are set in when
 * the app runs on a computer (html[data-app="desktop"], set before anything
 * loads by the app's splash script, scripts/build.js). The pages themselves
 * are the website's; this is the frame around them, as a Mac app's.
 *
 *   list     a column at the left: the search field at its head, under it
 *            the results as the reader types, or the recent searches when
 *            the field is empty. The word being read is marked. Its right
 *            edge drags (220–380 px, kept on the device); a button, or
 *            ⌘⌥S, folds it.
 *   toolbar  on the content, with nothing but navigation: the list's
 *            toggle, back and forward, the four sections (Home, Grammar,
 *            Practice, Liked; ⌘1–4) and the person button. What does not
 *            fit folds into » (a menu) — by measurement, not by width.
 *   main     the page, scrolling in its own column. The entry's actions
 *            (Listen, Liked, Share) are on the headword, never here.
 *
 * Under 600 px the window is compact: the list folds away, the search
 * field moves into the toolbar and its suggestions open under it, the
 * field's own width. The window's smallest size is 400 × 400
 * (src-tauri/tauri.macos.conf.json); the list's width and whether it is
 * folded are remembered on the device.
 *
 * Keys: ⌘K search (search-box.js), ⌘[ ⌘] back and forward, ⌘1–4 the
 * sections, ⌘D Liked, ⌘L Listen, ⌘, Settings (More), ⌘⌥S the list.
 */
import { h, icon } from './dom.js';
import { ICONS } from './icons.js';
import { definitionHref } from './routes.js';
import { around, wordListOf } from '../data/offline.js';
import { num, t, tx } from '../i18n/index.js';

const LIST_KEY = 'mo:mac-list';
const WIDTH_KEY = 'mo:mac-list-width';
const COMPACT = 600;
const LIST_MIN = 220;
const LIST_MAX = 380;

/** The toolbar's sections, in order; the icons as the tab bar draws them. */
const SECTIONS = /** @type {const} */ ([
	{ href: '/', route: 'home', name: 'Home', key: '1', icon: '<path d="M4 11 12 4.6 20 11"/><path d="M6.5 12.5v7h11v-7"/><path d="M10.5 17.5v-2a1.5 1.5 0 0 1 3 0v2"/>' },
	{ href: '/grammar', route: 'grammar', name: 'Grammar', key: '2', icon: ICONS.grammar },
	{ href: '/practice', route: 'practice', name: 'Practice', key: '3', icon: ICONS.practice },
	{ href: '/liked', route: 'liked', name: 'Liked', key: '4', icon: ICONS.thumbUp },
]);

/** @param {string} key @param {string} fallback */
function kept(key, fallback) {
	try {
		return localStorage.getItem(key) ?? fallback;
	} catch {
		return fallback;
	}
}
/** @param {string} key @param {string} value */
function keep(key, value) {
	try {
		localStorage.setItem(key, value);
	} catch {
		// kept for this run only
	}
}

/**
 * Sets the window up around the pages. Called once, before the router
 * draws the first page, and only on a computer.
 * @param {{ search: HTMLElement, view: HTMLElement, notices: HTMLElement | null }} parts  The search box, the page outlet and the notices, from index.html.
 * @returns {{ you: HTMLAnchorElement }} The toolbar's person button, for the member's picture and the More panel (main.js).
 */
export function startDesktop({ search, view, notices }) {
	const body = document.body;
	const tool = (/** @type {string} */ label, /** @type {string} */ paths, /** @type {Record<string, unknown>} */ more = {}) =>
		h('button', { type: 'button', class: 'mac-btn', 'aria-label': label, title: label, ...more }, icon(paths, 17));

	// The list column: the lights' room, the search, the foot.
	const lights = h('div', { class: 'mac-lights', 'data-tauri-drag-region': '' });
	const searchSlot = h('div', { class: 'mac-list-search' });
	const handle = h('div', { class: 'mac-list-handle', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': t('The list’s width'), tabindex: '0' });
	// The foot: the dictionary on this Mac (the word lists kept offline), or that it is not yet.
	const foot = h('div', { class: 'mac-list-foot' });
	const list = h('aside', { class: 'mac-list', 'aria-label': t('Search') }, lights, searchSlot, foot, handle);
	Promise.all([wordListOf('en'), wordListOf('my')]).then(([en, my]) => {
		foot.replaceChildren(
			h('span', { class: 'mac-foot-dot', 'data-on': en && my ? '' : null }),
			...(en && my ? tx('{en} English · {my} Myanmar · on this Mac', { en: num(en.length), my: num(my.length) }) : [t('The word lists are not on this Mac yet')]),
		);
	});

	// While the field is empty, the column shows the words around the entry
	// open — a paper dictionary's page — from the word list on this Mac;
	// on other pages, the recent searches (search-box.js).
	/** @type {any} */ (search).idle = async () => {
		if (body.dataset.route !== 'definition') return null;
		const word = new URLSearchParams(location.search).get('q')?.trim();
		if (!word) return null;
		const near = await around(word);
		return near ? { heading: t('Around “{word}”', { word }), words: near.words } : null;
	};

	// The toolbar: the list's toggle, back and forward, the sections, the person.
	const toggle = tool(t('Hide the list'), '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M9.5 5v14"/>', { 'aria-pressed': 'true', class: 'mac-btn mac-toggle' });
	// Where the toggle sits: at the list's top while the list is shown (as Notes
	// and Mail have it), in the toolbar once the list is folded.
	const toggleSlot = h('span', { class: 'mac-toggle-slot' });
	const back = tool(t('Back'), '<path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>');
	const forward = tool(t('Forward'), '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>');
	const sections = h(
		'nav',
		{ class: 'mac-sections', 'aria-label': t('Sections') },
		...SECTIONS.map((s) => h('a', { class: 'mac-btn', href: s.href, 'data-route': s.route, 'aria-label': t(s.name), title: `${t(s.name)}  ⌘${s.key}` }, icon(s.icon, 17))),
	);
	const more = tool(t('More'), '<path d="m6.5 6 6 6-6 6M12.5 6l6 6-6 6"/>', { class: 'mac-btn mac-more', 'aria-haspopup': 'menu', 'aria-expanded': 'false', hidden: true });
	const menu = h('div', { class: 'mac-menu', role: 'menu', hidden: true });
	const toolbarSearch = h('div', { class: 'mac-toolbar-search' });
	const space = h('div', { class: 'mac-space', 'data-tauri-drag-region': '' });
	const you = /** @type {HTMLAnchorElement} */ (h('a', { class: 'you mac-you', href: '/more', 'aria-label': t('Settings'), title: `${t('Settings')}  ⌘,` }, h('span', { class: 'you-face-slot' }, icon(ICONS.account, 18))));
	const toolbar = h(
		'header',
		{ class: 'mac-toolbar', 'data-tauri-drag-region': '' },
		h('div', { class: 'mac-lights mac-lights-toolbar', 'data-tauri-drag-region': '' }),
		toggleSlot,
		back,
		forward,
		toolbarSearch,
		space,
		sections,
		more,
		menu,
		you,
	);

	// The main column: the toolbar on the page, which scrolls under it.
	const main = h('div', { class: 'mac-main' });
	view.before(main);
	main.append(toolbar, notices ?? '', view);
	body.prepend(list);
	searchSlot.append(search);
	body.dataset.mac = '';
	/** @type {any} */ (search).column = true;

	// --- the list: folded, its width ---
	const setFolded = (/** @type {boolean} */ folded, remember = true) => {
		body.toggleAttribute('data-list-folded', folded);
		(folded ? toggleSlot : lights).append(toggle);
		toggle.setAttribute('aria-pressed', String(!folded));
		const label = folded ? t('Show the list') : t('Hide the list');
		toggle.setAttribute('aria-label', label);
		toggle.title = `${label}  ⌘⌥S`;
		if (remember) keep(LIST_KEY, folded ? 'folded' : 'open');
	};
	setFolded(kept(LIST_KEY, 'open') === 'folded', false);
	toggle.addEventListener('click', () => setFolded(!body.hasAttribute('data-list-folded')));
	const width = Math.min(LIST_MAX, Math.max(LIST_MIN, Number(kept(WIDTH_KEY, '280')) || 280));
	body.style.setProperty('--mac-list-w', `${width}px`);
	handle.addEventListener('pointerdown', (e) => {
		e.preventDefault();
		handle.setPointerCapture(e.pointerId);
		body.dataset.resizing = '';
		const move = (/** @type {PointerEvent} */ ev) => {
			const w = Math.min(LIST_MAX, Math.max(LIST_MIN, Math.round(ev.clientX)));
			body.style.setProperty('--mac-list-w', `${w}px`);
		};
		const up = () => {
			handle.removeEventListener('pointermove', move);
			handle.removeEventListener('pointerup', up);
			delete body.dataset.resizing;
			keep(WIDTH_KEY, String(parseInt(body.style.getPropertyValue('--mac-list-w'), 10)));
		};
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', up);
	});
	handle.addEventListener('dblclick', () => {
		body.style.setProperty('--mac-list-w', '280px');
		keep(WIDTH_KEY, '280');
	});
	handle.addEventListener('keydown', (e) => {
		const w = parseInt(body.style.getPropertyValue('--mac-list-w'), 10) || 280;
		const by = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
		if (!by) return;
		e.preventDefault();
		const next = Math.min(LIST_MAX, Math.max(LIST_MIN, w + by));
		body.style.setProperty('--mac-list-w', `${next}px`);
		keep(WIDTH_KEY, String(next));
	});

	// --- compact: the search in the toolbar; and the toolbar's overflow ---
	let compact = false;
	const place = () => {
		const narrow = window.innerWidth < COMPACT;
		if (narrow !== compact) {
			compact = narrow;
			body.toggleAttribute('data-compact', compact);
			(compact ? toolbarSearch : searchSlot).append(search);
			/** @type {any} */ (search).column = !compact;
		}
		overflow();
	};
	/** The sections fold into » when the toolbar cannot hold them. */
	const overflow = () => {
		body.removeAttribute('data-overflow');
		more.hidden = true;
		// The sections sit at the right, before the person button, where » takes
		// their place: in a compact window always (the search has the width),
		// otherwise when nothing is left between them and the navigation.
		const fits = !compact && space.getBoundingClientRect().width >= 16;
		if (fits) return;
		body.setAttribute('data-overflow', '');
		more.hidden = false;
	};
	more.addEventListener('click', () => {
		const open = menu.hidden;
		menu.replaceChildren(
			...SECTIONS.map((s) => h('a', { role: 'menuitem', href: s.href, 'data-route': s.route }, icon(s.icon, 15), t(s.name), h('kbd', null, `⌘${s.key}`))),
			h('hr'),
			h('a', { role: 'menuitem', href: '/more' }, icon(ICONS.settings, 15), t('Settings…'), h('kbd', null, '⌘,')),
		);
		menu.hidden = !open;
		more.setAttribute('aria-expanded', String(open));
	});
	document.addEventListener('click', (e) => {
		if (menu.hidden || menu.contains(/** @type {Node} */ (e.target)) || more.contains(/** @type {Node} */ (e.target))) return;
		menu.hidden = true;
		more.setAttribute('aria-expanded', 'false');
	});
	menu.addEventListener('click', () => {
		menu.hidden = true;
		more.setAttribute('aria-expanded', 'false');
	});
	new ResizeObserver(place).observe(body);
	place();

	// --- back and forward ---
	back.addEventListener('click', () => history.back());
	forward.addEventListener('click', () => history.forward());
	const mark = () => {
		const route = body.dataset.route ?? '';
		for (const a of sections.querySelectorAll('a')) a.toggleAttribute('aria-current', a.dataset.route === route);
		back.toggleAttribute('disabled', history.length <= 1);
		markWord();
	};
	/** The row of the word being read, in the list. */
	const markWord = () => {
		const here = location.pathname + location.search;
		for (const a of search.querySelectorAll('.search-list a')) a.closest('li')?.toggleAttribute('aria-current', a.getAttribute('href') === here);
	};
	window.addEventListener('mo:navigated', () => {
		mark();
		// A new page: the column follows it (the words around the entry, or the
		// recent searches); a popover (compact) closes over it instead.
		if (compact) /** @type {any} */ (search).show?.([]);
		else /** @type {any} */ (search).suggest?.();
		if (!menu.hidden) {
			menu.hidden = true;
			more.setAttribute('aria-expanded', 'false');
		}
	});
	new MutationObserver(markWord).observe(search, { childList: true, subtree: true });
	// The section lights as soon as the route is known (main.js sets body[data-route]
	// before the page loads), the word's row once the list has changed.
	new MutationObserver(mark).observe(body, { attributes: true, attributeFilter: ['data-route'] });
	mark();

	// --- actions: the keys below and the app's own menu bar (src-tauri/src/lib.rs, "mo:menu") ---
	const field = () => /** @type {HTMLInputElement | null} */ (search.querySelector('input'));
	/** @param {string} id */
	const act = (id) => {
		const section = SECTIONS.find((s) => s.route === id);
		if (section) {
			/** @type {HTMLAnchorElement | null} */ (sections.querySelector(`a[data-route="${section.route}"]`))?.click();
		} else if (id === 'back') {
			history.back();
		} else if (id === 'forward') {
			history.forward();
		} else if (id === 'settings') {
			you.click();
		} else if (id === 'list') {
			setFolded(!body.hasAttribute('data-list-folded'));
		} else if (id === 'search') {
			const input = field();
			input?.focus();
			input?.select();
		} else if (id === 'listen') {
			/** @type {HTMLButtonElement | null} */ (view.querySelector('.headword + .pronounce, .entry-head .pronounce'))?.click();
		} else if (id === 'like') {
			/** @type {HTMLButtonElement | null} */ (view.querySelector('.entry-head .entry-like'))?.click();
		} else if (id === 'print') {
			window.print();
		} else if (id === 'about' || id === 'privacy') {
			window.dispatchEvent(new CustomEvent('mo:go', { detail: `/${id}` }));
		} else {
			return false;
		}
		return true;
	};
	const tauri = /** @type {any} */ (window).__TAURI__;
	tauri?.event?.listen('mo:menu', (/** @type {{ payload: string }} */ ev) => act(ev.payload)).catch((/** @type {unknown} */ err) => console.warn('The menu bar is not heard:', err));

	// --- keys (the same actions; in the app the menu bar's accelerators take most of them first) ---
	document.addEventListener('keydown', (e) => {
		const typing = /** @type {HTMLElement | null} */ (e.target)?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
		if (e.key === 'Escape' && typing && typing === field()) {
			// Out of the search, back to the page.
			/** @type {HTMLInputElement} */ (typing).blur();
			view.focus();
			return;
		}
		if (!e.metaKey || e.ctrlKey) return;
		const section = SECTIONS.find((s) => s.key === e.key);
		/** @type {string | null} */
		let id = null;
		if (section && !e.altKey && !e.shiftKey) id = section.route;
		else if (e.key === '[' && !typing) id = 'back';
		else if (e.key === ']' && !typing) id = 'forward';
		else if (e.key === ',') id = 'settings';
		else if (e.altKey && e.code === 'KeyS') id = 'list';
		else if (e.key.toLowerCase() === 'f' && !e.altKey && !e.shiftKey) id = 'search';
		else if (e.key.toLowerCase() === 'l' && !typing && !e.altKey) id = 'listen';
		else if (e.key.toLowerCase() === 'd' && !typing && !e.altKey) id = 'like';
		else if (e.key.toLowerCase() === 'p' && !e.altKey && !e.shiftKey) id = 'print';
		if (id && act(id)) e.preventDefault();
	});

	// --- a word in the page, double-clicked, is looked up (as in Dictionary.app) ---
	view.addEventListener('dblclick', (e) => {
		const target = /** @type {HTMLElement | null} */ (e.target);
		if (!target || target.closest('a, button, input, textarea, select, [contenteditable]:not([contenteditable="false"]), .headword')) return;
		const word = (window.getSelection()?.toString() ?? '').trim();
		// One word, as a double-click selects: letters of either script, an apostrophe or hyphen inside.
		if (!word || word.length > 40 || !/^[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*$/u.test(word)) return;
		window.dispatchEvent(new CustomEvent('mo:go', { detail: definitionHref(word.toLowerCase() === word ? word : word.toLowerCase()) }));
	});

	return { you };
}
