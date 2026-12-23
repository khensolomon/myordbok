// @ts-check
/**
 * The Overview's Usage section, for admins and owners: how MyOrdbok is used,
 * from the counts the app sends of its own use (docs/usage.md;
 * GET /api/counts and /api/counts/live).
 *
 *   Now        the last 30 minutes from the pulses, asked again every 30
 *              seconds while the Overview is open and in front: reading now,
 *              sittings per minute, where, on what, on which page
 *   figures    devices a day, new devices, lookups, time in front, sittings,
 *              each with the days' line and the change on the period before
 *   cards      devices by day and platform, where, how regular, languages,
 *              pages in front, features, versions, by hour, errors
 *
 * The period (1, 7, 30 or 365 days) is kept on the device. "Work out totals"
 * runs the hourly rollup now.
 */
import { h, icon } from '../core/dom.js';
import { ICONS } from '../core/icons.js';
import { usageCounts, usageLive, usageRollup } from '../data/api.js';
import { getLang, num, t } from '../i18n/index.js';

const PERIOD_KEY = 'mo:ws:usage-days';
const PERIODS = [1, 7, 30, 365];
const PLATFORMS = ['web', 'ios', 'android', 'desktop'];
const LIVE_EVERY = 30000;

/** @typedef {{ key: string, n: number }} Row */
/**
 * @typedef {object} Counts
 * @property {number} days
 * @property {{ devices: number, lookups: number, newDevices: number, minutes: number, reporting: number, sittings: number, errors: number }} totals
 * @property {{ devices: number, lookups: number, newDevices: number, minutes: number, reporting: number }} previous
 * @property {Array<{ day: string, devices: Record<string, number>, lookups: number, newDevices: number, sittings: number, minutes: number, reporting: number, versions: number[] }>} daily
 * @property {string[]} adoption
 * @property {Row[]} versions
 * @property {Row[]} languages
 * @property {Row[]} countries
 * @property {Row[]} cities
 * @property {Row[]} platforms
 * @property {Row[]} features
 * @property {Row[]} errors
 * @property {Row[]} regular
 * @property {Row[]} views
 * @property {number[]} hours
 * @property {{ at: string, ok: boolean, message: string } | null} rollup
 */

/** The period kept on this device. */
function periodKept() {
	try {
		const n = Number(localStorage.getItem(PERIOD_KEY));
		return PERIODS.includes(n) ? n : 7;
	} catch {
		return 7;
	}
}

