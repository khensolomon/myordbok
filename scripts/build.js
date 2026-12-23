// @ts-check
/**
 * Builds the client into dist/<target>: Node's standard library, plus
 * esbuild to minify (a build-time tool only; nothing of it is shipped).
 *
 *   node scripts/build.js                  web build (PWA, service worker)
 *   node scripts/build.js --noindex        web build for beta: X-Robots-Tag noindex on every file
 *   node scripts/build.js --target tauri --api https://myordbok.com
 *   node scripts/build.js --target tauri --api https://myordbok.com --store mac
 *                                          the Mac App Store's copy: <meta
 *                                          name="mo-store" content="mac">, by
 *                                          which the app keeps the store's
 *                                          rules (no outside ways to give, no
 *                                          updating itself; platform/tauri/boot.js)
 *                                          Tauri build (no service worker): the app's
 *                                          files, which reach the API at --api
 *   node scripts/build.js --no-minify      any of these with the files as written, for debugging
 *
 * Steps: copy app/ and shared/, minify every .js and .css file (comments,
 * spaces and local names; each file on its own, so modules stay modules)
 * with a source map beside it, write the grammar content
 * (scripts/grammar-data.js) to /data/grammar/, add a content hash to every
 * .js and .css file,
 * write an import map from the original paths to the hashed ones (so source
 * imports never change), add modulepreload links, and for the web target fill
 * the service worker's precache list. Workspace code is never precached.
 * The Tauri build writes the server and the version into the page
 * (<meta name="mo-api">, <meta name="mo-version">) for
 * app/platform/tauri/.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transform } from 'esbuild';
import { APP_STORE_ID } from '../shared/stores.js';
import { PLATFORM_SCRIPT } from '../app/core/app-os.js';
import { GRAMMAR_DIR, grammarFiles } from './grammar-data.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGETS = ['web', 'tauri'];

/**
 * The apps' splash, carried on in the page from the system's own
 * (src-tauri/splash/README.md) until the first page is drawn: the logo
 * drawn in the page itself, light and dark, so no file is waited for while
 * the system's splash gives way. Android draws its logo smaller (176 dp):
 * the page follows (app.css, .app-splash-android). The platform
 * (html[data-app], which boot.js sets too) is set here already, before the
 * first page is drawn: the router and the style sheet ask it from the start.
 * @param {string} root
 */
async function appSplash(root) {
	/** @param {string} name @param {string} prefix */
	const logo = async (name, prefix) => {
		const svg = await readFile(join(root, 'src-tauri', 'splash', name), 'utf8');
		// Two copies in one page: their ids (the gradients) kept apart.
		return svg
			.replace(/\sid="([^"]+)"/g, ` id="${prefix}$1"`)
			.replace(/href="#([^"]+)"/g, `href="#${prefix}$1"`)
			.replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
			.replace(/\s+/g, ' ')
			.replace(/<svg /, `<svg class="app-splash-${prefix.slice(0, -1)}" aria-hidden="true" `);
	};
	return `<div class="app-splash" aria-hidden="true">${await logo('logo.svg', 'light-')}${await logo('logo-dark.svg', 'dark-')}<p>Myanmar dictionary</p></div>
	<script>if(/Android/.test(navigator.userAgent))document.querySelector('.app-splash').classList.add('app-splash-android');document.documentElement.dataset.app=${PLATFORM_SCRIPT}</script>`;
}

/**
 * Modules only editors use: the workspace, and the guide's code (core/guide.js,
 * shared/guide/). Neither preloaded nor kept for offline use: a reader never downloads them.
 * @param {string} url
 */
const editorsOnly = (url) => url.startsWith('/workspace/') || url.startsWith('/shared/guide/') || url === '/core/guide.js' || /^\/core\/guide\.[0-9a-f]{8}\.js$/.test(url) || /^\/workspace\//.test(url);

/**
 * Whether a doc is in the guide: only when its first lines say
 * `<!-- guide: on -->`. Most files under docs/ are notes, tables and plans
 * for the people writing the code; the guide is the few written as
 * guidance, named one by one. `<!-- guide: off -->` is accepted (a file
 * taken out keeps saying so); a mark spelled otherwise stops the build, and
 * one further down the file is text about the mark.
 * @param {string} text
 */
