// @ts-check
/**
 * End-to-end harness: the built app on a local Worker, and a browser.
 *
 * The suites drive the real build (dist/web, served by `wrangler dev
 * --local` with the local databases: `make db-migrate data-sample` first),
 * so what they prove is what a reader gets. The browser driver,
 * playwright-core, is the one dependency the unit tests do not need, so it
 * is optional: `available()` says why the suite cannot run instead of
 * failing, and the caller skips.
 *
 *   npm i -D playwright-core && npx playwright-core install --with-deps chromium
 *
 * E2E_URL names a server already running (the dev server, a beta site) in
 * place of starting one; E2E_SESSION a session cookie for the workspace.
 * Standard library otherwise.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const require = createRequire(import.meta.url);

/** Console errors that say nothing is wrong with the app: a failed request is checked by the test that caused it. */
export const QUIET = [/Failed to load resource/];

/** @returns {Promise<{ ok: true, chromium: any } | { ok: false, why: string }>} */
export async function available() {
	let pw;
	// The project's own copy, or one installed globally (E2E_PLAYWRIGHT: its index.mjs).
	for (const name of [process.env.E2E_PLAYWRIGHT, 'playwright-core', 'playwright'].filter(Boolean)) {
		try {
			pw = await import(/** @type {string} */ (name).startsWith('/') ? pathToFileURL(/** @type {string} */ (name)).href : require.resolve(/** @type {string} */ (name)));
			break;
		} catch {
			pw = null;
		}
	}
	if (!pw) return { ok: false, why: 'playwright-core is not installed (npm i -D playwright-core)' };
	try {
		const b = await pw.chromium.launch();
		await b.close();
	} catch (err) {
		return { ok: false, why: `Chromium cannot start: ${err instanceof Error ? err.message.split('\n')[0] : err} (npx playwright-core install --with-deps chromium)` };
	}
	return { ok: true, chromium: pw.chromium };
}

/**
 * The app's address: E2E_URL, or a Worker started here on a free port.
 * @returns {Promise<{ url: string, stop: () => Promise<void> }>}
 */
export async function server() {
	if (process.env.E2E_URL) return { url: process.env.E2E_URL.replace(/\/$/, ''), stop: async () => {} };
	const port = 8800 + Math.floor(Math.random() * 100);
	// Its own process group, so stopping it stops the workerd it starts too.
	const child = spawn(process.execPath, [join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'dev', '--local', '--port', String(port)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
	let log = '';
	child.stdout.on('data', (d) => {
		log += d;
	});
	child.stderr.on('data', (d) => {
		log += d;
	});
	const url = `http://localhost:${port}`;
	const stop = async () => {
		if (child.exitCode !== null || child.pid === undefined) return;
		try {
			process.kill(-child.pid, 'SIGTERM');
		} catch {
			child.kill('SIGTERM');
		}
		await new Promise((r) => setTimeout(r, 800));
		try {
			process.kill(-child.pid, 'SIGKILL');
		} catch {
			// already gone
		}
	};
	for (let i = 0; i < 60; i += 1) {
		if (child.exitCode !== null) throw new Error(`wrangler dev ended (${child.exitCode}):\n${log.slice(-2000)}`);
		try {
			const r = await fetch(`${url}/api/health`);
			if (r.ok) return { url, stop };
		} catch {
			// not up yet
		}
		await new Promise((r) => setTimeout(r, 1000));
	}
	await stop();
	throw new Error(`wrangler dev did not answer on ${url} within a minute:\n${log.slice(-2000)}`);
}

/**
 * A browser context for one run, and the errors its pages logged.
 * @param {any} chromium
 * @param {{ width: number, height: number, phone?: boolean, app?: 'desktop' | 'ios' | 'android', lang?: string, scheme?: 'light' | 'dark', session?: string, url: string }} o
 */
export async function open(chromium, o) {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: { width: o.width, height: o.height },
		hasTouch: Boolean(o.phone),
		isMobile: Boolean(o.phone),
		colorScheme: o.scheme ?? 'light',
		locale: o.lang === 'my' ? 'my' : 'en-US',
	});
	// The interface's language and theme are kept on the device (i18n/index.js, core/prefs.js).
	await context.addInitScript(
		(/** @type {{ lang?: string, scheme?: string, app?: string }} */ p) => {
			if (p.lang) localStorage.setItem('mo:lang', p.lang);
			if (p.scheme) localStorage.setItem('mo:theme', p.scheme);
			// The app's platform, as the splash's inline script marks it before main.js (scripts/build.js, appSplash).
			if (p.app) new MutationObserver((_, o) => { if (document.documentElement) { document.documentElement.dataset.app = p.app; o.disconnect(); } }).observe(document, { childList: true });
		},
		{ lang: o.lang, scheme: o.scheme, app: o.app },
	);
	const session = o.session ?? process.env.E2E_SESSION;
	if (session) await context.addCookies([{ name: '__Host-mo_session', value: session, domain: new URL(o.url).hostname, path: '/', secure: true }]);
	/** @type {string[]} */
	const errors = [];
	context.on('page', (page) => {
		page.on('pageerror', (err) => errors.push(`page error: ${err.message}`));
		page.on('console', (m) => {
			if (m.type() === 'error' && !QUIET.some((re) => re.test(m.text()))) errors.push(`console: ${m.text()}`);
		});
	});
	const page = await context.newPage();
	return { browser, context, page, errors, close: () => browser.close() };
}

export { ROOT };
export const DIST = join(ROOT, 'dist', 'web');
