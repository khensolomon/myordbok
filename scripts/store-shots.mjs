#!/usr/bin/env node
/**
 * Store screenshots, taken of the app itself: the tauri build (dist/tauri),
 * served here and shown in Chromium as each device shows it, its server
 * answering through --from. The app's native side is stood in for: the
 * store's products, the haptics and the back swipe answer as on a phone,
 * and nothing leaves for a store.
 *
 *   make store-shots            (the local server, with a real build loaded:
 *                                make data-local FILE=…/build/myordbok.sql)
 *   node scripts/store-shots.mjs [--from http://localhost:8787] [--only play-phone]
 *
 * The live server is reachable from a home connection; from GitHub's
 * runners Cloudflare answers with a challenge page, so the shots are taken
 * on a machine of one's own (and the Mac's shots on a Mac, for its fonts).
 * Playwright is not a dependency of MyOrdbok:
 * PLAYWRIGHT names its module (as scripts/splash.js). Play takes phones at
 * 9:16 and tablets at 9:16 or 16:9; the App Store takes the 6.9" iPhone and
 * the 13" iPad sizes.
 *
 * Each screen (SCREENS) is taken of the app at the device's size, then set
 * on a page of the store's size in one of the app's colours, in a drawn
 * device, under a caption from store/captions.json (FRAMES): the cover is
 * the app's name and promise over Home. The raw screens stay in
 * dist/store-raw. The captions use Charter and Inter, installed where this
 * runs; the Myanmar is the app's own font.
 *
 * Writes, for each set below, store/<store>/<language>/<set folder>/NN-<frame>.png,
 * and Play's feature graphic (store/play/en-US/featureGraphic/feature.png);
 * scripts/play-listing.js and scripts/app-store.js send them.
 */
import { createServer } from 'node:http';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');

const ROOT = new URL('..', import.meta.url).pathname;
const DIST = join(ROOT, 'dist/tauri');
const option = (/** @type {string} */ name) => {
	const i = process.argv.indexOf(name);
	return i > -1 ? process.argv[i + 1] : undefined;
};
const FROM = option('--from') ?? 'http://localhost:8787';
const ONLY = option('--only');

const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

/**
 * Each set: the store's folder, the screen in CSS pixels and its scale
 * (the image is their product), and the phone it says it is.
 */
const SETS = [
	{ id: 'play-phone', dir: 'play/en-US/phoneScreenshots', width: 360, height: 640, scale: 3, agent: ANDROID, mobile: true, device: 'android', inset: 24 },
	{ id: 'play-tablet-7', dir: 'play/en-US/sevenInchScreenshots', width: 600, height: 1067, scale: 2, agent: ANDROID.replace(' Mobile', ''), mobile: true, device: 'tablet', inset: 24 },
	{ id: 'play-tablet-10', dir: 'play/en-US/tenInchScreenshots', width: 1120, height: 630, scale: 2, agent: ANDROID.replace(' Mobile', ''), mobile: true, device: 'tablet', inset: 24 },
	{ id: 'ios-phone', dir: 'app-store/en-US/iphone-6.9', width: 440, height: 956, scale: 3, agent: IPHONE, mobile: true, device: 'iphone', inset: 59 },
	{ id: 'ios-tablet', dir: 'app-store/en-US/ipad-13', width: 1032, height: 1376, scale: 2, agent: IPAD, mobile: true, device: 'tablet', inset: 24 },
	{ id: 'ios-duo-outer', dir: 'app-store/en-US/iphone-duo-outer', width: 466, height: 678, scale: 3, agent: IPHONE, mobile: true, device: 'iphone', inset: 59, frames: ['cover', 'search', 'meanings', 'practice', 'dark'] },
	{ id: 'ios-duo-inner', dir: 'app-store/en-US/iphone-duo-inner', width: 669, height: 951, scale: 3, agent: IPHONE, mobile: true, device: 'duo', inset: 24, frames: ['cover', 'book', 'meanings', 'myanmar', 'dark'] },
	// The Mac: the window's content at 1440 × 900 points (2880 × 1800, one of the
	// sizes the App Store takes for a Mac). The page says it is a Mac without a
	// touch screen, so the splash marks the platform desktop and the window's
	// frame is drawn (app/core/desktop.js); the traffic lights, which macOS
	// draws, are stood in for by three dots for the shot.
	{ id: 'mac', dir: 'app-store/en-US/mac', width: 1440, height: 900, scale: 2, agent: MAC, mobile: false, device: 'mac', inset: 0, frames: ['mac', 'search', 'meanings', 'myanmar', 'practice', 'dark'] },
	// For App Review of the in-app purchases: where they are offered (not a
	// store page; uploaded on each purchase's page in App Store Connect).
	{ id: 'ios-review', dir: 'app-store/review', width: 440, height: 956, scale: 3, agent: IPHONE, mobile: true, device: 'iphone', inset: 59, raw: true, frames: ['support'] },
];

