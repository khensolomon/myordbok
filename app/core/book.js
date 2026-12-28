// @ts-check
/**
 * The phone opened like a book (docs/fold.md): the second page.
 *
 * While `body[data-fold="book"]` stands (core/fold-page.js), the page is
 * read on the first half and the second half is the search box's column —
 * the Mac window's (core/column.js): the matches while typing, the words
 * around the entry at rest, the recent searches elsewhere. The box's list
 * is moved into `.book-page` on the second half and back into the box when
 * the phone closes; the box is told it is a column either way. The
 * definition's aside, which the second half held before, sits under the
 * entry again (app.css).
 */
import { h } from './dom.js';
import { t } from '../i18n/index.js';
import { columnIdle, markCurrent } from './column.js';

/** @param {{ search: HTMLElement & { list: HTMLElement, column: boolean, idle: unknown, suggest?: () => void, show?: (words: string[]) => void } }} o */
export function startBook({ search }) {
	const body = document.body;
	const page = h('aside', { class: 'book-page', 'aria-label': t('Search') });
	const home = search.list.parentElement;
	if (!home) throw new Error('book: the search box has no list');
	let open = false;
	const idle = columnIdle();
	markCurrent(search);

	const enter = () => {
		if (open) return;
		open = true;
		body.append(page);
		page.append(search.list);
		search.column = true;
		search.idle = idle;
		search.suggest?.();
	};
	const leave = () => {
		if (!open) return;
		open = false;
		search.show?.([]);
		search.column = false;
		search.idle = null;
		home.append(search.list);
		page.remove();
	};
	const follow = () => (body.dataset.fold === 'book' ? enter() : leave());
	new MutationObserver(follow).observe(body, { attributes: true, attributeFilter: ['data-fold'] });
	// Standing half open (tabletop), a quiz's choices lie on the flat half
	// (app.css); the question is brought to the upright half as each is asked.
	new MutationObserver((changes) => {
		if (body.dataset.fold !== 'tabletop') return;
		for (const c of changes) {
			for (const n of c.addedNodes) {
				if (n instanceof Element && (n.matches('.quiz-choices, .quiz-type') || n.querySelector('.quiz-choices, .quiz-type'))) {
					n.closest('.quiz')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
					return;
				}
			}
		}
	}).observe(body, { childList: true, subtree: true });
	window.addEventListener('mo:navigated', () => open && search.suggest?.());
	follow();
}
