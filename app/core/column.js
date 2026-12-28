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
import { dayOf, dueWords } from '#shared/quiz.js';
import { grammarIndex } from '../data/grammar.js';
import { around } from '../data/offline.js';
import { progress } from '../data/quiz-store.js';
import { recentSearches } from '../data/recent.js';
import { num, t, tn } from '../i18n/index.js';
import { definitionHref } from './routes.js';

/**
 * What the column shows at rest, by the page open:
 * - an entry: the words around it (data/offline.js), the open word marked;
 * - the grammar: its contents, every topic, the open one marked — the book's
 *   left page (docs/fold.md);
 * - Home: the recent searches, then the words due for practice today
 *   (the reader's own, kept on the device; data/quiz-store.js);
 * - elsewhere null, which leaves the recent searches to search-box.js.
 * @returns {() => Promise<{ heading: string, words: string[] } | { sections: { heading: string, rows: { text: string, href: string, icon?: string }[] }[] } | null>}
 */
export function columnIdle() {
	return async () => {
		const route = document.body.dataset.route;
		if (route === 'definition') {
			const word = new URLSearchParams(location.search).get('q')?.trim();
			if (!word) return null;
			const near = await around(word);
			return near ? { heading: t('Around “{word}”', { word }), words: near.words } : null;
		}
		if (route === 'grammar') {
			const index = await grammarIndex().catch(() => null);
			if (!index) return null;
			return { sections: [{ heading: t('Grammar'), rows: index.topics.map((topic) => ({ text: topic.name, href: `/grammar/${encodeURIComponent(topic.slug)}` })) }] };
		}
		if (route === 'home') {
			/** @type {{ heading: string, rows: { text: string, href: string, icon?: string }[] }[]} */
			const sections = [];
			const recent = recentSearches();
			if (recent.length) sections.push({ heading: t('Recent'), rows: recent.map((w) => ({ text: w, href: definitionHref(w), icon: 'clock' })) });
			const due = dueWords(progress(), dayOf()).length;
			if (due) sections.push({ heading: t('Practice'), rows: [{ text: tn('{n} word due today', '{n} words due today', due, { n: num(due) }), href: '/practice', icon: 'practice' }] });
			return sections.length ? { sections } : null;
		}
		return null;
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
