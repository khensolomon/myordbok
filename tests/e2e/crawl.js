// @ts-check
/**
 * The crawl: every page of the app opened at one size, language and theme,
 * and the screen inspected after each for what a reader would call broken:
 * errors logged, a page that scrolls sideways, a placeholder or "undefined"
 * shown as text, a label cut through without an ellipsis, one control on
 * top of another, a button with no name, an image that did not load.
 *
 *   node tests/e2e/crawl.js <width> <height> <name> [en|my] [light|dark] [web|ios|android|desktop]
 *   npm run test:crawl       phone, folding phone open, tablet and desktop,
 *                            English and Myanmar, light and dark; and the
 *                            app's copies — the phone as the iOS app, the
 *                            Mac window wide and compact
 *
 * Signed in (E2E_SESSION, the harness) the workspace's sections are crawled
 * too. Screenshots of every page with a finding, and report.json, go to the
 * system's temporary folder under myordbok-crawl/<name>. Exit code 1 on any
 * finding; 0 and a line when the browser is not there.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { available, open, server } from './harness.js';

const [W, H, NAME, LANG = 'en', SCHEME = 'light', APP = 'web'] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4], process.argv[5], process.argv[6], process.argv[7]];
if (!W || !H || !NAME) throw new Error('crawl: <width> <height> <name> [en|my] [light|dark] [web|ios|android|desktop]');
if (!['en', 'my'].includes(LANG) || !['light', 'dark'].includes(SCHEME)) throw new Error('crawl: the language is en or my, the theme light or dark');
if (!['web', 'ios', 'android', 'desktop'].includes(APP)) throw new Error('crawl: the copy is web, ios, android or desktop');

/** The pages a reader can reach; the workspace's when signed in. */
export const PAGES = [
	'/',
	'/definition?q=love',
	'/definition?q=ချစ်',
	'/definition?q=run',
	'/definition?q=xyzzyq',
	'/definition?q=what%20is%20love',
	'/definition?q=1234',
	'/grammar',
	'/grammar/noun',
	'/grammar/verb',
	'/myanmar-fonts',
	'/practice',
	'/liked',
	'/more',
	'/about',
	'/support',
	'/privacy',
	'/terms',
	'/contact',
	'/offline',
	'/account',
	'/nowhere',
];
export const WORKSPACE = ['overview', 'suggestions', 'searches', 'comments', 'contributions', 'offline', 'ratings', 'questions', 'votes', 'inbox', 'members', 'notices', 'settings', 'tools', 'studio', 'sponsors', 'account'].map((s) => `/workspace?s=${s}`);