/**
 * The screens, as the app shows them: each a page of the app with what is
 * done on it. The stores' pictures are made of these (FRAMES below).
 * @type {{ name: string, path: string, dark?: boolean, only?: boolean, act?: (page: import('playwright').Page) => Promise<void> }[]}
 */
const SCREENS = [
	{ name: 'home', path: '/' },
	{ name: 'english', path: '/definition?q=love' },
	{ name: 'myanmar', path: '/definition?q=%E1%80%81%E1%80%BB%E1%80%85%E1%80%BA' },
	{
		name: 'suggest',
		path: '/',
		act: async (page) => {
			await page.locator('input[type="search"]').first().click();
			await page.keyboard.type('lov', { delay: 60 });
			await page.waitForTimeout(1500);
		},
	},
	{ name: 'related', path: '/definition?q=love', act: (page) => page.evaluate(() => document.querySelector('.related-family, .related-list')?.scrollIntoView({ block: 'center' })).then(() => page.waitForTimeout(600)) },
	// Listen, as it plays: the button in its playing state (no sound is made here).
	{ name: 'listen', path: '/definition?q=love', act: (page) => page.evaluate(() => document.querySelector('.entry-head .pronounce')?.setAttribute('data-state', 'playing')).then(() => page.waitForTimeout(300)) },
	{
		name: 'practice',
		path: '/definition?q=water',
		act: async (page) => {
			await page.locator('button', { hasText: /^Start$/ }).first().click({ timeout: 8000 });
			await page.waitForTimeout(1200);
			await page.evaluate(() => document.querySelector('.quiz, [class*="quiz"]')?.scrollIntoView({ block: 'center' }));
			await page.waitForTimeout(600);
		},
	},
	{ name: 'grammar', path: '/grammar' },
	{ name: 'dark', path: '/definition?q=water', dark: true },
	// The phone open like a book (docs/fold.md): the fold reported as the Duo's simulator reports it.
	{
		name: 'book',
		path: '/definition?q=love',
		act: async (page) => {
			await page.evaluate(() => window.dispatchEvent(new CustomEvent('myordbok:regions', { detail: { width: innerWidth, height: innerHeight, occlusions: [], divisions: [{ x: innerWidth / 2 - 20, y: 0, width: 40, height: innerHeight, active: true }] } })));
			await page.waitForTimeout(800);
		},
	},
	{
		name: 'support',
		path: '/more',
		only: true,
		act: async (page) => {
			await page.waitForSelector('.support-price:not([disabled])', { timeout: 8000 });
			await page.evaluate(() => document.querySelector('.support-price')?.closest('section, .you-group, .you-card')?.scrollIntoView({ block: 'center' }));
			await page.waitForTimeout(600);
		},
	},
];

/**
 * The stores' pictures, in order: each a screen on a page of the store's
 * size, in one of the app's colours, under its caption (store/captions.json).
 * The cover is the app's name and its promise over Home. A set may name
 * its own frames (SETS); the review set shows the screen alone.
 * @type {{ name: string, screen: string, hue: string, tilt?: number, dark?: boolean, cover?: boolean }[]}
 */
