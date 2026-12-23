// @ts-check
/**
 * The desktop app updating itself (src-tauri/src/update.rs; nothing on iOS
 * and Android, where the store updates the app). Only the Tauri adapter's
 * start-up calls this (platform/tauri/boot.js); the website never does.
 *
 * A while after start-up, then every six hours and when the window comes
 * back after a long while, the app asks GitHub's latest.json for a newer
 * release (the native side compares the version, build and all). One found
 * is offered as a bar under the header, as a site notice is: "MyOrdbok
 * 26.12.24 is ready" with Update, which downloads, verifies and installs it
 * and starts the new version, and Later, which keeps quiet about that
 * release for the rest of the run.
 *
 * When the server no longer serves this build (boot.js, checkVersion), the
 * update dialog's button installs the same way.
 */
import { h, icon } from './dom.js';
import { ICONS } from './icons.js';
import { t } from '../i18n/index.js';

/** The release page, for when the app cannot install itself. */
export const RELEASES = 'https://github.com/khensolomon/myordbok/releases/latest';
const FIRST_CHECK = 20000;
const EVERY = 6 * 3600 * 1000;

/** @type {string | null} The release the reader said "Later" to. */
let dismissed = null;
/** @type {HTMLElement | null} */
let bar = null;
let lastCheck = 0;

/** @param {string} command @param {Record<string, unknown>} [args] */
function invoke(command, args) {
	return /** @type {any} */ (window).__TAURI__.core.invoke(command, args);
}

/**
 * Asks for a newer release than `current` (the pages' own version).
 * @param {string} current
 * @returns {Promise<{ latest: string, newer: boolean }>}
 */
export function checkUpdate(current) {
	lastCheck = Date.now();
	return invoke('check_update', { current });
}

/** Installs the update the last check found and restarts; rejects with the reason. */
export function installUpdate() {
	return invoke('install_update');
}

/** "26.12.24+1250" → "26.12.24" */
const shown = (/** @type {string} */ v) => v.split('+')[0];

/**
 * Starts the checks; called once at start-up on a computer.
 * @param {string} current  The pages' own version, "26.12.23+1243".
 */
export function startUpdates(current) {
	const ask = async () => {
		try {
			const r = await checkUpdate(current);
			if (r.newer && r.latest !== dismissed) offer(r.latest);
		} catch (err) {
			// No feed yet (the first release), offline, or a refused signature: nothing to offer, said in the console.
			console.warn('The app could not ask for a newer release:', err);
		}
	};
	setTimeout(ask, FIRST_CHECK);
	setInterval(ask, EVERY);
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible' && Date.now() - lastCheck > EVERY) ask();
	});
}

/**
 * The bar offering a release.
 * @param {string} latest
 */
function offer(latest) {
	const place = document.querySelector('.site-notices');
	if (!(place instanceof HTMLElement)) throw new Error('index.html is missing .site-notices');
	bar?.remove();
	const go = h('button', { type: 'button', class: 'notice-link app-update-now' }, t('Update'));
	const later = h('button', { type: 'button', class: 'notice-close', 'aria-label': t('Later') }, icon(ICONS.close, 16));
	const text = h('span', null, t('MyOrdbok {version} is ready.', { version: shown(latest) }));
	bar = h(
		'div',
		{ class: 'site-notice site-notice-info app-update-bar', role: 'status' },
		h('span', { class: 'notice-icon', 'aria-hidden': 'true' }, icon(ICONS.download, 16)),
		h('p', { class: 'notice-text' }, text, go),
		later,
	);
	go.addEventListener('click', () => install(go, text));
	later.addEventListener('click', () => {
		dismissed = latest;
		bar?.remove();
		bar = null;
	});
	place.append(bar);
}

/**
 * Installs, saying what is happening on the button; a failure is said in
 * the bar with the release page to download from instead.
 * @param {HTMLButtonElement} go
 * @param {HTMLElement} text
 */
export async function install(go, text) {
	go.disabled = true;
	go.textContent = t('Updating…');
	try {
		await installUpdate();
		// The app restarts here; on Windows the installer closes it itself.
		go.textContent = t('Restarting…');
	} catch (err) {
		go.replaceWith(h('a', { class: 'notice-link', href: RELEASES, target: '_blank', rel: 'noopener' }, t('Download')));
		text.textContent = `${t('The update could not be installed.')} ${err instanceof Error ? err.message : String(err)}`;
	}
}
