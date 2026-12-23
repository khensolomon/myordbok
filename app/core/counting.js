// @ts-check
/**
 * The app's count of its own use, for the workspace's Overview
 * (worker/routes/counting.js, docs/usage.md), as plain numbers with nothing
 * that names the device or the reader, and never what was looked up,
 * searched or written.
 *
 * Once a day, what this device did since it last said:
 *
 *   lookups    entries opened
 *   features   times each feature was used (core/used.js): a lookup in
 *              English or Myanmar, search, practice, a rating, say, share,
 *              grammar, an offline pack, a comment, Liked, the guide
 *   lang       the interface language
 *   first      true until the first count is sent
 *   days       days the app was used of the last seven
 *   minutes    minutes it was in front
 *   errors     errors the app met
 *
 * And while the app is in front, once a minute (the site's usage.pulse), a
 * pulse: the page in front (the route's name) and the sitting, a random id
 * made when the app starts, held in memory only and gone when it closes.
 *
 * Kept on the device (mo:usage) until sent; sent on the first start of a
 * day (and on coming back to the app on a new day), then begun again.
 * Later the same day, what came since is sent again as a top-up (again),
 * at most once an hour, as the app is put away or at a pulse: it adds to
 * the day's numbers without counting the device again. A send that fails
 * keeps the counts for the next try. Nothing is sent while Send usage
 * counts is off (More, the privacy page), and what was gathered is dropped
 * when it is turned off; nor while the site's owners turned counting off.
 */
import { sendPing, sendPulse, siteSwitches } from '../data/api.js';
import { getLang } from '../i18n/index.js';
import { CHOICE_EVENT, USED, counting } from './used.js';

const KEY = 'mo:usage';
/** How long a count waits before it is written to the device. */
const WRITE_DELAY = 3000;
/** The longest a minute's share of time in front can be, whatever the pulse. */
const GATHER_MOST = 240000;
/** The least time between a day's top-ups. */
const TOP_UP_EVERY = 3600000;
const FEATURES = ['look-en', 'look-my', 'search', 'practice', 'rating', 'say', 'share', 'grammar', 'offline', 'comment', 'liked', 'guide'];

/** @typedef {{ lookups: number, seconds: number, features: Record<string, number>, errors: number, sent: string | null, everSent: boolean, days: string[], toppedAt?: number }} Counts */

/** A day on this device, 2026-12-08. @param {Date} [d] */
const dayOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Days back from today, as dayOf has them. @param {number} n */
const daysBack = (n) => dayOf(new Date(Date.now() - n * 86400000));

/** A random id for the sitting: 16 letters and digits. */
function sittingId() {
	const bytes = new Uint8Array(12);
	crypto.getRandomValues(bytes);
	return [...bytes]
		.map((b) => b.toString(36).padStart(2, '0'))
		.join('')
		.slice(0, 16);
}

const fresh = () => ({ lookups: 0, seconds: 0, features: /** @type {Record<string, number>} */ ({}), errors: 0 });

/** @returns {Counts} */
function read() {
	try {
		const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {};
		return { ...fresh(), sent: null, everSent: Boolean(kept.sent), days: [], ...kept };
	} catch {
		return { ...fresh(), sent: null, everSent: false, days: [] };
	}
}

