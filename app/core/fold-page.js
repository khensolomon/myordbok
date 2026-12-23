// @ts-check
/**
 * A screen that folds, and a page whose width changes under the reader
 * (docs/fold.md). Two things live here.
 *
 * `keepPlace` holds what is at the top of the page where it is when the
 * page's width changes. A scroll position is a number of pixels, and the
 * text is set again at the new width: a phone opened to its wider screen
 * half-way down an entry was several meanings further on. The block at the
 * top is what is kept.
 *
 * `followFold` learns where the fold is and how the device is held
 * (core/fold.js says what that means) and marks the page for the
 * stylesheet: `body[data-fold]` (book or tabletop), `--fold-at` (where the
 * first half ends) and `--fold-gap` (what lies between the halves), in CSS
 * pixels of the viewport.
 *
 * Where the fold is comes from one of two places. A browser that has the
 * Viewport Segments and Device Posture APIs is read directly. An app's own
 * web view that has neither is told by its native side (the iOS plugin
 * web-sheet sends the screen's reserved regions as `myordbok:regions`);
 * any other shell may send the fold itself:
 *
 *   window.dispatchEvent(new CustomEvent('myordbok:fold', { detail: {
 *     segments: [{ x, y, width, height }, { x, y, width, height }] | null,
 *     posture: 'continuous' | 'folded',
 *   } }))
 *
 * again whenever either changes, and with `segments: null` when the screen
 * is one piece. What was last sent stands until the next; a report from
 * the native side is taken over the browser's.
 */
import { foldOf, reportOfRegions, sameFold } from './fold.js';
import { pageScroller } from './scroll.js';

/** The event an app's native side reports a fold with. */
export const FOLD_EVENT = 'myordbok:fold';
/** The event the iOS app reports the screen's reserved regions with (src-tauri/plugins/tauri-plugin-web-sheet). */
export const REGIONS_EVENT = 'myordbok:regions';

/** The blocks a place is kept by: the ones a page is read in, in their order down it. */
const BLOCKS = 'main :is(h1, h2, h3, h4, p, li, dt, dd, figure, pre, table, .sense, .tile, .aside-card)';

/**
 * Keep the block at the top of the page in place across a change of width.
 * Height alone (a keyboard) moves nothing, a page at its top has nothing to
 * keep, and a place noted on one page is not used on the next.
 * @returns {() => void} Stops it.
 */
export function keepPlace() {
	/** @type {{ id: Element | null, offset: number, width: number, href: string }} */
	let held = { id: null, offset: 0, width: window.innerWidth, href: location.href };
	let settling = 0;
	let noting = 0;

	/** The viewport's top edge, under whatever bar lies over it (the search bar, fixed or stuck). */
	const start = () => {
		const bar = document.querySelector('.search-bar');
		if (!(bar instanceof HTMLElement)) return 0;
		const position = getComputedStyle(bar).position;
		const r = bar.getBoundingClientRect();
		return (position === 'fixed' || position === 'sticky') && r.top >= 0 && r.bottom > 0 ? r.bottom : 0;
	};

	/** At the next frame, or soon after if none comes. @param {() => void} fn */
	const frame = (fn) => {
		let done = false;
		const once = () => {
			if (!done) {
				done = true;
				fn();
			}
		};
		requestAnimationFrame(once);
		setTimeout(once, 50);
	};

	/** What the page shows at its top now. */
	function placeOf() {
		const at = { id: /** @type {Element | null} */ (null), offset: 0, width: window.innerWidth, href: location.href };
		if (pageScroller().scrollTop < 4) return at;
		const from = start();
		// The first block with any of it under the top. Blocks run down the
		// page in document order; nested ones (a list in a section) share
		// their parent's run, so the first whose bottom is below the top is it.
		for (const el of document.querySelectorAll(BLOCKS)) {
			const r = el.getBoundingClientRect();
			if (r.height === 0) continue;
			if (r.bottom > from + 1) return { ...at, id: el, offset: r.top - from };
		}
		return at;
	}

	function note() {
		noting = 0;
		if (settling) return;
		if (held.width !== window.innerWidth) {
			settle();
			return;
		}
		held = placeOf();
	}

	function restore() {
		if (!held.id || held.href !== location.href || !held.id.isConnected) return false;
		const r = held.id.getBoundingClientRect();
		// A block that began above the top still does, by no more than it is tall.
		const offset = Math.max(held.offset, -r.height + 8);
		const by = r.top - start() - offset;
		if (Math.abs(by) <= 1) return false;
		// A page too short to bring the block to the top stays where it stopped.
		const scroller = pageScroller();
		const was = scroller.scrollTop;
		scroller.scrollTop += by;
		return scroller.scrollTop !== was;
	}

	/**
	 * Put the page back at its block. The layout may be drawn again over the
	 * next frames (a phone's becomes a tablet's, and not in the frame the
	 * window changed): put back until it has stayed put for a moment. A
	 * reader who touches the page meanwhile has it at once.
	 */
	function settle() {
		const run = ++settling;
		let quiet = 0;
		let frames = 0;
		const step = () => {
			if (run !== settling) return;
			quiet = restore() ? 0 : quiet + 1;
			frames += 1;
			if (quiet < 12 && frames < 90) {
				frame(step);
				return;
			}
			settling = 0;
			held = placeOf();
		};
		step();
	}

	const release = () => {
		if (!settling) return;
		settling = 0;
		held = placeOf();
	};
	const resized = () => {
		if (held.width === window.innerWidth) return;
		settle();
	};
	/** The place is noted a moment after the page moves, not on every scroll. */
	const moved = () => {
		if (settling || noting) return;
		noting = setTimeout(note, 120);
	};
	for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) window.addEventListener(type, release, { capture: true, passive: true });
	document.addEventListener('scroll', moved, { capture: true, passive: true });
	window.addEventListener('resize', resized);
	window.addEventListener('mo:navigated', () => {
		held = { id: null, offset: 0, width: window.innerWidth, href: location.href };
	});
	return () => {
		for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) window.removeEventListener(type, release, { capture: true });
		document.removeEventListener('scroll', moved, { capture: true });
		window.removeEventListener('resize', resized);
	};
}