/** @returns {HTMLElement} The section, filled as the counts come. */
export function usageSection() {
	const section = h('section', { class: 'ws-block ws-usage' });
	const head = h('h2', { class: 'ws-block-title' }, t('Usage'));
	const body = h('div', { class: 'ws-usage-body' });
	let days = periodKept();
	/** @type {(() => void) | null} */
	let stopLive = null;

	const picker = h(
		'div',
		{ class: 'segmented ws-usage-periods', role: 'radiogroup', 'aria-label': t('Period') },
		...PERIODS.map((n) => {
			const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(n === days) }, n === 1 ? t('Today') : n === 365 ? t('A year') : t('{n} days', { n: num(n) }));
			b.addEventListener('click', () => {
				days = n;
				try {
					localStorage.setItem(PERIOD_KEY, String(n));
				} catch {
					// kept for this visit only
				}
				picker.querySelectorAll('button').forEach((o) => o.setAttribute('aria-checked', String(o === b)));
				load();
			});
			return b;
		}),
	);
	section.append(head, picker, body);

	const now = h('section', { class: 'ws-card ws-now' });
	const grid = h('div', { class: 'ws-grid ws-usage-grid' });
	const foot = h('p', { class: 'ws-quiet ws-usage-foot' });

	async function load() {
		body.replaceChildren(h('p', { class: 'ws-quiet' }, t('Fetching the counts…')));
		/** @type {Counts} */
		let s;
		try {
			s = await usageCounts(days);
		} catch (err) {
			body.replaceChildren(h('p', { class: 'ws-result', role: 'alert' }, err instanceof Error ? err.message : String(err)));
			return;
		}
		grid.replaceChildren(...cards(s));
		foot.replaceChildren(rollupLine(s.rollup));
		body.replaceChildren(now, grid, foot);
		if (!stopLive) startLive(now);
	}

	/** Stops the Now card's asking once the section leaves the page. */
	const watch = () => {
		if (section.isConnected) return setTimeout(watch, 5000);
		stopLive?.();
	};
	setTimeout(watch, 5000);

	/** @param {HTMLElement} card */
	function startLive(card) {
		/** @type {ReturnType<typeof setTimeout> | null} */
		let timer = null;
		let alive = true;
		const title = h('h2', null, h('i', { class: 'ws-now-dot', 'aria-hidden': 'true' }), t('Now'));
		const inner = h('div', { class: 'ws-now-body' }, h('p', { class: 'ws-quiet' }, t('Asking…')));
		const roll = h('button', { type: 'button', class: 'ws-text-btn' }, icon(ICONS.history, 14), ' ', t('Work out totals'));
		roll.addEventListener('click', async () => {
			/** @type {HTMLButtonElement} */ (roll).disabled = true;
			try {
				const r = await usageRollup();
				foot.replaceChildren(t('Totals worked out: {n} written.', { n: num(r.written) }));
				load();
			} catch (err) {
				foot.replaceChildren(h('span', { class: 'ws-result' }, err instanceof Error ? err.message : String(err)));
			} finally {
				/** @type {HTMLButtonElement} */ (roll).disabled = false;
			}
		});
		card.replaceChildren(h('div', { class: 'ws-card-head' }, title, roll), inner);
		const ask = async () => {
			if (timer) clearTimeout(timer);
			if (!alive) return;
			if (document.visibilityState === 'visible') {
				try {
					const l = await usageLive();
					if (alive) inner.replaceChildren(...liveView(l));
				} catch (err) {
					if (alive) inner.replaceChildren(h('p', { class: 'ws-quiet ws-now-error' }, err instanceof Error ? err.message : String(err)));
				}
			}
			if (alive) timer = setTimeout(ask, LIVE_EVERY);
		};
		const back = () => {
			if (document.visibilityState === 'visible') ask();
		};
		document.addEventListener('visibilitychange', back);
		ask();
		stopLive = () => {
			alive = false;
			if (timer) clearTimeout(timer);
			document.removeEventListener('visibilitychange', back);
			stopLive = null;
		};
	}

	load();
	return section;
}

/**
 * @param {{ at: string, window: number, now: number, recent: number, minutes: number[], countries: Row[], cities: Row[], platforms: Row[], versions: Row[], views: Row[] }} l
 */
function liveView(l) {
	const most = Math.max(1, ...l.minutes);
	const last = Math.floor(Date.parse(l.at) / 60000) * 60000;
	const clock = (/** @type {number} */ i) => new Date(last - (l.minutes.length - 1 - i) * 60000).toLocaleTimeString(getLang() === 'my' ? 'my' : 'en', { hour: '2-digit', minute: '2-digit' });
	const readout = h('p', { class: 'ws-readout', 'aria-live': 'polite' });
	const bars = h(
		'div',
		{ class: 'ws-minutes', role: 'img', 'aria-label': t('Sittings in front, per minute, the last 30 minutes') },
		...l.minutes.map((n, i) => h('i', { 'data-i': String(i), style: `height: ${Math.max(n ? 6 : 2, Math.round((n / most) * 100))}%` })),
	);
	const read = (/** @type {number} */ i) => {
		readout.replaceChildren(h('b', null, clock(i)), ' ', h('span', null, t('{n} reading', { n: num(l.minutes[i]) })));
		bars.querySelectorAll('i').forEach((bar, at) => bar.classList.toggle('is-on', at === i));
	};
	const at = (/** @type {Event} */ e) => /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest?.('[data-i]'))?.dataset.i;
	bars.addEventListener('pointerover', (e) => {
		const i = at(e);
		if (i != null) read(Number(i));
	});
	bars.addEventListener('pointerleave', () => read(l.minutes.length - 1));
	read(l.minutes.length - 1);
	const places = l.cities?.length ? l.cities.map((r) => ({ ...r, name: placeName(r.key) })) : l.countries.map((r) => ({ ...r, name: countryName(r.key) }));
	return [
		h(
			'div',
			{ class: 'ws-now-nums' },
			h('div', { title: t('A pulse in the last {n} minutes', { n: num(l.window) }) }, h('b', null, num(l.now)), h('span', null, t('reading now'))),
			h('div', null, h('b', { class: 'is-soft' }, num(l.recent)), h('span', null, t('in the last 30 minutes'))),
		),
		h('div', { class: 'ws-now-chart' }, readout, bars, h('div', { class: 'ws-bar-days' }, h('span', null, t('30 minutes ago')), h('span', null, t('just now')))),
		h(
			'div',
			{ class: 'ws-now-lists' },
			l.recent ? h('div', { class: 'ws-pairs' }, ...places.flatMap((r) => [h('span', null, r.name), h('b', null, num(r.n))])) : h('p', { class: 'ws-quiet' }, t('Nobody in the last half hour.')),
			l.recent ? h('div', { class: 'ws-legend' }, ...l.platforms.map((r) => h('span', null, h('i', { class: `is-${r.key}` }), platformName(r.key), ' ', h('b', null, num(r.n))))) : null,
			l.views.length ? h('p', { class: 'ws-quiet ws-now-views' }, t('In front: '), l.views.map((r) => `${viewName(r.key)} ${num(r.n)}`).join(' · ')) : null,
		),
	];
}

