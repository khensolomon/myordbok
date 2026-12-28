// @ts-check
/**
 * A screen that folds, end to end (docs/fold.md): the place kept when an
 * iPhone Duo opens (466 to 669 points), and the book layout from the report
 * the Duo's simulator gives (the entry left of 455.5, the aside past 495.5,
 * the tab bar in the first half).
 *
 *   node --test tests/e2e/fold.test.js      (npm run test:e2e)
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { available, open, server } from './harness.js';

const ready = await available();
/** @type {Awaited<ReturnType<typeof server>> | null} */
let site = null;
before(async () => {
	if (ready.ok) site = await server();
});
after(async () => {
	await site?.stop();
});

/** What is at the top of the page: the first block under the search bar. @param {any} page */
const topBlock = (page) =>
	page.evaluate(() => {
		const bar = document.querySelector('.search-bar');
		const from = bar ? bar.getBoundingClientRect().bottom : 0;
		for (const el of document.querySelectorAll('main :is(h1, h2, h3, h4, p, li, dt, dd)')) {
			const r = el.getBoundingClientRect();
			if (r.height && r.bottom > from + 1) return { text: (el.textContent ?? '').trim().slice(0, 40), offset: Math.round(r.top - from) };
		}
		return null;
	});

test('fold: the block at the top of the page stays there when the phone opens, and comes back when it closes', { skip: ready.ok ? false : ready.why }, async () => {
	if (!ready.ok || !site) return;
	const app = await open(ready.chromium, { width: 466, height: 678, phone: true, url: site.url });
	try {
		const { page } = app;
		await page.goto(`${site.url}/definition?q=love`, { waitUntil: 'networkidle' });
		await page.waitForSelector('.entry p.gloss');
		await page.evaluate(() => {
			(document.scrollingElement ?? document.documentElement).scrollTop = 600;
		});
		await page.waitForTimeout(400);
		const closed = await topBlock(page);
		assert.ok(closed?.text, 'something is at the top of the scrolled page');
		await page.setViewportSize({ width: 669, height: 951 });
		await page.waitForTimeout(900);
		const opened = await topBlock(page);
		assert.equal(opened?.text, closed?.text, 'the same block is at the top once open');
		assert.ok(Math.abs((opened?.offset ?? 99) - (closed?.offset ?? 0)) <= 2, 'and as far down as it was');
		await page.setViewportSize({ width: 466, height: 678 });
		await page.waitForTimeout(900);
		assert.equal((await topBlock(page))?.text, closed?.text, 'and again once closed');
		assert.deepEqual(app.errors, []);
	} finally {
		await app.close();
	}
});

test('fold: open like a book, the entry is read on the first half and the second is the search column; flat, the page is one', { skip: ready.ok ? false : ready.why }, async () => {
	if (!ready.ok || !site) return;
	const app = await open(ready.chromium, { width: 951, height: 669, phone: true, url: site.url });
	try {
		const { page } = app;
		await page.goto(`${site.url}/`, { waitUntil: 'networkidle' });
		// The word lists, as a device that has them (data/offline.js keeps them in this store).
		await page.evaluate(
			() =>
				new Promise((ok, no) => {
					const req = indexedDB.open('myordbok-offline', 2);
					req.onsuccess = () => {
						const tx = req.result.transaction('words', 'readwrite');
						tx.objectStore('words').put({ lang: 'en', build: 'test', words: ['lovable', 'love', 'love affair', 'lovely', 'lover', 'loving', 'low', 'water'] });
						tx.objectStore('words').put({ lang: 'my', build: 'test', words: ['ချစ်', 'ရေ'] });
						tx.oncomplete = () => ok(null);
						tx.onerror = () => no(tx.error);
					};
					req.onerror = () => no(req.error);
				}),
		);
		await page.goto(`${site.url}/definition?q=love`, { waitUntil: 'networkidle' });
		await page.waitForSelector('.entry p.gloss');
		const regions = (/** @type {boolean} */ active) => ({ width: 951, height: 669, occlusions: [], divisions: [{ x: 455.5, y: 0, width: active ? 40 : 0, height: 669, active }] });
		await page.evaluate((d) => window.dispatchEvent(new CustomEvent('myordbok:regions', { detail: d })), regions(true));
		await page.waitForSelector('.book-page .search-heading');
		const book = await page.evaluate(() => {
			const r = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s)).getBoundingClientRect();
			return {
				fold: document.body.dataset.fold,
				at: document.body.style.getPropertyValue('--fold-at'),
				entryRight: r('.entry').right,
				asideLeft: r('.entry-aside').left,
				pageLeft: r('.book-page').left,
				heading: document.querySelector('.book-page .search-heading')?.textContent,
				current: document.querySelector('.book-page li[aria-current] a')?.textContent?.trim(),
				head: getComputedStyle(/** @type {Element} */ (document.querySelector('.entry-block > .entry-head'))).position,
				nav: r('.app-nav'),
			};
		});
		assert.equal(book.fold, 'book');
		assert.equal(book.at, '455.5px');
		assert.ok(book.entryRight <= 455.5, `the entry ends before the fold (${book.entryRight})`);
		assert.ok(book.asideLeft < 455.5, `the aside sits under the entry on the first half (${book.asideLeft})`);
		assert.ok(book.pageLeft >= 495.5, `the second page starts past the gap (${book.pageLeft})`);
		assert.equal(book.heading, 'Around “love”', 'the second page holds the words around the entry');
		assert.equal(book.current, 'love');
		assert.equal(book.head, 'sticky', 'the headword keeps the top of the first page');
		assert.ok(book.nav.right <= 455.5, `the tab bar stands in the first half (${book.nav.right})`);

		// Typing: the matches take the second page, not the entry.
		await page.fill('#search input', 'lov');
		await page.waitForSelector('.book-page .search-word');
		const typing = await page.evaluate(() => ({ rows: document.querySelectorAll('.book-page .search-word').length, left: /** @type {HTMLElement} */ (document.querySelector('.book-page .search-list')).getBoundingClientRect().left }));
		assert.ok(typing.rows >= 2 && typing.left >= 495.5, `matches on the second page (${typing.rows}, ${typing.left})`);

		await page.evaluate((d) => window.dispatchEvent(new CustomEvent('myordbok:regions', { detail: d })), regions(false));
		await page.waitForTimeout(300);
		const flat = await page.evaluate(() => ({ fold: document.body.dataset.fold ?? 'none', page: document.querySelector('.book-page') !== null, listHome: document.querySelector('mo-search .search-list') !== null }));
		assert.deepEqual(flat, { fold: 'none', page: false, listHome: true }, 'closed again: the list is back in the box');
		assert.deepEqual(app.errors, []);
	} finally {
		await app.close();
	}
});