const FRAMES = [
	{ name: 'cover', screen: 'home', hue: '#2a5fa8', cover: true },
	{ name: 'search', screen: 'suggest', hue: '#1f6f6a', tilt: -3 },
	{ name: 'meanings', screen: 'english', hue: '#3b4a9c', tilt: 2 },
	{ name: 'myanmar', screen: 'myanmar', hue: '#8a3b4a', tilt: -2 },
	{ name: 'listen', screen: 'listen', hue: '#8a5a22' },
	{ name: 'practice', screen: 'practice', hue: '#2f6b3f', tilt: 2 },
	{ name: 'dark', screen: 'dark', hue: '#3c4452', dark: true },
	// Taken by one set only: the phone open like a book, the Mac's window, the review's.
	{ name: 'book', screen: 'book', hue: '#1f6f6a' },
	{ name: 'mac', screen: 'english', hue: '#2a5fa8' },
	{ name: 'support', screen: 'support', hue: '#2a5fa8' },
];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
const server = createServer(async (req, res) => {
	const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
	for (const file of [join(DIST, path), join(DIST, 'index.html')]) {
		try {
			const body = await readFile(file);
			res.writeHead(200, { 'content-type': TYPES[/** @type {keyof TYPES} */ (extname(file))] ?? 'application/octet-stream' });
			return res.end(body);
		} catch {
			// The app's own paths (/definition, …) are its page.
		}
	}
	res.writeHead(404).end();
});
await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(null)));
const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
const index = await readFile(join(DIST, 'index.html'), 'utf8');
const API = /<meta name="mo-api" content="([^"]+)">/.exec(index)?.[1];
if (!API) throw new Error('dist/tauri/index.html names no server (mo-api): build it with --target tauri --api …');

