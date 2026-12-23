// @ts-check
/**
 * What the app counts of its own use (core/counting.js): a feature used,
 * said where it happens and counted in one place. Plain names, never what
 * was looked up, searched or written.
 *
 * Whether this device counts at all is the reader's choice, in More and on
 * the privacy page (Send usage counts); on until turned off, and kept on
 * this device.
 */

export const USED = 'mo:used';
export const CHOICE_EVENT = 'mo:used:choice';
const CHOICE = 'mo:usage-counts';
/** The choice, where this device's storage could not keep it. */
let held = /** @type {boolean | null} */ (null);

/** @typedef {'look-en' | 'look-my' | 'search' | 'practice' | 'rating' | 'say' | 'share' | 'grammar' | 'offline' | 'comment' | 'liked' | 'guide'} Feature */

/** A feature used, once. @param {Feature} key */
export function used(key) {
	if (typeof window === 'undefined') return;
	window.dispatchEvent(new CustomEvent(USED, { detail: key }));
}

/** Whether this device sends its counts: on unless turned off. */
export function counting() {
	if (held !== null) return held;
	try {
		return localStorage.getItem(CHOICE) !== 'off';
	} catch {
		return true; // storage blocked: the default
	}
}

/** @param {boolean} on */
export function setCounting(on) {
	try {
		if (on) localStorage.removeItem(CHOICE);
		else localStorage.setItem(CHOICE, 'off');
		held = null;
	} catch (err) {
		console.warn('The choice could not be kept on this device; it holds for this visit only:', err);
		held = on;
	}
	window.dispatchEvent(new CustomEvent(CHOICE_EVENT, { detail: on }));
}

/**
 * What Google Analytics left on devices before it was removed: its cookies
 * (_ga, _ga_<id>) and the choice made for it. Run at each start; can go
 * once a release or two has run it.
 */
export function forgetAnalytics() {
	try {
		localStorage.removeItem('mo:analytics');
	} catch {
		// storage blocked: nothing was kept
	}
	if (typeof document === 'undefined') return;
	const domain = location.hostname.split('.').slice(-2).join('.');
	for (const name of document.cookie.split(';').map((c) => c.split('=')[0].trim())) {
		if (name === '_ga' || name.startsWith('_ga_')) {
			for (const d of ['', `; domain=.${domain}`, `; domain=${location.hostname}`]) document.cookie = `${name}=; max-age=0; path=/${d}`;
		}
	}
}
