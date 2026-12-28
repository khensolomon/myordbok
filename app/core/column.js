// @ts-check
/**
 * The search box as a column: what it shows at rest, and which of its rows
 * is the page open. Two frames put the box in a column — the Mac window
 * (core/desktop.js) and the phone opened like a book (core/book.js) — and
 * both want the same two things.
 *
 * `columnIdle` is what the column shows while the field is empty or holds
 * the page's own word (search-box.js reads it as `search.idle`): with an
 * entry open, the words around it from the word list kept on the device
 * (data/offline.js) — a paper dictionary's page; null elsewhere, which
 * leaves the recent searches.
 *
 * `markCurrent` keeps the row of the page open marked `aria-current`.
 */
import { around } from '../data/offline.js';
import { t } from '../i18n/index.js';

/** @returns {() => Promise<{ heading: string, words: string[] } | null>} */
export function columnIdle() {
	return async () => {
		if (document.body.dataset.route !== 'definition') return null;
		const word = new URLSearchParams(location.search).get('q')?.trim();
		if (!word) return null;
		const near = await around(word);
		return near ? { heading: t('Around “{word}”', { word }), words: near.words } : null;
	};
}

/**
 * @param {HTMLElement & { list?: HTMLElement }} search  The mo-search element; its list may live elsewhere (core/book.js).
 * @returns {() => void}  Marks now; also called on every change of the list and of the page.
 */
export function markCurrent(search) {
	const list = search.list ?? search;
	const mark = () => {
		const here = location.pathname + location.search;
		for (const a of list.querySelectorAll('a')) a.closest('li')?.toggleAttribute('aria-current', a.getAttribute('href') === here);
	};
	new MutationObserver(mark).observe(list, { childList: true, subtree: true });
	window.addEventListener('mo:navigated', mark);
	mark();
	return mark;
}