const browser = await chromium.launch();
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE' };
const captions = JSON.parse(await readFile(join(ROOT, 'store/captions.json'), 'utf8'));
const RAW = join(ROOT, 'dist/store-raw');
await mkdir(RAW, { recursive: true });
let failed = 0;
for (const set of SETS.filter((s) => !ONLY || s.id === ONLY)) {
	const out = join(ROOT, 'store', set.dir);
	await rm(out, { recursive: true, force: true });
	await mkdir(out, { recursive: true });
	const frames = (set.frames ?? FRAMES.filter((f) => !['book', 'mac', 'support'].includes(f.name)).map((f) => f.name)).map((name) => {
		const frame = FRAMES.find((f) => f.name === name);
		if (!frame) throw new Error(`${set.id}: no frame "${name}"`);
		return frame;
	});
	for (const [i, frame] of frames.entries()) {
		const screen = SCREENS.find((s) => s.name === frame.screen);
		if (!screen) throw new Error(`${frame.name}: no screen "${frame.screen}"`);
		const geometry = set.raw ? null : layout(set, frame);
		// The screen is taken taller than the device's where the page shows more of it (it runs off the foot of the page).
		const height = geometry ? Math.max(set.height, Math.ceil(geometry.screenHeight)) : set.height;
		const ctx = await browser.newContext({ viewport: { width: set.width, height }, deviceScaleFactor: set.scale, isMobile: set.mobile, hasTouch: set.mobile, userAgent: set.agent, colorScheme: screen.dark ? 'dark' : 'light' });
		await ctx.route(`${API}/**`, async (route) => {
			const req = route.request();
			if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
			const u = new URL(req.url());
			// As the app's native requests go: no browser's Sec-Fetch-*, Origin or
			// Referer, only what the app sets (X-MyOrdbok-App).
			const headers = Object.fromEntries(Object.entries(req.headers()).filter(([k]) => !/^(sec-fetch-|origin$|referer$)/.test(k)));
			const res = await route.fetch({ url: FROM + u.pathname + u.search, headers });
			await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
		});
		await ctx.addInitScript(() => {
			const products = [
				{ productId: 'supporter', title: 'Supporter', formattedPrice: '$2.99' },
				{ productId: 'tip_small', title: 'Small tip', formattedPrice: '$0.99' },
				{ productId: 'tip_medium', title: 'Kind tip', formattedPrice: '$4.99' },
				{ productId: 'tip_large', title: 'Generous tip', formattedPrice: '$9.99' },
			];
			/** @type {any} */ (window).__TAURI__ = {
				http: { fetch: (/** @type {any} */ u, /** @type {any} */ i) => fetch(u, i) },
				opener: { openUrl: async () => {} },
				// The website's links the app was opened with (deep-link): none.
				event: { listen: async () => () => {} },
				core: {
					invoke: async (/** @type {string} */ cmd) => (cmd === 'plugin:iap|get_products' ? { products } : cmd === 'plugin:iap|restore_purchases' ? { purchases: [] } : cmd === 'check_update' ? { latest: '', newer: false } : null),
					addPluginListener: async () => ({ unregister() {} }),
				},
			};
			try {
				localStorage.setItem('mo:usage-counts', 'off');
				localStorage.setItem('mo:recent', JSON.stringify(['beautiful', 'ချစ်', 'light', 'happy', 'river']));
			} catch {
				// A screenshot without them still shows the app.
			}
		});
		// The device's status bar is drawn on the page (framed); the app keeps the room for it from the start, as on the device.
		if (set.inset && !set.raw) await ctx.addInitScript((/** @type {number} */ inset) => document.addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: `:root { --safe-t: ${inset}px !important; }` }))), set.inset);
		const page = await ctx.newPage();
		const errors = /** @type {string[]} */ ([]);
		page.on('pageerror', (e) => errors.push(e.message));
		await page.goto(`http://127.0.0.1:${port}${screen.path}`, { waitUntil: 'networkidle' });
		await page.evaluate(() => document.querySelector('.app-splash')?.remove());
		if (set.device === 'mac') {
			await page.addStyleTag({
				content: `.mac-lights:not(.mac-lights-toolbar)::before, body:is([data-list-folded], [data-compact]) .mac-lights-toolbar::before { content: ""; position: absolute; top: 20px; left: 20px; width: 12px; height: 12px; border-radius: 50%; background: #ff5f57; box-shadow: 20px 0 0 #febc2e, 40px 0 0 #28c840; }
				.mac-lights { position: relative; }`,
			});
		}
		await page.waitForTimeout(1200);
		if (screen.act) await screen.act(page).catch((/** @type {Error} */ e) => errors.push(`the steps: ${e.message.split('\n')[0]}`));
		const file = join(out, `${String(i + 1).padStart(2, '0')}-${frame.name}.png`);
		if (set.raw || !geometry) {
			await page.screenshot({ path: file });
		} else {
			const raw = join(RAW, `${set.id}-${frame.name}.png`);
			await page.screenshot({ path: raw });
			const caption = captions[frame.name];
			if (!caption) throw new Error(`store/captions.json has no caption for ${frame.name}`);
			await writeFile(join(RAW, 'page.html'), framed(set, frame, caption, raw, geometry));
			const sheet = await browser.newPage({ viewport: { width: set.width * set.scale, height: set.height * set.scale }, deviceScaleFactor: 1 });
			await sheet.goto(`file://${join(RAW, 'page.html')}`, { waitUntil: 'networkidle' });
			await sheet.evaluate(() => document.fonts.ready);
			await sheet.screenshot({ path: file });
			await sheet.close();
		}
		if (errors.length) {
			failed++;
			console.error(`${set.id} ${frame.name}: ${errors.join('; ')}`);
		}
		console.log(file.replace(ROOT, ''));
		await ctx.close();
	}
}
if (!ONLY || ONLY === 'play-feature') await playFeature(browser);
await browser.close();
server.close();
if (failed) process.exit(1);

// ---------------------------------------------------------------- the pages

