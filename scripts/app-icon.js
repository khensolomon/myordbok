#!/usr/bin/env node
// @ts-check
/**
 * The app's icon, one design for iOS, Android and the stores: the white "M"
 * on MyOrdbok blue (#318ed7). The "M" is the path in src-tauri/app-icon.svg.
 *
 *   node scripts/app-icon.js render [--apply]
 *     src-tauri/app-icon.svg, .png    1024 px, full-bleed, for `tauri icon`:
 *                                     the iOS icon (iOS rounds the corners)
 *                                     and Android 7's pictures
 *     store/play/en-US/icon/icon.png  512 px, Play's icon (Play rounds it)
 *     src-tauri/app-icon.icns         the Mac's icon (tauri.macos.conf.json
 *                                     names it). macOS before 26 rounds
 *                                     nothing: the picture itself is the
 *                                     rounded square of Apple's grid (824 of
 *                                     1024, a squircle) with its shadow, at
 *                                     every size of the .icns, written here
 *                                     (the format is a list of PNGs).
 *     Needs Playwright, named by PLAYWRIGHT (as scripts/splash.js).
 *
 *   node scripts/app-icon.js install android [--apply]
 *     Android's launcher icon as an adaptive icon, into the project tauri
 *     made (src-tauri/gen/android), after `tauri icon`: one design in
 *     layers, the phone cutting it to its own shape (circle, squircle,
 *     rounded square, teardrop) and, from Android 13, tinting it with the
 *     wallpaper's colours (themed icons).
 *       background   the blue (res/values/ic_launcher_background.xml)
 *       foreground   the white "M", a vector drawable (sharp at every
 *                    density), inside the 66 dp circle every mask keeps of
 *                    the 108 dp layer (res/drawable/ic_launcher_foreground.xml)
 *       monochrome   the same "M", for themed icons
 *     and res/mipmap-anydpi-v26/ic_launcher{,_round}.xml naming them.
 *
 * The full-bleed pictures are the adaptive layer's visible middle (72 of
 * 108 units), so the "M" is the same size everywhere.
 *
 * Without --apply it says what it would do and changes nothing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RES = join(ROOT, 'src-tauri/gen/android/app/src/main/res');
const BLUE = '#318ed7';
/** The "M"'s width on the 108 dp layer: inside the 66 dp safe circle. */
const M_WIDTH = 44;
/** The path's own box (units of app-icon.svg's path), and its optical centre. */
const PATH_WIDTH = 838.35;
const PATH_CENTRE = [516.57, 551.95];
/** The "M" sits a little below the middle, as on the iOS icon. */
const LOWER = 0.6;

const apply = process.argv.includes('--apply');

/** @param {string} message @returns {never} */
function fail(message) {
	console.error(`app-icon: ${message}`);
	process.exit(1);
}

/** @param {string} path @param {string | Buffer} content */
function write(path, content) {
	console.log(`${apply ? 'write' : 'would write'} ${relative(ROOT, path)}`);
	if (!apply) return;
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

const SVG = join(ROOT, 'src-tauri/app-icon.svg');
const source = readFileSync(SVG, 'utf8');
const d = /<path[^>]* d="([^"]+)"/.exec(source)?.[1];
if (!d) fail('src-tauri/app-icon.svg has no path for the "M"');

const scale = M_WIDTH / PATH_WIDTH;
const tx = 54 - PATH_CENTRE[0] * scale;
const ty = 54 + LOWER - PATH_CENTRE[1] * scale;

/** The 108-unit layer as SVG: the "M" in white, on blue or on nothing. */
const layer = (/** @type {boolean} */ withBlue) =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">${withBlue ? `<rect width="108" height="108" fill="${BLUE}"/>` : ''}<path fill="#ffffff" transform="translate(${tx.toFixed(4)} ${ty.toFixed(4)}) scale(${scale.toFixed(6)})" d="${d}"/></svg>`;

/** The visible part of the layer (the middle 72 units), full-bleed: what a store or Android 7 shows. */
const square = (/** @type {number} */ px) => layer(true).replace('viewBox="0 0 108 108"', `viewBox="18 18 72 72" width="${px}" height="${px}"`);

/**
 * Apple's squircle as a path: a superellipse (|x|⁵ + |y|⁵ = 1) over the box
 * given, close to the continuous corners of the Mac's and iPhone's icons.
 * @param {number} x @param {number} y @param {number} size
 */
function squircle(x, y, size) {
	const r = size / 2;
	const n = 5;
	/** @type {string[]} */
	const points = [];
	for (let i = 0; i < 360; i += 1) {
		const a = (i * Math.PI) / 180;
		const c = Math.cos(a);
		const s = Math.sin(a);
		const px = x + r + Math.sign(c) * Math.abs(c) ** (2 / n) * r;
		const py = y + r + Math.sign(s) * Math.abs(s) ** (2 / n) * r;
		points.push(`${px.toFixed(2)} ${py.toFixed(2)}`);
	}
	return `M${points.join('L')}Z`;
}

