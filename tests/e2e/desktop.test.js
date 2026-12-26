// @ts-check
/**
 * The Mac window, end to end (docs/desktop.md): the list column with the
 * search field and its results, the toolbar's sections, the headword's
 * Listen button on every headword, and the compact window (under 600
 * points) with the search field in the toolbar and the list folded.
 *
 *   node --test tests/e2e/desktop.test.js      (npm run test:e2e)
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

/** @param {any} page */
const frame = (page) =>
	page.evaluate(() => {
		const r = (/** @type {string} */ q) => document.querySelector(q)?.getBoundingClientRect() ?? null;
		const list = r('.mac-list');
		const search = r('#search');
		const toolbar = r('.mac-toolbar');
		return {
			compact: document.body.hasAttribute('data-compact'),
			listShown: Boolean(list && list.width > 0),
			searchInList: Boolean(search && list && search.left >= list.left && search.right <= list.right + 1),
			searchInToolbar: Boolean(search && toolbar && search.top >= toolbar.top && search.bottom <= toolbar.bottom + 1),
			sections: [...document.querySelectorAll('.mac-sections a')].map((a) => a.getAttribute('data-route')),
			current: document.querySelector('.mac-sections a[aria-current]')?.getAttribute('data-route') ?? null,
			rows: document.querySelectorAll('.search-list li').length,
			listens: [...document.querySelectorAll('.headword')].filter((h) => h.parentElement?.querySelector('.pronounce')).length,
			headwords: document.querySelectorAll('.headword').length,
			chrome: ['.app-nav', '.site-header', '.site-footer', '.search-bar'].filter((q) => { const b = r(q); return b && b.height > 0; }),
		};
	});

test('desktop: the list column holds the search and its results, the toolbar the sections, and every headword its Listen button', { skip: ready.ok ? false : ready.why }, async () => {
	if (!ready.ok || !site) return;
	const app = await open(ready.chromium, { width: 1100, height: 760, app: 'desktop', url: site.url });
	try {
		await app.page.goto(`${site.url}/definition?q=love%20me`, { waitUntil: 'networkidle' });
		await app.page.waitForSelector('.entry-head');
		let f = await frame(app.page);
		assert.equal(f.compact, false);
		assert.equal(f.listShown, true, 'the list column');
		assert.equal(f.searchInList, true, 'the search field sits in the list column');
		assert.deepEqual(f.sections, ['home', 'grammar', 'practice', 'liked']);
		assert.deepEqual(f.chrome, [], 'the website’s chrome is hidden');
		assert.ok(f.headwords >= 2, `two headwords for "love me", got ${f.headwords}`);
		assert.equal(f.listens, f.headwords, 'a Listen button on every headword');

		await app.page.fill('#search input', 'lov');
		await app.page.waitForSelector('.search-list li');
		f = await frame(app.page);
		assert.ok(f.rows >= 2, 'suggestions as rows of the list');

		await app.page.click('.mac-sections a[data-route="grammar"]');
		await app.page.waitForFunction(() => document.body.dataset.route === 'grammar');
		f = await frame(app.page);
		assert.equal(f.current, 'grammar', 'the section is marked current');
		assert.deepEqual(app.errors, []);
	} finally {
		await app.close();
	}
});

test('desktop: with an entry open the column shows the words around it from the word list on the device; on Home, the recent searches', { skip: ready.ok ? false : ready.why }, async () => {
	if (!ready.ok || !site) return;
	const app = await open(ready.chromium, { width: 1100, height: 760, app: 'desktop', url: site.url });
	try {
		await app.page.goto(`${site.url}/`, { waitUntil: 'networkidle' });
		// The word lists, as a device that has them (data/offline.js keeps them in this store).
		await app.page.evaluate(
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
		await app.page.goto(`${site.url}/definition?q=love`, { waitUntil: 'networkidle' });
		await app.page.waitForSelector('.search-heading');
		const around = await app.page.evaluate(() => ({
			heading: document.querySelector('.search-heading')?.textContent,
			words: [...document.querySelectorAll('.search-around a')].map((a) => a.textContent?.trim()),
			current: document.querySelector('.search-list li[aria-current] a')?.textContent?.trim(),
			foot: document.querySelector('.mac-list-foot')?.textContent,
		}));
		assert.equal(around.heading, 'Around “love”');
		assert.deepEqual(around.words, ['lovable', 'love', 'love affair', 'lovely', 'lover', 'loving', 'low', 'water']);
		assert.equal(around.current, 'love', 'the open word is marked');
		assert.equal(around.foot, '8 English · 2 Myanmar · on this Mac');

		await app.page.click('.mac-sections a[data-route="home"]');
		await app.page.waitForSelector('.search-recent');
		const home = await app.page.evaluate(() => ({ around: document.querySelectorAll('.search-around').length, homeRecent: getComputedStyle(/** @type {Element} */ (document.querySelector('.home-recent'))).display }));
		assert.equal(home.around, 0, 'no neighbours on Home');
		assert.equal(home.homeRecent, 'none', 'Home drops its own Recent: the column has it');
		assert.deepEqual(app.errors, []);
	} finally {
		await app.close();
	}
});

test('desktop: a compact window folds the list and moves the search into the toolbar', { skip: ready.ok ? false : ready.why }, async () => {
	if (!ready.ok || !site) return;
	const app = await open(ready.chromium, { width: 520, height: 560, app: 'desktop', url: site.url });
	try {
		await app.page.goto(`${site.url}/definition?q=love`, { waitUntil: 'networkidle' });
		await app.page.waitForSelector('.entry-head');
		let f = await frame(app.page);
		assert.equal(f.compact, true);
		assert.equal(f.listShown, false, 'the list is folded');
		assert.equal(f.searchInToolbar, true, 'the search field sits in the toolbar');
		assert.equal(f.listens, f.headwords);

		// Typing a word and pressing Enter: the page changes and the popover closes over it.
		await app.page.fill('#search input', 'water');
		await app.page.waitForSelector('.search-list li');
		await app.page.keyboard.press('Enter');
		await app.page.waitForFunction(() => location.search.includes('q=water') && document.querySelector('.entry-head'));
		await app.page.waitForTimeout(600);
		assert.equal(await app.page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.search-list')).hidden), true, 'the popover is closed after Enter');

		await app.page.setViewportSize({ width: 1000, height: 700 });
		await app.page.waitForFunction(() => !document.body.hasAttribute('data-compact'));
		f = await frame(app.page);
		assert.equal(f.listShown, true, 'the list comes back when the window grows');
		assert.equal(f.searchInList, true);
		assert.deepEqual(app.errors, []);
	} finally {
		await app.close();
	}
});