/** @param {string} s */
function esc(s) {
	return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
}
/** A caption's words, with *these* in the accent colour. @param {string} s */
function lit(s) {
	return esc(s).replace(/\*([^*]+)\*/g, '<span class="lit">$1</span>');
}
/** A colour lightened (+) or darkened (−) by a share. @param {string} hex @param {number} by */
function shade(hex, by) {
	const n = parseInt(hex.slice(1), 16);
	const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(by > 0 ? v + (255 - v) * by : v * (1 + by)));
	return `#${c.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Where the device sits on a page, and how much of the screen shows: the
 * numbers framed() draws by, and the screen's height to take.
 * @param {typeof SETS[number]} set @param {typeof FRAMES[number]} frame
 */
function layout(set, frame) {
	const W = set.width * set.scale;
	const H = set.height * set.scale;
	const wide = W > H;
	const phone = set.device === 'iphone' || set.device === 'android';
	const mac = set.device === 'mac';
	// The device's width on the page, and its bezel.
	const share = frame.cover ? (phone ? 0.66 : 0.8) : wide ? 0.86 : phone ? 0.76 : 0.86;
	const dw = W * share;
	const pad = mac ? 0 : dw * (phone ? 0.0225 : set.device === 'duo' ? 0.02 : 0.016);
	const top = frame.cover ? H * (wide ? 0.5 : 0.62) : H * (wide ? 0.27 : 0.245);
	const tilt = mac || wide ? 0 : (frame.tilt ?? 0) * (phone ? 1 : 0.4);
	const scale = (dw - pad * 2) / set.width;
	// The screen runs off the foot of the page, at any tilt, or the frame shows under it.
	const screenHeight = (H - top - pad) / scale + Math.tan((Math.abs(tilt) * Math.PI) / 180) * dw / scale + 8;
	return { W, H, wide, phone, mac, dw, pad, top, tilt, scale, screenHeight };
}

/**
 * A store page: the caption over the device, the screen in it; the cover
 * the app's name and promise, with a few words of the dictionary faint
 * behind, in both scripts.
 * @param {typeof SETS[number]} set @param {typeof FRAMES[number]} frame
 * @param {{ title: string, line: string }} caption
 * @param {string} shot  the screen's PNG, a path
 * @param {ReturnType<typeof layout>} g
 */
function framed(set, frame, caption, shot, g) {
	const { W, H, wide, phone, mac, dw, pad, top, tilt, scale } = g;
	const u = Math.min(W / 1320, H / 2868) * (phone ? 1 : wide ? 1.6 : 1.2);
	const px = (/** @type {number} */ n) => `${(n * u).toFixed(1)}px`;
	const dark = Boolean(frame.dark);
	const ground = dark
		? `radial-gradient(120% 80% at 50% 0%, ${shade(frame.hue, -0.3)} 0%, ${shade(frame.hue, -0.62)} 50%, ${shade(frame.hue, -0.8)} 100%)`
		: `radial-gradient(120% 80% at 50% 0%, ${shade(frame.hue, 0.16)} 0%, ${shade(frame.hue, -0.14)} 48%, ${shade(frame.hue, -0.46)} 100%)`;
	const android = set.device === 'android';
	const radius = mac ? dw * 0.012 : dw * (phone ? (android ? 0.11 : 0.153) : set.device === 'duo' ? 0.07 : 0.05);
	const hole = android ? { top: dw * 0.055, height: dw * 0.045 } : { top: dw * 0.047, height: dw * 0.073 };
	const level = hole.top + hole.height / 2 - pad;
	const inset = (set.inset ?? 0) * scale;
	const ink = dark ? '#f2f2f5' : '#111';
	const status = mac
		? ''
		: android
			? `<div class="sb"><span>12:30</span><svg viewBox="0 0 120 34"><g fill="${ink}"><path d="M14 30 1 13a19 19 0 0 1 26 0z"/><path d="M58 31V3L30 31z"/><rect x="74" y="1" width="18" height="32" rx="3"/><rect x="79" y="-2" width="8" height="5" rx="1"/></g></svg></div>`
			: `<div class="sb"><span>9:41</span><svg viewBox="0 0 120 34"><g fill="${ink}"><rect x="0" y="22" width="9" height="12" rx="2"/><rect x="13" y="15" width="9" height="19" rx="2"/><rect x="26" y="8" width="9" height="26" rx="2"/><rect x="39" y="1" width="9" height="33" rx="2"/><rect x="64" y="5" width="48" height="26" rx="8" fill="none" stroke="${ink}" stroke-width="3"/><rect x="69" y="10" width="36" height="16" rx="4"/></g></svg></div>`;
	const device = `<div class="dev"><div class="scr">${status}<img src="file://${shot}" alt=""></div></div>`;
	const pairs = [['love', 'အချစ်'], ['water', 'ရေ'], ['book', 'စာအုပ်'], ['home', 'အိမ်'], ['rain', 'မိုး'], ['learn', 'သင်ယူသည်'], ['friend', 'သူငယ်ချင်း'], ['light', 'အလင်း'], ['sea', 'ပင်လယ်']];
	let body = '';
	if (frame.cover) {
		// Each line a run of the pairs, begun at a different one, like lines of a page.
		const wall = pairs.slice(0, 7).map((_, i) => `<div class="ln" style="--i:${i}">${[...pairs.slice(i), ...pairs.slice(0, i)].map(([en, my]) => `<b>${en}</b> <span class="my">${my}</span>`).join('<i>·</i>')}</div>`).join('');
		body = `<div class="top"><img src="file://${join(ROOT, 'app/static/icons/icon-512.png')}" alt=""><div class="name">MyOrdbok</div><h1>${lit(caption.title)}</h1><h2>${lit(caption.line)}</h2></div><div class="wall">${wall}</div>${device}`;
	} else {
		body = `<div class="cap"><h1>${lit(caption.title)}</h1><p>${lit(caption.line)}</p></div>${device}`;
	}
	const font = `<style>@font-face{font-family:"Noto Sans Myanmar";src:url("file://${join(ROOT, 'app/static/fonts/NotoSansMyanmar-400.woff2')}") format("woff2");font-weight:400}@font-face{font-family:"Noto Sans Myanmar";src:url("file://${join(ROOT, 'app/static/fonts/NotoSansMyanmar-600.woff2')}") format("woff2");font-weight:600}</style>`;
	const bezel = mac
		? `background:#0d0d10;box-shadow:0 0 0 ${px(2)} rgba(255,255,255,.14),0 ${px(70)} ${px(140)} rgba(0,0,0,.5),0 ${px(24)} ${px(48)} rgba(0,0,0,.32)`
		: `background:#0d0d10;box-shadow:0 0 0 ${px(3)} #34343b,0 0 0 ${px(5)} #0b0b0d,0 ${px(60)} ${px(120)} rgba(0,0,0,.45),0 ${px(20)} ${px(40)} rgba(0,0,0,.3)`;
	return `<!doctype html><html><head><meta charset="utf-8">${font}<style>
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
body{position:relative;background:${ground};font-family:"Inter Display","Inter",sans-serif;color:#f4f6fa}
body::before{content:"";position:absolute;inset:0;pointer-events:none;opacity:.18;mix-blend-mode:overlay;
 background:repeating-linear-gradient(0deg,rgba(255,255,255,.10) 0 1px,transparent 1px ${px(4)}),repeating-linear-gradient(90deg,rgba(0,0,0,.14) 0 1px,transparent 1px ${px(5)})}
.lit{color:#f3c86b}
.my{font-family:"Noto Sans Myanmar",sans-serif}
.cap{position:absolute;left:${px(90)};right:${px(90)};top:${H * (wide ? 0.04 : 0.06)}px;height:${H * (wide ? 0.2 : 0.17)}px;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center}
.cap h1{margin:0;font-family:"Bitstream Charter",Charter,Georgia,serif;font-weight:700;font-size:${px(wide ? 96 : 124)};line-height:1.03;letter-spacing:-.02em;text-wrap:balance;max-width:${px(1200)}}
.cap p{margin:${px(wide ? 18 : 30)} 0 0;max-width:${px(1080)};font-weight:500;font-size:${px(wide ? 38 : 48)};line-height:1.3;color:rgba(244,246,250,.78);text-wrap:balance}
.dev{position:absolute;left:${(W - dw) / 2}px;top:${top}px;width:${dw}px;height:${H}px;padding:${pad}px;box-sizing:border-box;border-radius:${radius}px;${bezel};transform:rotate(${tilt}deg);transform-origin:50% 0}
${phone && !android ? `.dev::after{content:"";position:absolute;left:50%;top:${hole.top}px;width:${dw * 0.255}px;height:${hole.height}px;margin-left:${-dw * 0.1275}px;border-radius:99px;background:#000}` : ''}
${phone && android ? `.dev::after{content:"";position:absolute;left:50%;top:${hole.top}px;width:${hole.height}px;height:${hole.height}px;margin-left:${-dw * 0.0225}px;border-radius:50%;background:#000;box-shadow:0 0 0 ${dw * 0.004}px #1c1c22}` : ''}
.scr{position:relative;width:100%;height:100%;border-radius:${Math.max(0, radius - pad)}px;overflow:hidden;background:#000}
.sb{position:absolute;left:0;right:0;top:0;z-index:1;height:${phone ? level * 2 : inset}px;display:flex;align-items:center;justify-content:space-between;padding:0 ${phone ? dw * 0.088 : dw * 0.035}px;box-sizing:border-box;font:${android ? 500 : 600} ${phone ? dw * (android ? 0.04 : 0.047) : dw * 0.018}px "Inter",sans-serif;color:${ink}}
.sb svg{height:${phone ? dw * 0.035 : dw * 0.014}px}
.scr img{display:block;width:100%;height:auto}
.top{position:absolute;left:0;right:0;top:${H * (wide ? 0.05 : 0.055)}px;display:flex;flex-direction:column;align-items:center;text-align:center}
.top img{width:${px(wide ? 120 : 170)};height:${px(wide ? 120 : 170)};border-radius:${px(wide ? 28 : 40)};box-shadow:0 ${px(18)} ${px(40)} rgba(0,0,0,.35)}
.name{margin-top:${px(34)};font-size:${px(38)};font-weight:600;letter-spacing:.32em;text-transform:uppercase;color:#f3c86b}
.top h1{margin:${px(30)} 0 0;font-family:"Bitstream Charter",Charter,Georgia,serif;font-weight:700;font-size:${px(wide ? 104 : 128)};line-height:1;letter-spacing:-.01em}
.top h2{margin:${px(24)} 0 0;font-weight:500;font-size:${px(wide ? 40 : 56)};line-height:1.2;color:rgba(244,246,250,.82)}
.wall{position:absolute;left:${-W * 0.12}px;right:${-W * 0.12}px;top:${H * (wide ? 0.3 : 0.36)}px;transform:rotate(-6deg);display:flex;flex-direction:column;gap:${px(26)};
 -webkit-mask-image:linear-gradient(90deg,transparent 4%,#000 22%,#000 78%,transparent 96%)}
.ln{white-space:nowrap;font-size:${px(56)};line-height:1.55;opacity:calc(.42 - var(--i) * .04);margin-inline-start:calc(var(--i) * ${px(-120)});font-family:"Bitstream Charter",Charter,Georgia,serif}
.ln b{font-weight:700}
.ln i{font-style:normal;margin:0 ${px(28)};opacity:.5}
.ln .my{margin-left:${px(18)};font-size:${px(50)}}
</style></head><body>${body}</body></html>`;
}

/**
 * Play's feature graphic, 1024 × 500, in the cover's colours: the icon and the
 * name on the left over a few words of the dictionary, faint; an entry on the
 * right, in a phone cut by the foot of the picture.
 * @param {import('playwright').Browser} browser
 */
async function playFeature(browser) {
	const raw = join(RAW, 'play-phone-meanings.png');
	let shot = raw;
	try {
		await readFile(raw);
	} catch {
		shot = join(RAW, 'ios-phone-meanings.png');
		await readFile(shot).catch(() => {
			throw new Error('the feature graphic needs the phone\'s entry screen: run play-phone or ios-phone first');
		});
	}
	const hue = FRAMES[0].hue;
	const pairs = [['love', 'အချစ်'], ['water', 'ရေ'], ['book', 'စာအုပ်'], ['home', 'အိမ်'], ['rain', 'မိုး'], ['learn', 'သင်ယူသည်']];
	const wall = pairs.map((_, i) => `<div class="ln" style="--i:${i}">${[...pairs.slice(i), ...pairs.slice(0, i)].map(([en, my]) => `<b>${en}</b> <span class="my">${my}</span>`).join('<i>·</i>')}</div>`).join('');
	const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:"Noto Sans Myanmar";src:url("file://${join(ROOT, 'app/static/fonts/NotoSansMyanmar-400.woff2')}") format("woff2")}
html,body{margin:0;width:1024px;height:500px;overflow:hidden}
body{position:relative;background:radial-gradient(90% 130% at 25% 0%, ${shade(hue, 0.16)} 0%, ${shade(hue, -0.14)} 50%, ${shade(hue, -0.46)} 100%);font-family:"Inter Display","Inter",sans-serif;color:#f4f6fa}
.wall{position:absolute;left:-60px;top:70px;width:760px;transform:rotate(-6deg);display:flex;flex-direction:column;gap:6px;-webkit-mask-image:linear-gradient(90deg,transparent 0%,#000 15%,#000 60%,transparent 80%)}
.ln{white-space:nowrap;font-size:30px;line-height:1.5;opacity:calc(.2 - var(--i) * .025);margin-left:calc(var(--i) * -40px);font-family:"Bitstream Charter",Charter,serif}
.my{font-family:"Noto Sans Myanmar",sans-serif;margin-left:8px;font-size:26px}
.ln i{font-style:normal;margin:0 14px;opacity:.5}
.l{position:absolute;left:70px;top:110px;display:flex;flex-direction:column;gap:14px}
.l img{width:92px;height:92px;border-radius:22px;box-shadow:0 10px 26px rgba(0,0,0,.35)}
.l .name{font-size:18px;font-weight:600;letter-spacing:.32em;text-transform:uppercase;color:#f3c86b}
.l h1{margin:0;font-family:"Bitstream Charter",Charter,serif;font-weight:700;font-size:54px;line-height:1.05}
.l p{margin:0;font-size:22px;font-weight:500;color:rgba(244,246,250,.82)}
.dev{position:absolute;right:90px;top:60px;width:300px;height:640px;padding:7px;box-sizing:border-box;border-radius:34px;background:#0d0d10;transform:rotate(4deg);transform-origin:50% 0;
 box-shadow:0 0 0 2px #34343b,0 0 0 4px #0b0b0d,0 30px 60px rgba(0,0,0,.45)}
.dev::after{content:"";position:absolute;left:50%;top:14px;width:76px;height:22px;margin-left:-38px;border-radius:99px;background:#000}
.scr{width:100%;height:100%;border-radius:27px;overflow:hidden;background:#000}
.scr img{display:block;width:100%;height:auto}
</style></head><body><div class="wall">${wall}</div><div class="l"><img src="file://${join(ROOT, 'app/static/icons/icon-512.png')}" alt=""><div class="name">MyOrdbok</div><h1>English ⇄ Myanmar</h1><p>Every word, free, with no ads</p></div>
<div class="dev"><div class="scr"><img src="file://${shot}" alt=""></div></div></body></html>`;
	await writeFile(join(RAW, 'feature.html'), html);
	const page = await browser.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
	await page.goto(`file://${join(RAW, 'feature.html')}`, { waitUntil: 'networkidle' });
	await page.evaluate(() => document.fonts.ready);
	await mkdir(join(ROOT, 'store/play/en-US/featureGraphic'), { recursive: true });
	const file = join(ROOT, 'store/play/en-US/featureGraphic/feature.png');
	await page.screenshot({ path: file });
	await page.close();
	console.log(file.replace(ROOT, ''));
}