/** What the inspection runs in the page. */
export function inspect() {
	/** @type {string[]} */
	const out = [];
	const vis = (/** @type {Element} */ el) => {
		if (!el.isConnected || el.closest('[hidden], details:not([open]) > :not(summary)')) return false;
		const r = el.getBoundingClientRect();
		if (r.width < 1 || r.height < 1) return false;
		const s = getComputedStyle(el);
		return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
	};
	const scroller = document.documentElement.dataset.app ? document.body : document.documentElement;
	if (scroller.scrollWidth > innerWidth + 1) out.push(`page scrolls sideways (${scroller.scrollWidth} > ${innerWidth})`);
	const text = document.body.innerText;
	for (const [re, what] of /** @type {Array<[RegExp, string]>} */ ([
		[/\{[a-z][A-Za-z]*\}/g, 'unfilled placeholder'],
		[/\bundefined\b/g, '"undefined"'],
		[/\bNaN\b/g, '"NaN"'],
		[/\[object Object\]/g, '[object Object]'],
		[/\bnull\b/g, '"null"'],
	])) {
		const m = text.match(re);
		if (m) out.push(`${what}: ${[...new Set(m)].slice(0, 4).join(', ')}`);
	}
	// Clipped text: a leaf with text overflowing its box, not ellipsised.
	for (const el of document.querySelectorAll('body *')) {
		if (el.children.length || !el.textContent?.trim() || !vis(el)) continue;
		const s = getComputedStyle(el);
		// Kept for whoever has the page read aloud, and shown to nobody (a 1px box, clipped).
		if (el.clientWidth <= 1 && el.clientHeight <= 1 && s.position === 'absolute') continue;
		if (el.closest('textarea, pre, code, .segmented')) continue;
		const clipX = el.scrollWidth > el.clientWidth + 2 && /hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis' && el.clientWidth > 0;
		const clipY = el.scrollHeight > el.clientHeight + 3 && /hidden|clip/.test(s.overflowY) && !/-webkit-box/.test(s.display) && el.clientHeight > 0 && s.webkitLineClamp === 'none';
		if (clipX || clipY) out.push(`clipped ${clipX ? 'sideways' : 'at the foot'}: <${el.tagName.toLowerCase()} class="${el.className}"> "${el.textContent.trim().slice(0, 40)}"`);
	}
	// Overlapping controls, judged within one layer: what floats over the page is by design.
	const layer = (/** @type {Element} */ el) => el.closest('.app-nav, .search-bar, .site-header, .site-notices, [role="dialog"], [role="alertdialog"], [role="menu"], .stage, .tray, .app-update, .ws-side, .ws-bar');
	const ctrls = [...document.querySelectorAll('button, input, select, textarea, a[href], [role="tab"], [role="radio"], [role="switch"]')].filter(vis);
	const shown = (/** @type {Element} */ el) => {
		const b = el.getBoundingClientRect();
		let r = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
		for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
			const s = getComputedStyle(p);
			if (/hidden|clip|auto|scroll/.test(s.overflowX + s.overflowY)) {
				const q = p.getBoundingClientRect();
				r = { left: Math.max(r.left, q.left), top: Math.max(r.top, q.top), right: Math.min(r.right, q.right), bottom: Math.min(r.bottom, q.bottom) };
			}
		}
		return r;
	};
	const boxes = ctrls.map((el) => ({ el, r: shown(el), layer: layer(el) })).filter((b) => b.r.right - b.r.left > 1 && b.r.bottom - b.r.top > 1);
	let overlaps = 0;
	for (let i = 0; i < boxes.length && overlaps < 6; i += 1) {
		for (let j = i + 1; j < boxes.length; j += 1) {
			const a = boxes[i];
			const b = boxes[j];
			if (a.el.contains(b.el) || b.el.contains(a.el) || a.layer !== b.layer) continue;
			const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
			const iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
			if (ix > 3 && iy > 3) {
				const name = (/** @type {Element} */ el) => `<${el.tagName.toLowerCase()} class="${el.className}">${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 24)}`;
				out.push(`controls overlap: ${name(a.el)} and ${name(b.el)}`);
				overlaps += 1;
				break;
			}
		}
	}
	// A button or link with nothing to call it.
	for (const el of document.querySelectorAll('button, a[href], [role="button"]')) {
		if (!vis(el)) continue;
		const named = (el.getAttribute('aria-label') ?? '').trim() || (el.getAttribute('title') ?? '').trim() || (el.textContent ?? '').trim() || el.querySelector('img[alt]:not([alt=""])') || el.getAttribute('aria-labelledby');
		if (!named) out.push(`unnamed control: <${el.tagName.toLowerCase()} class="${el.className}">`);
	}
	for (const img of document.querySelectorAll('img')) {
		if (vis(img) && img.complete && img.naturalWidth === 0 && img.getAttribute('src')) out.push(`image did not load: ${img.getAttribute('src')}`);
	}
	return [...new Set(out)];
}

async function main() {
	const ready = await available();
	if (!ready.ok) {
		console.log(`crawl skipped: ${ready.why}`);
		return 0;
	}
	const OUT = join(tmpdir(), 'myordbok-crawl', NAME);
	mkdirSync(OUT, { recursive: true });
	const site = await server();
	const app = await open(ready.chromium, { width: W, height: H, phone: W < 800, lang: LANG, scheme: /** @type {'light' | 'dark'} */ (SCHEME), app: APP === 'web' ? undefined : /** @type {'desktop'} */ (APP), url: site.url });
	const { page, errors } = app;
	page.on('dialog', (d) => d.dismiss().catch(() => {}));
	/** @type {Array<{ page: string, findings: string[] }>} */
	const report = [];
	const pages = process.env.E2E_SESSION ? [...PAGES, ...WORKSPACE] : PAGES;
	try {
		for (const path of pages) {
			errors.length = 0;
			await page.goto(`${site.url}${path}`, { waitUntil: 'networkidle', timeout: 30000 });
			// The page's skeleton gives way to its content; a slow one has a second to.
			await page.waitForFunction(() => !document.querySelector('main#view .page-skeleton'), null, { timeout: 5000 }).catch(() => {});
			await page.waitForTimeout(400);
			const findings = [...(await page.evaluate(inspect)), ...errors];
			if (findings.length) {
				const file = `${path.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'home'}.png`;
				await page.screenshot({ path: join(OUT, file), fullPage: true });
				report.push({ page: path, findings });
				console.log(`✗ ${path}\n    ${findings.join('\n    ')}`);
			} else {
				console.log(`✓ ${path}`);
			}
		}
	} finally {
		await app.close();
		await site.stop();
	}
	writeFileSync(join(OUT, 'report.json'), `${JSON.stringify({ name: NAME, width: W, height: H, lang: LANG, scheme: SCHEME, pages: report }, null, '\t')}\n`);
	console.log(`${NAME}: ${report.length} of ${pages.length} pages with findings; ${OUT}`);
	return report.length ? 1 : 0;
}

if (process.argv[1] && process.argv[1].endsWith('crawl.js')) {
	main().then(
		(code) => process.exit(code),
		(err) => {
			console.error(err instanceof Error ? err.stack ?? err.message : String(err));
			process.exit(1);
		},
	);
}