/** Starts counting on this device; called once at start-up. */
export function startCounting() {
	// A browser driven by a script (the tests) is not a reader.
	if (navigator.webdriver) return;
	let counts = read();
	/** @type {ReturnType<typeof setTimeout> | null} */
	let timer = null;
	const write = () => {
		try {
			localStorage.setItem(KEY, JSON.stringify(counts));
		} catch (err) {
			console.warn('usage: not kept:', err);
		}
	};
	const keep = () => {
		if (timer) clearTimeout(timer);
		timer = setTimeout(write, WRITE_DELAY);
	};
	/** The site's switches, once answered. @type {{ counting: string, live: string, pulse: number } | null} */
	let site = null;

	// Today is a day the app was used; only the last seven are kept.
	const markDay = () => {
		const week = new Set(Array.from({ length: 7 }, (_, i) => daysBack(i)));
		const days = [...new Set([...(counts.days ?? []), dayOf()])].filter((d) => week.has(d));
		if (days.join() !== (counts.days ?? []).join()) {
			counts = { ...counts, days };
			keep();
		}
	};
	markDay();

	// A feature used (core/used.js); an entry opened counts as a lookup too.
	window.addEventListener(USED, (e) => {
		const key = /** @type {CustomEvent<string>} */ (e).detail;
		if (!FEATURES.includes(key)) return;
		counts = { ...counts, features: { ...counts.features, [key]: (counts.features[key] ?? 0) + 1 }, lookups: counts.lookups + (key.startsWith('look-') ? 1 : 0) };
		keep();
	});
	// Pages that are features in themselves: the grammar, Liked, the guide (editors).
	window.addEventListener('mo:navigated', (e) => {
		const name = /** @type {CustomEvent<string>} */ (e).detail;
		if (name === 'grammar' || name === 'liked') window.dispatchEvent(new CustomEvent(USED, { detail: name }));
	});
	// An error the app did not handle.
	const error = () => {
		counts = { ...counts, errors: counts.errors + 1 };
		keep();
	};
	window.addEventListener('error', error);
	window.addEventListener('unhandledrejection', error);

	// Time in front, gathered as the app is put away and at each pulse.
	let since = document.visibilityState === 'visible' ? Date.now() : null;
	const gather = () => {
		if (since === null) return;
		const now = Date.now();
		counts = { ...counts, seconds: counts.seconds + Math.min(now - since, GATHER_MOST) / 1000 };
		since = document.visibilityState === 'visible' ? now : null;
		keep();
	};

	/** Whether this device counts now: the reader's switch and the site's. */
	const sends = () => counting() && site !== null && site.counting !== 'off';
	const pulses = () => sends() && site?.live !== 'off';
	/** Whether anything came in that a top-up would add. @param {Counts} c */
	const pending = (c) => c.lookups > 0 || c.seconds >= 60 || c.errors > 0 || Object.keys(c.features).length > 0;

	let sending = false;
	/**
	 * The day's count on its first send of a day; after that, a top-up of
	 * what came since, once an hour at most.
	 */
	async function send() {
		if (!sends() || sending) return;
		const today = dayOf();
		const again = counts.sent === today;
		if (again && (!pending(counts) || Date.now() - (counts.toppedAt ?? 0) < TOP_UP_EVERY)) return;
		sending = true;
		gather();
		const sent = counts;
		const minutes = Math.min(1440, Math.floor(sent.seconds / 60));
		try {
			await sendPing({
				lang: getLang(),
				lookups: sent.lookups,
				minutes,
				features: sent.features,
				errors: sent.errors,
				...(again ? { again: true } : { first: !sent.everSent, days: Math.max(1, (sent.days ?? []).length) }),
			});
			// What came in while sending stays for the next send; so do the seconds short of a minute.
			const less = (/** @type {Record<string, number>} */ a, /** @type {Record<string, number>} */ b) =>
				Object.fromEntries(Object.entries(a).map(([k, n]) => [k, n - (b[k] ?? 0)]).filter(([, n]) => /** @type {number} */ (n) > 0));
			counts = {
				...fresh(),
				sent: today,
				everSent: true,
				days: counts.days,
				toppedAt: Date.now(),
				lookups: counts.lookups - sent.lookups,
				seconds: Math.max(0, counts.seconds - minutes * 60),
				features: less(counts.features, sent.features),
				errors: counts.errors - sent.errors,
			};
			write();
		} catch (err) {
			console.warn(again ? "usage: the day's top-up was not sent:" : "usage: the day's count was not sent:", err);
		} finally {
			sending = false;
		}
	}

	// The pulse: once a minute while in front, the first as the app comes up.
	const sitting = sittingId();
	/** @type {ReturnType<typeof setInterval> | null} */
	let beat = null;
	let warned = '';
	async function pulse() {
		if (!pulses() || document.visibilityState !== 'visible') return;
		gather();
		const view = (document.body.dataset.route || 'home').replace(/[^a-z0-9:._-]/gi, '').slice(0, 40) || 'home';
		try {
			await sendPulse({ view, sitting });
			warned = '';
			send();
		} catch (err) {
			// Said once, not every minute, until a pulse goes through again.
			const message = err instanceof Error ? err.message : String(err);
			if (message !== warned) console.warn('usage: the pulse was not sent:', err);
			warned = message;
		}
	}
	const period = () => Math.max(30, Number(site?.pulse) || 60) * 1000;
	const beating = (/** @type {boolean} */ on) => {
		if (beat) clearInterval(beat);
		beat = on && pulses() ? setInterval(pulse, period()) : null;
		if (beat) pulse();
	};

	// Turned off: nothing more is sent, and what was gathered goes.
	window.addEventListener(CHOICE_EVENT, (e) => {
		if (/** @type {CustomEvent<boolean>} */ (e).detail) {
			beating(document.visibilityState === 'visible');
			send();
			return;
		}
		beating(false);
		counts = { ...fresh(), sent: counts.sent, everSent: counts.everSent, days: counts.days, toppedAt: counts.toppedAt };
		write();
	});

	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') {
			since = Date.now();
			markDay();
			send();
			beating(true);
		} else {
			// Put away: what came since goes now, if the last top-up was an hour ago.
			gather();
			beating(false);
			send();
		}
	});

	// Once the site has answered whether it counts.
	siteSwitches()
		.then((s) => {
			site = s.usage;
			send();
			beating(document.visibilityState === 'visible');
		})
		.catch((err) => console.warn('usage: the site did not answer; nothing is counted this visit:', err));
}