/**
 * The Mac's icon at one size: the 1024 canvas of Apple's grid with the
 * picture in its 824 squircle and the grid's shadow under it.
 * @param {number} px
 */
const macIcon = (px) =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${px}" height="${px}"><defs><clipPath id="s"><path d="${squircle(100, 100, 824)}"/></clipPath><filter id="f" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#000" flood-opacity="0.3"/></filter></defs><g filter="url(#f)"><g clip-path="url(#s)">${layer(true).replace('viewBox="0 0 108 108"', 'viewBox="18 18 72 72" x="100" y="100" width="824" height="824"')}</g></g></svg>`;

/**
 * An .icns from PNGs: a header, a table of contents, then one entry per
 * picture, each a PNG under Apple's four-letter type for its size.
 * @param {Map<number, Buffer>} pngs  by size in px
 */
function icns(pngs) {
	/** @type {Record<number, string[]>} */
	const types = { 32: ['ic11'], 64: ['ic12'], 128: ['ic07'], 256: ['ic08', 'ic13'], 512: ['ic09', 'ic14'], 1024: ['ic10'] };
	/** @type {{ type: string, data: Buffer }[]} */
	const entries = [];
	for (const [size, names] of Object.entries(types)) {
		const data = pngs.get(Number(size));
		if (!data) fail(`no picture at ${size} px for the .icns`);
		for (const type of names) entries.push({ type, data });
	}
	const header = (/** @type {string} */ type, /** @type {number} */ length) => {
		const b = Buffer.alloc(8);
		b.write(type, 0, 'ascii');
		b.writeUInt32BE(length, 4);
		return b;
	};
	const toc = Buffer.concat([header('TOC ', 8 + entries.length * 8), ...entries.map((e) => header(e.type, 8 + e.data.length))]);
	const body = Buffer.concat(entries.map((e) => Buffer.concat([header(e.type, 8 + e.data.length), e.data])));
	return Buffer.concat([header('icns', 8 + toc.length + body.length), toc, body]);
}

const foreground = `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by scripts/app-icon.js: the white "M" of the adaptive icon. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <group
        android:translateX="${tx.toFixed(4)}"
        android:translateY="${ty.toFixed(4)}"
        android:scaleX="${scale.toFixed(6)}"
        android:scaleY="${scale.toFixed(6)}">
        <path
            android:fillColor="#FFFFFF"
            android:pathData="${d}" />
    </group>
</vector>
`;
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by scripts/app-icon.js. -->
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`;
const background = `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by scripts/app-icon.js: MyOrdbok blue. -->
<resources>
    <color name="ic_launcher_background">${BLUE}</color>
</resources>
`;

const [command, platform] = process.argv.slice(2);
if (command === 'install') {
	if (platform !== 'android') fail('usage: node scripts/app-icon.js install android [--apply] (iOS takes the picture `tauri icon` makes)');
	if (!existsSync(RES)) fail(`no Android project at ${relative(ROOT, RES)}: run \`tauri android init\` first`);
	write(join(RES, 'drawable/ic_launcher_foreground.xml'), foreground);
	write(join(RES, 'values/ic_launcher_background.xml'), background);
	write(join(RES, 'mipmap-anydpi-v26/ic_launcher.xml'), adaptive);
	write(join(RES, 'mipmap-anydpi-v26/ic_launcher_round.xml'), adaptive);
} else if (command === 'render') {
	const from = process.env.PLAYWRIGHT;
	if (!from) fail('Playwright is needed to draw the pictures: PLAYWRIGHT="$(npm root -g)/playwright/index.mjs" node scripts/app-icon.js render');
	const { chromium } = await import(from);
	const browser = await chromium.launch();
	const page = await browser.newPage();
	/** @param {number} px */
	const png = async (px) => {
		await page.setViewportSize({ width: px, height: px });
		await page.setContent(`<!doctype html><style>html,body{margin:0}svg{display:block}</style>${square(px)}`);
		return page.screenshot({ clip: { x: 0, y: 0, width: px, height: px } });
	};
	write(SVG, `${square(1024)}\n`);
	write(join(ROOT, 'src-tauri/app-icon.png'), await png(1024));
	write(join(ROOT, 'store/play/en-US/icon/icon.png'), await png(512));
	/** @type {Map<number, Buffer>} */
	const mac = new Map();
	for (const px of [32, 64, 128, 256, 512, 1024]) {
		await page.setViewportSize({ width: px, height: px });
		await page.setContent(`<!doctype html><style>html,body{margin:0;background:none}svg{display:block}</style>${macIcon(px)}`);
		mac.set(px, await page.screenshot({ clip: { x: 0, y: 0, width: px, height: px }, omitBackground: true }));
	}
	write(join(ROOT, 'src-tauri/app-icon.icns'), icns(mac));
	await browser.close();
} else if (command === 'preview') {
	// The layer for a look at it in the masks (not written anywhere kept).
	process.stdout.write(layer(true));
} else {
	fail('usage: node scripts/app-icon.js render|install android [--apply]');
}