export function inGuide(text) {
	const head = text.slice(0, 600);
	const mark = /<!--\s*guide\s*:\s*([^\s-]+)\s*-->/i.exec(head);
	if (!mark) return false;
	const value = mark[1].toLowerCase();
	if (value !== 'on' && value !== 'off') throw new Error(`build: a guide mark is on or off, not "${mark[1]}"`);
	return value === 'on';
}

/**
 * The guide's files: the markdown files under docs/ marked on (inGuide), with its path as the
 * index names it (docs/deploy.md), the address it is served at, a hash of
 * its text and its word count.
 * @param {string} docs
 */
export async function guideFiles(docs) {
	const out = [];
	for (const f of (await walk(docs)).sort()) {
		if (!f.endsWith('.md')) continue;
		const raw = await readFile(join(docs, f), 'utf8');
		if (!inGuide(raw)) continue;
		// The mark is the build's; the guide gets the text without it.
		const text = raw.replace(/^\s*<!--\s*guide\s*:\s*on\s*-->[ \t]*\n?/i, '');
		out.push({ path: `docs/${f}`, url: `/guide/${f}`, hash: hash8(Buffer.from(text)), words: text.split(/\s+/).filter(Boolean).length, text });
	}
	return out;
}

/**
 * @param {string} dir
 * @returns {Promise<string[]>} file paths relative to `dir`, POSIX separators
 */
async function walk(dir) {
	/** @type {string[]} */
	const out = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...(await walk(full)).map((f) => `${entry.name}/${f}`));
		else out.push(entry.name);
	}
	return out;
}

/** @param {Buffer} data */
const hash8 = (data) => createHash('sha256').update(data).digest('hex').slice(0, 8);

/**
 * @param {string} text
 * @param {RegExp} pattern
 * @param {string} replacement
 * @param {string} what  Used in the error when the pattern is missing.
 */
function replaceOnce(text, pattern, replacement, what) {
	if (!pattern.test(text)) throw new Error(`build: ${what} not found; the source file changed shape`);
	return text.replace(pattern, () => replacement);
}

/**
 * A file minified, with its source map. The map carries the source itself,
 * so the browser's tools show the code as written without fetching it.
 * @param {string} code
 * @param {string} url  Its public path before hashing, named in the map.
 * @returns {Promise<{ code: string, map: string }>}
 */
export async function minify(code, url) {
	const loader = url.endsWith('.css') ? 'css' : 'js';
	try {
		// No target: the syntax is kept as written, only made shorter.
		const out = await transform(code, { loader, minify: true, sourcemap: 'external', sourcefile: url, legalComments: 'inline', charset: 'utf8' });
		return { code: out.code, map: out.map };
	} catch (err) {
		throw new Error(`build: cannot minify ${url}: ${err instanceof Error ? err.message : err}`);
	}
}

/**
 * @param {object} options
 * @param {'web' | 'tauri'} options.target
 * @param {string} [options.out]
 * @param {string} [options.root]
 * @param {boolean} [options.noindex]  Ask search engines not to index (beta).
 * @param {string} [options.grammar]  Grammar source folder (tests use a fixture).
 * @param {boolean} [options.minify]  Minify .js and .css (default); off to debug.
 * @param {string} [options.api]  Tauri: the server the app asks, "https://myordbok.com".
 * @param {string} [options.store]  Tauri: "mac" for the Mac App Store's copy.
 */