/**
 * Marks the page for the fold the device reports, and keeps the marks up
 * to date as the device opens, closes and turns.
 * @returns {() => void} Stops it.
 */
export function followFold() {
	/** @type {import('./fold.js').Fold} */
	let shown = { kind: 'none' };
	/** @type {{ segments: unknown, posture: string | null } | null} The native side's last word, taken over the browser's. */
	let told = null;

	const browser = () => {
		const vv = /** @type {any} */ (window.visualViewport);
		const posture = /** @type {any} */ (navigator).devicePosture?.type ?? null;
		return { segments: vv?.segments ?? null, posture };
	};

	const apply = () => {
		const fold = foldOf(told ?? browser());
		if (sameFold(fold, shown)) return;
		shown = fold;
		const body = document.body;
		if (fold.kind === 'none') {
			delete body.dataset.fold;
			body.style.removeProperty('--fold-at');
			body.style.removeProperty('--fold-gap');
			return;
		}
		body.dataset.fold = fold.kind;
		body.style.setProperty('--fold-at', `${fold.at}px`);
		body.style.setProperty('--fold-gap', `${fold.gap}px`);
	};

	const onFold = (/** @type {Event} */ ev) => {
		const detail = /** @type {CustomEvent} */ (ev).detail;
		if (!detail || typeof detail !== 'object') throw new Error(`${FOLD_EVENT}: detail must be { segments, posture }`);
		told = { segments: detail.segments ?? null, posture: detail.posture ?? null };
		apply();
	};
	const onRegions = (/** @type {Event} */ ev) => {
		const detail = /** @type {CustomEvent} */ (ev).detail;
		if (!detail || typeof detail !== 'object') throw new Error(`${REGIONS_EVENT}: detail must be { width, height, occlusions, divisions }`);
		told = reportOfRegions(detail);
		apply();
	};
	window.addEventListener(FOLD_EVENT, onFold);
	window.addEventListener(REGIONS_EVENT, onRegions);
	window.visualViewport?.addEventListener('segmentschange', apply);
	window.visualViewport?.addEventListener('resize', apply);
	/** @type {any} */ (navigator).devicePosture?.addEventListener?.('change', apply);
	window.addEventListener('resize', apply);
	apply();
	return () => {
		window.removeEventListener(FOLD_EVENT, onFold);
		window.removeEventListener(REGIONS_EVENT, onRegions);
		window.visualViewport?.removeEventListener('segmentschange', apply);
		window.visualViewport?.removeEventListener('resize', apply);
		/** @type {any} */ (navigator).devicePosture?.removeEventListener?.('change', apply);
		window.removeEventListener('resize', apply);
	};
}