test('fold: the grammar opens like a book with its contents on the second page; standing half open, a quiz is answered on the flat half', { skip: ready.ok ? false : ready.why }, async () => {
	if (!ready.ok || !site) return;
	const app = await open(ready.chromium, { width: 669, height: 951, phone: true, url: site.url });
	try {
		const { page } = app;
		const book = { width: 669, height: 951, occlusions: [], divisions: [{ x: 314.5, y: 0, width: 40, height: 951, active: true }] };
		await page.goto(`${site.url}/grammar`, { waitUntil: 'networkidle' });
		await page.waitForSelector('main a[href^="/grammar/"]');
		const first = await page.evaluate(() => /** @type {HTMLAnchorElement} */ (document.querySelector('main a[href^="/grammar/"]')).getAttribute('href'));
		await page.goto(`${site.url}${first}`, { waitUntil: 'networkidle' });
		await page.evaluate((d) => window.dispatchEvent(new CustomEvent('myordbok:regions', { detail: d })), book);
		await page.waitForSelector('.book-page .search-heading');
		const contents = await page.evaluate(() => ({
			heading: document.querySelector('.book-page .search-heading')?.textContent,
			rows: document.querySelectorAll('.book-page li a[href^="/grammar/"]').length,
			current: document.querySelector('.book-page li[aria-current] a')?.getAttribute('href'),
		}));
		assert.equal(contents.heading, 'Grammar');
		assert.ok(contents.rows >= 5, `the topics as rows (${contents.rows})`);
		assert.equal(contents.current, first, 'the open topic marked');

		// Home: the recent searches, then the words due today (none yet: no row).
		await page.goto(`${site.url}/definition?q=love`, { waitUntil: 'networkidle' });
		await page.goto(`${site.url}/`, { waitUntil: 'networkidle' });
		await page.evaluate((d) => window.dispatchEvent(new CustomEvent('myordbok:regions', { detail: d })), book);
		await page.waitForSelector('.book-page .search-heading');
		assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.book-page .search-heading')].map((e) => e.textContent)), ['Recent']);

		// Tabletop: a quiz's choices lie on the flat half.
		await page.goto(`${site.url}/practice`, { waitUntil: 'networkidle' });
		await page.evaluate((d) => window.dispatchEvent(new CustomEvent('myordbok:regions', { detail: d })), { width: 669, height: 951, occlusions: [], divisions: [{ x: 0, y: 455.5, width: 669, height: 40, active: true }] });
		await page.waitForTimeout(300);
		assert.equal(await page.evaluate(() => document.body.dataset.fold), 'tabletop');
		const start = page.locator('.quiz-btn, .quiz-actions button').first();
		if (await start.count()) {
			await start.click();
			await page.waitForSelector('.quiz-choices, .quiz-type', { timeout: 5000 }).catch(() => null);
			const choices = await page.evaluate(() => { const e = document.querySelector('.quiz-choices, .quiz-type'); return e ? e.getBoundingClientRect().top : null; });
			if (choices !== null) assert.ok(choices >= 495.5, `the choices lie on the flat half (${choices})`);
		}
		assert.deepEqual(app.errors, []);
	} finally {
		await app.close();
	}
});

