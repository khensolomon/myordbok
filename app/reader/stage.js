// @ts-check
/**
 * The stage: the layout Liked and Practice share. One ground under the
 * site's top bar, a card in the middle holding the chosen thing, a small
 * palette of tools at the top right, and the words along the bottom as a
 * strip of chips (a listbox: ← → move the choice, the card follows).
 * Narrower than 761px the same parts stand in a column: the palette's
 * filters as a segmented row, then either the list (the strip, upright)
 * or the card with Back, by `data-view`.
 *
 * The chosen chip is in the address (?w=…), so Back, reload and a shared
 * link keep it. While a round plays (`setPlaying`) the palette and strip
 * fade out and the card has the ground to itself.
 */
import { h, icon } from '../core/dom.js';
import { ICONS } from '../core/icons.js';
import { t } from '../i18n/index.js';

/** Under this width the stage stands in a column. */
export const NARROW = matchMedia('(max-width: 760px)');

/**
 * @typedef {object} Tool
 * @property {string} id
 * @property {string} icon  A path of ICONS.
 * @property {string} label
 * @property {boolean} [pressed]  A filter that is on.
 * @property {number} [count]  Shown small on the tool.
 * @property {boolean} [filter]  Part of the segmented row on phones.
 * @property {string} [caption]  A short word under the icon on wide screens (else the name shows on hover).
 * @property {(button: HTMLButtonElement) => void} press  Pressed; the button, for a sheet under it.
 */
/**
 * @typedef {object} StageOptions
 * @property {'liked' | 'practice' | 'contact'} page
 * @property {import('../core/routes.js').ViewContext} ctx
 * @property {(id: string | null) => void} onChoose  A chip chosen (null: none, the list on a phone).
 * @property {(q: string) => void} [onFind]  Text typed in the find field.
 */

/**
 * @param {StageOptions} o
 */