/** @param {Counts['rollup']} r */
function rollupLine(r) {
	if (!r) return t('The totals have not been worked out yet; the hourly rollup, or Work out totals, does it.');
	const when = new Date(r.at).toLocaleString(getLang() === 'my' ? 'my' : 'en', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
	return r.ok ? t('Totals worked out {when}: {message}', { when, message: r.message }) : t('The rollup failed {when}: {message}', { when, message: r.message });
}

/** A small line of the days' values, under a figure. @param {number[]} values */
function spark(values) {
	if (values.length < 2 || !values.some(Boolean)) return null;
	const ns = 'http://www.w3.org/2000/svg';
	const svg = document.createElementNS(ns, 'svg');
	svg.setAttribute('viewBox', '0 0 100 24');
	svg.setAttribute('preserveAspectRatio', 'none');
	svg.setAttribute('aria-hidden', 'true');
	svg.setAttribute('class', 'ws-spark');
	const most = Math.max(...values);
	const least = Math.min(...values);
	const line = document.createElementNS(ns, 'polyline');
	line.setAttribute('points', values.map((n, i) => `${((i * 100) / (values.length - 1)).toFixed(1)},${(22 - ((n - least) / (most - least || 1)) * 20).toFixed(1)}`).join(' '));
	line.setAttribute('vector-effect', 'non-scaling-stroke');
	svg.append(line);
	return svg;
}

/** @param {Counts} s */
function cards(s) {
	const change = (/** @type {number} */ now, /** @type {number} */ was) => {
		if (!was) return null;
		const pct = Math.round(((now - was) / was) * 100);
		return h('span', { class: pct >= 0 ? 'ws-up' : 'ws-down' }, `${pct >= 0 ? '+' : ''}${pct}% ${t('on the period before')}`);
	};
	const perDay = Math.round(s.totals.devices / s.days);
	const minutesEach = s.totals.reporting ? Math.round(s.totals.minutes / s.totals.reporting) : 0;
	const minutesBefore = s.previous.reporting ? Math.round(s.previous.minutes / s.previous.reporting) : 0;
	const devicesOf = (/** @type {Counts['daily'][number]} */ d) => PLATFORMS.reduce((a, p) => a + (d.devices[p] ?? 0), 0);
	const none = () => h('p', { class: 'ws-quiet' }, t('Nothing counted yet.'));
	const share = (/** @type {Row[]} */ rows) => {
		const all = rows.reduce((a, r) => a + r.n, 0) || 1;
		return rows.map((r) => ({ ...r, pct: Math.round((r.n / all) * 100) }));
	};
	/** Bars against the largest, with each one's share or count. */
	const meters = (/** @type {Row[]} */ rows, /** @type {(k: string) => string} */ label, count = false) => {
		if (!rows.some((r) => r.n)) return none();
		const top = Math.max(1, ...rows.map((r) => r.n));
		return h('div', { class: 'ws-meters' }, ...share(rows).flatMap((r) => [h('span', null, label(r.key)), h('i', { 'aria-hidden': 'true' }, h('span', { style: `width: ${Math.round((r.n / top) * 100)}%` })), h('b', null, count ? num(r.n) : `${r.pct}%`)]));
	};
	const card = (/** @type {string} */ title, /** @type {string} */ sub, /** @type {Array<Node | null>} */ ...parts) => h('section', { class: 'ws-card ws-third' }, h('h2', null, title), sub ? h('p', { class: 'ws-card-sub ws-card-sub-first' }, sub) : null, ...parts);
	/** A number, how it changed, and the days' line under it. */
	const figure = (/** @type {string} */ title, /** @type {string} */ value, /** @type {Node | string | null} */ under, /** @type {number[]} */ byDay) =>
		h('div', { class: 'ws-tile ws-kpi' }, h('span', { class: 'ws-tile-label' }, title), h('strong', { class: 'ws-tile-value' }, value), spark(byDay), h('span', { class: 'ws-tile-sub' }, under ?? ''));
	const busiest = s.hours.some(Boolean)
		? (() => {
				const at = s.hours.indexOf(Math.max(...s.hours));
				const shift = -new Date().getTimezoneOffset() / 60;
				const hr = (((at + shift) % 24) + 24) % 24;
				return t('Busiest {from}–{to}', { from: `${String(Math.floor(hr)).padStart(2, '0')}:00`, to: `${String((Math.floor(hr) + 1) % 24).padStart(2, '0')}:00` });
			})()
		: null;
	const regularName = (/** @type {string} */ k) => (k === '7' ? t('every day') : k === '1' ? t('one day of seven') : t('{n} days of seven', { n: k }));
	return [
		h(
			'div',
			{ class: 'ws-tiles ws-full' },
			figure(t('Devices a day'), num(perDay), change(s.totals.devices, s.previous.devices), s.daily.map(devicesOf)),
			figure(t('New devices'), num(s.totals.newDevices), change(s.totals.newDevices, s.previous.newDevices) ?? t('first day on the app'), s.daily.map((d) => d.newDevices)),
			figure(t('Lookups'), num(s.totals.lookups), change(s.totals.lookups, s.previous.lookups) ?? t('entries opened'), s.daily.map((d) => d.lookups)),
			figure(t('Time in front'), t('{n} min', { n: num(minutesEach) }), change(minutesEach, minutesBefore) ?? t('a day, a device on average'), s.daily.map((d) => (d.reporting ? d.minutes / d.reporting : 0))),
			figure(t('Sittings'), num(s.totals.sittings), t('times the app was opened'), s.daily.map((d) => d.sittings)),
		),
		devicesChart(s),
		card(t('Where'), t('devices by country'), meters(s.countries.slice(0, 5), countryName), s.cities.length ? h('p', { class: 'ws-card-sub' }, t('Cities')) : null, s.cities.length ? meters(s.cities.slice(0, 4), placeName) : null),
		card(t('How regular'), t('days used of the last seven'), meters(s.regular, regularName)),
		card(t('Languages'), t('the interface, by device'), meters(s.languages.slice(0, 4), languageName)),
		card(t('Pages in front'), t('from the pulses'), meters(s.views.slice(0, 6), viewName)),
		card(t('Features'), t('times used'), meters(s.features.filter((r) => r.n), featureName, true)),
		card(t('Versions'), t('devices by version'), adoptionChart(s), h('div', { class: 'ws-pairs' }, ...share(s.versions.slice(0, 4)).flatMap((r) => [h('span', null, r.key), h('b', null, `${r.pct}%`)]))),
		card(t('By hour'), t('sittings, in this device’s time'), hoursChart(s.hours), busiest ? h('p', { class: 'ws-quiet' }, busiest) : null),
		card(t('Errors'), t('errors the app met, by version'), s.errors.length ? h('div', { class: 'ws-pairs' }, ...s.errors.flatMap((r) => [h('span', null, r.key), h('b', null, num(r.n))])) : h('p', { class: 'ws-quiet' }, t('None.'))),
	];
}

/** Devices by day, stacked by platform. @param {Counts} s */
function devicesChart(s) {
	const most = Math.max(1, ...s.daily.map((d) => PLATFORMS.reduce((a, p) => a + (d.devices[p] ?? 0), 0)));
	const bars = h(
		'div',
		{ class: 'ws-bars', role: 'img', 'aria-label': t('Devices by day') },
		...s.daily.map((d) => {
			const all = PLATFORMS.reduce((a, p) => a + (d.devices[p] ?? 0), 0);
			return h(
				'div',
				{ class: 'ws-bar', title: `${dayName(d.day)}: ${num(all)}` },
				...PLATFORMS.filter((p) => d.devices[p]).map((p) => h('i', { class: `is-${p}`, style: `height: ${Math.round(((d.devices[p] ?? 0) / most) * 100)}%` })),
			);
		}),
	);
	return h(
		'section',
		{ class: 'ws-card ws-full' },
		h('h2', null, t('Devices by day')),
		bars,
		h('div', { class: 'ws-bar-days' }, h('span', null, dayName(s.daily[0]?.day ?? '')), h('span', null, dayName(s.daily[s.daily.length - 1]?.day ?? ''))),
		h('div', { class: 'ws-legend' }, ...s.platforms.map((r) => h('span', null, h('i', { class: `is-${r.key}` }), platformName(r.key), ' ', h('b', null, num(r.n))))),
	);
}

/** The top versions' share of devices by day: who has updated. @param {Counts} s */
function adoptionChart(s) {
	if (!s.adoption.length) return null;
	return h(
		'div',
		{ class: 'ws-bars ws-bars-short', role: 'img', 'aria-label': t('Versions by day') },
		...s.daily.map((d) => {
			const all = d.versions.reduce((a, n) => a + n, 0) || 1;
			return h('div', { class: 'ws-bar', title: dayName(d.day) }, ...d.versions.map((n, i) => h('i', { class: `is-v${Math.min(i, 4)}`, style: `height: ${Math.round((n / all) * 100)}%` })));
		}),
	);
}

/** Sittings by hour of the day, shifted to this device's time. @param {number[]} hours */
function hoursChart(hours) {
	if (!hours.some(Boolean)) return h('p', { class: 'ws-quiet' }, t('Nothing counted yet.'));
	const shift = Math.round(-new Date().getTimezoneOffset() / 60);
	const local = Array.from({ length: 24 }, (_, i) => hours[(((i - shift) % 24) + 24) % 24]);
	const most = Math.max(1, ...local);
	return h('div', { class: 'ws-bars ws-bars-short', role: 'img', 'aria-label': t('By hour') }, ...local.map((n, i) => h('div', { class: 'ws-bar', title: `${String(i).padStart(2, '0')}:00 · ${num(n)}` }, h('i', { style: `height: ${Math.round((n / most) * 100)}%` }))));
}

// ---------------------------------------------------------------- names

/** "Thu 10 Dec": a day of the counts (UTC days). @param {string} day */
const dayName = (day) => (day ? new Date(Date.parse(day)).toLocaleDateString(getLang() === 'my' ? 'my' : 'en', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

/** A country by its two letters, in the interface's language; XX is not known. @param {string} code */
function countryName(code) {
	if (code === 'XX') return t('Not known');
	try {
		return new Intl.DisplayNames([getLang() === 'my' ? 'my' : 'en'], { type: 'region' }).of(code) ?? code;
	} catch {
		return code;
	}
}

/** A city as the counts key it, NO:Oslo: "Oslo, Norway". @param {string} key */
function placeName(key) {
	const [country, ...rest] = key.split(':');
	const city = rest.join(':');
	return city ? `${city}, ${countryName(country)}` : countryName(country);
}

/** @param {string} code */
function languageName(code) {
	try {
		return new Intl.DisplayNames([getLang() === 'my' ? 'my' : 'en'], { type: 'language' }).of(code) ?? code;
	} catch {
		return code;
	}
}

/** @param {string} key */
const platformName = (key) => ({ web: t('Web'), ios: 'iOS', android: 'Android', desktop: t('Desktop') })[key] ?? key;

/** @param {string} key */
const viewName = (key) =>
	/** @type {Record<string, string>} */ ({ home: t('Home'), definition: t('Definition'), grammar: t('Grammar'), practice: t('Practice'), liked: t('Liked'), more: t('More'), offline: t('Offline'), workspace: t('Workspace'), contact: t('Contact'), support: t('Support MyOrdbok'), about: t('About') })[key] ?? key;

/** @param {string} key */
const featureName = (key) =>
	/** @type {Record<string, string>} */ ({
		'look-en': t('English lookups'),
		'look-my': t('Myanmar lookups'),
		search: t('Searches'),
		practice: t('Practice rounds'),
		rating: t('Ratings'),
		say: t('Pronunciations played'),
		share: t('Shares'),
		grammar: t('Grammar'),
		offline: t('Offline packs'),
		comment: t('Comments'),
		liked: t('Liked'),
		guide: t('Guide'),
	})[key] ?? key;
