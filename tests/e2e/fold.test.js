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

test('fold: open like a book, the entry is read on the first half and the aside takes the second; flat, the page is one', { skip: ready.ok ? false : ready.why }, async () => {
	if (!ready.ok || !site) return;
	const app = await open(ready.chromium, { width: 951, height: 669, phone: true, url: site.url });
	try {
		const { page } = app;
		await page.goto(`${site.url}/definition?q=love`, { waitUntil: 'networkidle' });
		await page.waitForSelector('.entry p.gloss');
		const regions = (/** @type {boolean} */ active) => ({ width: 951, height: 669, occlusions: [], divisions: [{ x: 455.5, y: 0, width: active ? 40 : 0, height: 669, active }] });
		await page.evaluate((d) => window.dispatchEvent(new CustomEvent('myordbok:regions', { detail: d })), regions(true));
		await page.waitForTimeout(300);
		const book = await page.evaluate(() => {
			const r = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s)).getBoundingClientRect();
			return { fold: document.body.dataset.fold, at: document.body.style.getPropertyValue('--fold-at'), entryRight: r('.entry').right, asideLeft: r('.entry-aside').left, nav: r('.app-nav') };
		});
		assert.equal(book.fold, 'book');
		assert.equal(book.at, '455.5px');
		assert.ok(book.entryRight <= 455.5, `the entry ends before the fold (${book.entryRight})`);
		assert.ok(book.asideLeft >= 495.5, `the aside starts past the gap (${book.asideLeft})`);
		assert.ok(book.nav.right <= 455.5, `the tab bar stands in the first half (${book.nav.right})`);
		await page.evaluate((d) => window.dispatchEvent(new CustomEvent('myordbok:regions', { detail: d })), regions(false));
		await page.waitForTimeout(300);
		assert.equal(await page.evaluate(() => document.body.dataset.fold ?? 'none'), 'none');
		assert.deepEqual(app.errors, []);
	} finally {
		await app.close();
	}
});