export function stage(o) {
	const palette = h('div', { class: 'stage-palette', role: 'toolbar', 'aria-label': t('Tools') });
	const findInput = /** @type {HTMLInputElement} */ (h('input', { type: 'search', class: 'stage-find-input', placeholder: t('Find a word'), autocomplete: 'off', spellcheck: 'false', 'aria-label': t('Find a word') }));
	const findClose = h('button', { type: 'button', class: 'stage-find-close', 'aria-label': t('Close') }, icon(ICONS.close, 14));
	const find = h('div', { class: 'stage-find', hidden: true }, icon(ICONS.search, 16), findInput, findClose);
	const card = h('div', { class: 'stage-card' });
	const back = h('a', { class: 'stage-back', href: location.pathname, 'aria-label': t('Back') }, icon(ICONS.back, 22));
	const strip = h('ul', { class: 'stage-strip', role: 'listbox', 'aria-label': t('Words') });
	// The tray around the strip on a wide screen: arrows that move the choice, and the position.
	const prev = h('button', { type: 'button', class: 'stage-tray-nav', 'aria-label': t('Previous word') }, icon(ICONS.back, 16));
	const next = h('button', { type: 'button', class: 'stage-tray-nav', 'aria-label': t('Next word') }, icon(ICONS.chevron, 16));
	const index = h('span', { class: 'stage-tray-index', 'aria-live': 'polite' });
	const tray = h('div', { class: 'stage-tray', hidden: true }, prev, strip, next, index);
	const sheetBody = h('div', { class: 'stage-sheet-body' });
	const sheet = h('div', { class: 'stage-sheet', role: 'dialog', hidden: true }, h('i', { class: 'stage-sheet-arrow', 'aria-hidden': 'true' }), sheetBody);
	/**
	 * A small sheet under a tool of the palette, its arrow at the tool's
	 * middle; a click outside or Esc closes it (the caller sees `onClose`).
	 * @param {HTMLButtonElement} anchor
	 * @param {Node} content
	 * @param {() => void} [onClose]
	 */
	const openSheet = (anchor, content, onClose) => {
		closeSheet();
		// Closing the last sheet may have redrawn the palette: the anchor is the new button of the same name.
		if (!anchor.isConnected) anchor = /** @type {HTMLButtonElement} */ (palette.querySelector(`[data-label="${CSS.escape(anchor.dataset.label ?? '')}"]`) ?? anchor);
		sheetBody.replaceChildren(content);
		sheetClosed = onClose ?? null;
		sheet.hidden = false;
		const r = root.getBoundingClientRect();
		const a = anchor.getBoundingClientRect();
		sheet.style.top = `${a.bottom - r.top + 10}px`;
		sheet.style.right = `${Math.max(0, r.right - a.right)}px`;
		sheet.style.setProperty('--arrow-right', `${a.width / 2}px`);
		/** @type {HTMLElement | null} */ (sheetBody.querySelector('input, button, a'))?.focus({ preventScroll: true });
	};
	const root = h('section', { class: 'stage', 'data-page': o.page, 'data-view': 'list' }, palette, back, card, tray, sheet);
	/**
	 * The strip shows as many chips as the width holds (no scrolling); the
	 * window starts at `start` and follows the choice. A phone lists them all.
	 */
	let start = 0;
	const CHIP = 160;
	const GAP = 6;
	/** The room the strip can have: the stage's width less the tray's own parts. */
	const room = () => root.clientWidth - 2 * 36 - 70 - 2 * 7;
	const per = () => (NARROW.matches ? Infinity : Math.max(1, Math.floor((room() + GAP) / (CHIP + GAP))));
	/** Move the choice by one; with none chosen, turn the window a page. @param {1 | -1} by */
	const step = (by) => {
		const ids = chips.map((c) => c.id);
		const at = chosen ? ids.indexOf(chosen) : -1;
		if (at < 0) {
			const n = per();
			start = Math.min(Math.max(start + by * n, 0), Math.max(0, ids.length - n));
			renderStrip();
			return mark();
		}
		const to = Math.min(Math.max(at + by, 0), ids.length - 1);
		if (ids[to] !== undefined && ids[to] !== chosen) choose(ids[to], false);
	};
	/** The chips of the window, as elements. */
	const renderStrip = () => {
		const n = per();
		if (start > Math.max(0, chips.length - n)) start = Math.max(0, chips.length - n);
		strip.replaceChildren(
			...chips.slice(start, start + n).map((c) =>
				h(
					'li',
					{ role: 'option', 'data-id': c.id, 'data-stage': c.stage ?? (c.marked ? 'marked' : null), class: `stage-chip${c.dim ? ' is-dim' : ''}`, 'aria-selected': 'false', tabindex: '-1', lang: c.lang, title: c.word },
					h('b', null, c.word),
					h('span', null, ...(c.stage || c.marked ? [h('i', { class: 'stage-chip-dot', 'aria-hidden': 'true' })] : []), c.note),
					icon(ICONS.chevron, 14),
				),
			),
		);
	};
	// The width changed: the window holds a different number of chips.
	if (typeof ResizeObserver !== 'undefined') {
		let last = 0;
		new ResizeObserver(() => {
			const n = per();
			if (n === last || !chips.length) return;
			last = n;
			renderStrip();
			mark();
		}).observe(root);
	}
	prev.addEventListener('click', () => step(-1));
	next.addEventListener('click', () => step(1));
	root.insertBefore(find, back);
	/** @type {(() => void) | null} */
	let sheetClosed = null;
	const closeSheet = () => {
		if (sheet.hidden) return;
		sheet.hidden = true;
		const done = sheetClosed;
		sheetClosed = null;
		done?.();
	};
	document.addEventListener('pointerdown', (e) => {
		if (sheet.hidden) return;
		const target = /** @type {Node} */ (e.target);
		if (!sheet.contains(target) && !palette.contains(target)) closeSheet();
	});

	/** @type {import('./stage-data.js').Chip[]} */
	let chips = [];
	/** @type {string | null} */
	let chosen = null;

	/** @type {HTMLButtonElement | null} */
	let findButton = null;
	/** Wide: a sheet under the Find tool, like Settings; a phone: the field in the palette's place. */
	const openFind = () => {
		if (!NARROW.matches && findButton) {
			// Pressed again while open: closed.
			if (!sheet.hidden && find.closest('.stage-sheet')) return closeSheet();
			openSheet(findButton, find, () => {
				find.hidden = true;
				if (findInput.value) {
					findInput.value = '';
					o.onFind?.('');
				}
			});
			// After openSheet: closing a sheet that was open hides the field.
			find.hidden = false;
			findInput.focus();
			return;
		}
		find.hidden = false;
		palette.hidden = true;
		findInput.focus();
	};
	const closeFind = () => {
		if (find.closest('.stage-sheet')) return closeSheet();
		find.hidden = true;
		palette.hidden = false;
		if (findInput.value) {
			findInput.value = '';
			o.onFind?.('');
		}
	};
	findInput.addEventListener('input', () => o.onFind?.(findInput.value));
	findInput.addEventListener('keydown', (e) => {
		if (e.key === 'Escape') {
			e.preventDefault();
			closeFind();
		}
	});
	findClose.addEventListener('click', closeFind);

	/** The address's `w`, with the chip chosen; on a phone a new page (Back returns to the list). */
	const choose = (/** @type {string | null} */ id, /** @type {boolean} */ byUser) => {
		chosen = id;
		const url = new URL(location.href);
		if (id) url.searchParams.set('w', id);
		else url.searchParams.delete('w');
		const here = url.pathname + url.search;
		// The address follows the choice; only a phone's choice is a new page (Back returns to the list).
		if (here !== location.pathname + location.search) {
			if (byUser && NARROW.matches) o.ctx.go(here);
			else history.replaceState(history.state, '', here);
		}
		root.dataset.view = id ? 'card' : 'list';
		mark();
		o.onChoose(id);
	};
	/** The chosen chip lit, the arrows and the position after it. */
	const mark = () => {
		const n = chips.length;
		const at = chosen ? chips.findIndex((c) => c.id === chosen) : -1;
		const shown = per();
		// The window follows the choice.
		if (at >= 0 && (at < start || at >= start + shown)) {
			start = at < start ? at : at - shown + 1;
			renderStrip();
		}
		for (const li of strip.children) {
			const on = /** @type {HTMLElement} */ (li).dataset.id === chosen;
			li.setAttribute('aria-selected', String(on));
			li.classList.toggle('is-on', on);
		}
		const end = Math.min(start + strip.children.length, n);
		/** @type {HTMLButtonElement} */ (prev).disabled = at < 0 ? start === 0 : at <= 0;
		/** @type {HTMLButtonElement} */ (next).disabled = at < 0 ? end >= n : at >= n - 1;
		index.textContent = !n ? '' : at >= 0 ? `${at + 1} / ${n}` : start + 1 === end ? `${end} / ${n}` : `${start + 1}–${end} / ${n}`;
	};

	strip.addEventListener('click', (e) => {
		const li = /** @type {HTMLElement | null} */ ((/** @type {Element} */ (e.target)).closest('li[data-id]'));
		if (li) choose(li.dataset.id ?? null, true);
	});
	strip.addEventListener('keydown', (e) => {
		const ids = chips.map((c) => c.id);
		const at = chosen ? ids.indexOf(chosen) : -1;
		let next = at;
		if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(at + 1, ids.length - 1);
		else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(at - 1, 0);
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = ids.length - 1;
		else if (e.key === 'Enter' && NARROW.matches && chosen) return choose(chosen, true);
		else return;
		e.preventDefault();
		if (ids[next] !== undefined) choose(ids[next], false);
	});
	// Keys of the stage: ← → through the words from anywhere on the page, / to find, Esc out of find.
	const keys = (/** @type {KeyboardEvent} */ e) => {
		if (!root.isConnected) return document.removeEventListener('keydown', keys);
		const target = /** @type {HTMLElement} */ (e.target);
		if (e.key === 'Escape' && !sheet.hidden) return closeSheet();
		if (target.closest('input, textarea, [contenteditable]') || root.dataset.playing !== undefined) return;
		if (e.key === '/') {
			e.preventDefault();
			openFind();
		} else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !NARROW.matches && chips.length && !e.altKey && !e.metaKey) {
			const ids = chips.map((c) => c.id);
			const at = chosen ? ids.indexOf(chosen) : -1;
			const next = e.key === 'ArrowRight' ? Math.min(at + 1, ids.length - 1) : Math.max(at - 1, 0);
			if (ids[next] !== undefined && ids[next] !== chosen) {
				e.preventDefault();
				choose(ids[next], false);
			}
		}
	};
	document.addEventListener('keydown', keys);

	return {
		root,
		card,
		/** @param {Tool[]} tools */
		setPalette(tools) {
			const button = (/** @type {Tool} */ tool) => {
				const b = h(
					'button',
					{ type: 'button', class: `stage-tool${tool.filter ? ' is-filter' : ''}${tool.caption ? ' is-captioned' : ''}`, 'data-label': tool.label, 'aria-label': tool.label, 'aria-pressed': tool.pressed === undefined ? null : String(tool.pressed) },
					icon(tool.icon, 18),
					h('span', { class: 'stage-tool-label' }, tool.caption ?? tool.label),
					tool.count !== undefined ? h('small', { class: 'stage-tool-count' }, String(tool.count)) : null,
				);
				b.addEventListener('click', () => (tool.id === 'find' ? openFind() : tool.press(/** @type {HTMLButtonElement} */ (b))));
				if (tool.id === 'find') findButton = /** @type {HTMLButtonElement} */ (b);
				return b;
			};
			const filters = tools.filter((tool) => tool.filter).map(button);
			const extras = tools.filter((tool) => !tool.filter).map(button);
			palette.replaceChildren(...(filters.length ? [h('div', { class: 'stage-filters' }, ...filters)] : []), ...(extras.length ? [h('div', { class: 'stage-extras' }, ...extras)] : []));
			if (!tools.some((tool) => tool.id === 'find')) findButton = null;
			palette.classList.toggle('is-captioned', tools.some((tool) => tool.caption));
			palette.hidden = !tools.length || (!find.hidden && !find.closest('.stage-sheet'));
		},
		/**
		 * @param {import('./stage-data.js').Chip[]} list
		 * @param {string | null} [keep]  The chip to have chosen: null for none (the card is the page's own),
		 *   undefined for the one chosen so far; one not in the list gives the first on a wide screen.
		 * @param {boolean} [quiet]  Redraw the strip only: the choice and the card stay as they are.
		 */
		setChips(list, keep, quiet = false) {
			chips = list;
			start = 0;
			tray.hidden = !list.length;
			renderStrip();
			strip.tabIndex = list.length ? 0 : -1;
			if (quiet) return mark();
			const want = keep !== undefined ? keep : chosen;
			const have = keep === null ? null : want && list.some((c) => c.id === want) ? want : NARROW.matches ? null : (list[0]?.id ?? null);
			choose(have, false);
		},
		/** @param {boolean} on */
		setPlaying(on) {
			if (on) root.dataset.playing = '';
			else delete root.dataset.playing;
		},
		choose: (/** @type {string | null} */ id) => choose(id, true),
		chosen: () => chosen,
		chips: () => chips,
		closeFind,
		/**
		 * The tray as a row of ways instead of chips: links, divided by a line.
		 * @param {Array<{ href: string, title: string, note: string, external?: boolean }>} ways
		 */
		setWays(ways) {
			chips = [];
			strip.replaceChildren(...ways.map((w) => h('li', { class: 'stage-way' }, h('a', { href: w.href, target: w.external ? '_blank' : null, rel: w.external ? 'noopener' : null }, h('b', null, w.title, w.external ? ' ↗' : ''), h('span', null, w.note)))));
			strip.removeAttribute('role');
			strip.tabIndex = -1;
			tray.hidden = !ways.length;
			tray.classList.add('is-ways');
			index.textContent = '';
		},
		openSheet,
		closeSheet,
		sheetOpen: () => !sheet.hidden,
	};
}

/**
 * A card that says one thing: a title, a line or two, and buttons.
 * @param {string} title
 * @param {Array<Node | string | null>} body
 * @param {Array<Node | null>} [buttons]
 */
export function noteCard(title, body, buttons = []) {
	return h('div', { class: 'stage-note' }, h('h2', null, title), ...body.map((b) => (typeof b === 'string' ? h('p', null, b) : b)), buttons.some(Boolean) ? h('div', { class: 'stage-buttons' }, ...buttons) : null);
}
