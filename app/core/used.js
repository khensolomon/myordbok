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