export async function build({ target, out, root = ROOT, noindex = false, grammar = GRAMMAR_DIR, minify: small = true, api, store }) {
	if (!TARGETS.includes(target)) throw new Error(`build: unknown target "${target}" (expected ${TARGETS.join(' or ')})`);
	if (target === 'tauri' && !/^https:\/\/[a-z0-9.-]+$/.test(api ?? '')) throw new Error('build: the tauri target needs --api, the server the app asks (https://myordbok.com or https://beta.myordbok.com), without a trailing slash');
	if (target !== 'tauri' && api) throw new Error('build: --api applies to the tauri target only');
	if (store && (target !== 'tauri' || store !== 'mac')) throw new Error('build: --store takes mac, for the tauri target only');
	const app = join(root, 'app');
	const shared = join(root, 'shared');
	const dist = out ?? join(root, 'dist', target);
	const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

	// Every web adapter must exist for the target, or the build stops here.
	const adapters = (await readdir(join(app, 'platform', 'web'))).filter((f) => f.endsWith('.js'));
	const targetDir = join(app, 'platform', target);
	const present = new Set((await readdir(targetDir).catch(() => [])).filter((f) => f.endsWith('.js')));
	const missing = adapters.filter((f) => !present.has(f));
	if (missing.length) {
		throw new Error(`build: app/platform/${target}/ is missing ${missing.join(', ')}; the ${target} build cannot run until those adapters exist`);
	}

	/** @type {{ from: string, url: string }[]} source file → public URL path */
	const files = [];
	for (const f of await walk(app)) {
		if (f.startsWith('platform/')) {
			const [, platform, ...rest] = f.split('/');
			if (platform !== target || !rest.join('/').endsWith('.js')) continue;
		}
		if (f === 'sw.js' && target !== 'web') continue;
		files.push({ from: join(app, f), url: `/${f}` });
	}
	for (const f of await walk(shared)) {
		if (f.endsWith('.js')) files.push({ from: join(shared, f), url: `/shared/${f}` });
	}

	await rm(dist, { recursive: true, force: true });

	/** @type {Map<string, string>} original URL → hashed URL */
	const hashed = new Map();
	for (const file of files) {
		const ext = extname(file.url);
		let url = file.url;
		/** @type {Buffer | string} */
		let data = await readFile(file.from);
		/** @type {string | null} */
		let map = null;
		if ((ext === '.js' || ext === '.css') && file.url !== '/sw.js') {
			if (small) ({ code: data, map } = await minify(data.toString('utf8'), file.url));
			url = `${file.url.slice(0, -ext.length)}.${hash8(Buffer.from(data))}${ext}`;
			hashed.set(file.url, url);
		}
		if (file.url === '/index.html' || file.url === '/sw.js') continue; // written below
		const dest = join(dist, ...url.split('/').filter(Boolean));
		await mkdir(dirname(dest), { recursive: true });
		if (map) {
			const name = `${url.split('/').pop()}.map`;
			data += ext === '.css' ? `/*# sourceMappingURL=${name} */\n` : `//# sourceMappingURL=${name}\n`;
			await writeFile(`${dest}.map`, map);
		}
		await writeFile(dest, data);
	}

	// The guide (web only): docs/**/*.md as the workspace's Guide reads them,
	// under /guide/, with a manifest naming each file and its content hash
	// (so a device keeps its copy until a release changes it). Served by the
	// Worker to editors and up only (worker/routes/guide.js); never precached.
	if (target === 'web') {
		const files = await guideFiles(join(root, 'docs'));
		for (const f of files) {
			const dest = join(dist, 'guide', ...f.path.split('/').slice(1));
			await mkdir(dirname(dest), { recursive: true });
			await writeFile(dest, f.text);
		}
		await writeFile(join(dist, 'guide', 'manifest.json'), JSON.stringify({ release: pkg.version, files: files.map(({ path, url, hash, words }) => ({ path, url, hash, words })) }));
	}

	// Grammar content: plain JSON, fetched per page and precached for offline use.
	for (const [url, json] of await grammarFiles(grammar)) {
		const dest = join(dist, ...url.split('/').filter(Boolean));
		await mkdir(dirname(dest), { recursive: true });
		await writeFile(dest, json);
	}

	/** @type {Record<string, string>} */
	const imports = {};
	for (const [from, to] of hashed) {
		if (!from.endsWith('.js')) continue;
		imports[from] = to;
		if (from.startsWith(`/platform/${target}/`)) imports[`#platform/${from.slice(`/platform/${target}/`.length)}`] = to;
		if (from.startsWith('/shared/')) imports[`#shared/${from.slice('/shared/'.length)}`] = to;
	}

	// Modules the reader needs on first paint; the workspace and the guide (editors only) stay out.
	const preload = [...hashed]
		.filter(([from]) => from.endsWith('.js') && !editorsOnly(from) && !from.endsWith('/types.js'))
		.map(([, to]) => `\t<link rel="modulepreload" href="${to}">`)
		.join('\n');
	const styles = [...hashed]
		.filter(([from]) => from.endsWith('.css'))
		.map(([, to]) => `\t<link rel="stylesheet" href="${to}">`)
		.join('\n');
	const main = hashed.get('/main.js');
	if (!main) throw new Error('build: app/main.js is missing');

	let html = await readFile(join(app, 'index.html'), 'utf8');
	html = replaceOnce(html, /<!--styles-->[\s\S]*?<!--\/styles-->/, styles, 'styles block in index.html');
	html = replaceOnce(
		html,
		/<!--importmap[\s\S]*?<!--\/importmap-->/,
		`<script type="importmap">${JSON.stringify({ imports })}</script>\n${preload}${
			target === 'web' ? `\n\t<meta name="mo-sw" content="1">\n\t<meta name="mo-version" content="${pkg.version}">\n\t<meta name="apple-itunes-app" content="app-id=${APP_STORE_ID}">` : `\n\t<meta name="mo-api" content="${api}">\n\t<meta name="mo-version" content="${pkg.version}">${store ? `\n\t<meta name="mo-store" content="${store}">` : ''}`
		}`,
		'import map block in index.html',
	);
	html = replaceOnce(html, /src="\/main\.js"/, `src="${main}"`, 'main.js script tag in index.html');
	html = replaceOnce(html, /<!--app-splash-->/, target === 'tauri' ? await appSplash(root) : '', 'app-splash marker in index.html');
	await writeFile(join(dist, 'index.html'), html);

	if (noindex) {
		if (target !== 'web') throw new Error('build: --noindex applies to the web target only');
		// Read by Cloudflare, never served as a file.
		await writeFile(join(dist, '_headers'), '/*\n  X-Robots-Tag: noindex\n');
	}

	if (target === 'web') {
		// Source maps are for the browser's tools only: never precached.
		const all = (await walk(dist)).filter((f) => f !== '_headers' && !f.endsWith('.map'));
		const precache = all.map((f) => `/${f}`).filter((u) => u !== '/index.html' && !editorsOnly(u) && !u.startsWith('/guide/'));
		// The offline copy is replaced when this changes. Names alone would miss
		// a file whose content changed under the same name (grammar JSON, icons,
		// fonts), so each file's content counts too.
		const sums = createHash('sha256');
		for (const url of [...precache].sort()) sums.update(`${url}\n`).update(await readFile(join(dist, url))).update('\n');
		const version = `${pkg.version}-${sums.digest('hex').slice(0, 8)}`;
		let sw = await readFile(join(app, 'sw.js'), 'utf8');
		sw = replaceOnce(sw, /const VERSION = 'dev';/, `const VERSION = ${JSON.stringify(version)};`, 'VERSION in sw.js');
		sw = replaceOnce(sw, /const PRECACHE = \[\];/, `const PRECACHE = ${JSON.stringify(precache)};`, 'PRECACHE in sw.js');
		if (small) sw = (await minify(sw, '/sw.js')).code;
		await writeFile(join(dist, 'sw.js'), sw);
	}

	const count = (await walk(dist)).length;
	return { dist, count, hashed: hashed.size };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const i = process.argv.indexOf('--target');
	const target = /** @type {'web' | 'tauri'} */ (i > -1 ? process.argv[i + 1] : 'web');
	const noindex = process.argv.includes('--noindex');
	const a = process.argv.indexOf('--api');
	const st = process.argv.indexOf('--store');
	build({ target, noindex, minify: !process.argv.includes('--no-minify'), api: a > -1 ? process.argv[a + 1] : undefined, store: st > -1 ? process.argv[st + 1] : undefined })
		.then(({ dist, count, hashed }) => console.log(`build: ${target} → ${relative(ROOT, dist).split(sep).join('/')} (${count} files, ${hashed} hashed)`))
		.catch((err) => {
			console.error(err.message);
			process.exit(1);
		});
}
