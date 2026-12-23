// @ts-check
/**
 * How MyOrdbok is used: what the workspace's Overview shows (docs/usage.md).
 * Nothing that names a reader, a device or an address is written anywhere;
 * the address only meets the rate limits, as Cloudflare counts them.
 *
 *   POST /api/ping           each device, once a day it is used: what it did
 *                            since it last said (below), as plain numbers
 *   POST /api/pulse          { view, sitting } once a minute while the app is
 *                            in front; the sitting is a random id the app holds
 *                            in memory for as long as it is open, never stored
 *   GET  /api/counts?days=1|7|30|365
 *                            admins and owners: the daily totals (usage_daily),
 *                            by day and in all, with the period before
 *   POST /api/counts/rollup  admins and owners: the totals worked out now
 *   GET  /api/counts/live    admins and owners: the last 30 minutes, from the
 *                            pulses
 *
 * Pings and pulses go to Workers Analytics Engine (lib/analytics-engine.js);
 * the hourly rollup (lib/usage-rollup.js) keeps the day's totals in D1. The
 * platform and version are the app's own header (x-myordbok-app); a page of
 * the site is the web, at the site's own version. The country is
 * Cloudflare's, from the request, and so is the city (its estimate).
 *
 * A ping:
 *   lang       the interface language (required)
 *   lookups    entries opened
 *   first      true on the device's first day
 *   days       days the app was used of the last seven, today among them
 *   minutes    minutes the app was in front
 *   features   { 'look-en', 'look-my', search, practice, rating, say, share,
 *              grammar, offline, comment }: times used
 *   errors     errors the app met
 *   again      true on a top-up later the same day: it adds to the numbers
 *              without counting the device (no first, days, version,
 *              country or language counted again)
 */
import { AppError } from '../../shared/errors.js';
import { atLeast } from '../../shared/roles.js';
import { dataset, query, writer } from '../lib/analytics-engine.js';
import { appOf } from '../lib/guard.js';
import { json } from '../lib/http.js';
import { currentMember } from '../lib/session.js';
import { getSettings } from '../lib/settings.js';
import { dayOf, rollup, siteOf } from '../lib/usage-rollup.js';

const NO_STORE = { headers: { 'cache-control': 'no-store' } };
const LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
const SITTING = /^[a-z0-9]{8,32}$/i;
const VIEW = /^[a-z0-9][a-z0-9:._-]{0,39}$/i;
const COUNTRY = /^[A-Z]{2}$/;
/** More than this in a day from one device is not reading; it is capped. */
const LOOKUPS_MAX = 5000;
const TIMES_MAX = 10000;
export const FEATURES = Object.freeze(['look-en', 'look-my', 'search', 'practice', 'rating', 'say', 'share', 'grammar', 'offline', 'comment', 'liked', 'guide']);
export const PERIODS = Object.freeze([1, 7, 30, 365]);
const PLATFORMS = ['android', 'ios', 'web', 'desktop'];
/** A sitting with a pulse this recently is "reading now", unless the Overview asks for 2 or 5. */
const NOW_MINUTES = 3;
const NOW_CHOICES = [2, 3, 5];
const LIVE_MINUTES = 30;

/** @typedef {import('../lib/analytics-engine.js').AnalyticsEnv & { APP: D1Database, VERSION?: string }} CountingEnv */

/** The site's usage settings, in one read. @param {CountingEnv} env */
const usageSettings = (env) => getSettings(env, /** @type {const} */ (['usage.counting', 'usage.live', 'usage.staff', 'usage.city']));

/**
 * Platform, version, country and city of a request. The city is Cloudflare's
 * estimate from the address (request.cf.city), which is not kept; empty
 * where it has none, or where an owner turned cities off (usage.city).
 * @param {Request} request
 * @param {{ 'usage.city': string }} set
 * @param {string} siteVersion
 */
function origin(request, set, siteVersion) {
	const app = appOf(request);
	const country = (request.headers.get('cf-ipcountry') ?? '').toUpperCase();
	const cf = /** @type {{ city?: unknown } | undefined} */ (/** @type {any} */ (request).cf);
	const city = set['usage.city'] === 'on' && typeof cf?.city === 'string' ? cf.city.replace(/[,:\t\n]/g, ' ').trim().slice(0, 30) : '';
	return {
		platform: app ? app.split('/')[0] : 'web',
		version: app ? app.split('/')[1].replace('+', '.') : siteVersion,
		country: COUNTRY.test(country) && country !== 'T1' ? country : 'XX',
		city,
	};
}

/** @param {unknown} value @param {string} name @param {number} most */
const whole = (value, name, most) => {
	const n = value ?? 0;
	if (!Number.isInteger(n) || /** @type {number} */ (n) < 0) throw new AppError('bad_request', `${name} is a whole number, 0 or more`);
	return Math.min(/** @type {number} */ (n), most);
};

/**
 * { name: n } with names from a list.
 * @param {unknown} value @param {string} name @param {(k: string) => boolean} allowed
 * @returns {[string, number][]}
 */
function times(value, name, allowed) {
	if (value == null) return [];
	if (typeof value !== 'object' || Array.isArray(value)) throw new AppError('bad_request', `${name} is { name: times }`);
	return Object.entries(value)
		.map(([k, n]) => {
			if (!allowed(k)) throw new AppError('bad_request', `${name} holds ${JSON.stringify(k)}, which is not counted`);
			return /** @type {[string, number]} */ ([k, whole(n, `${name}.${k}`, TIMES_MAX)]);
		})
		.filter(([, n]) => n > 0);
}

/** @param {Request} request */
async function bodyOf(request) {
	const data = await request.json().catch(() => null);
	if (!data || typeof data !== 'object' || Array.isArray(data)) throw new AppError('bad_request', 'Send the counts as an object');
	return /** @type {Record<string, unknown>} */ (data);
}

/**
 * Whether this request's device counts: a signed-in admin's or owner's does
 * not, unless the site counts staff (usage.staff).
 * @param {Request} request @param {CountingEnv} env @param {{ 'usage.staff': string }} set
 */
async function staffSkipped(request, env, set) {
	if (set['usage.staff'] === 'counted') return false;
	const me = await currentMember(request, /** @type {any} */ (env)).catch(() => null);
	return me !== null && atLeast(me.role, 'admin');
}

/** @param {Request} request @param {CountingEnv} env @param {string} siteVersion */
export async function ping(request, env, siteVersion) {
	const usage = writer(env);
	const set = await usageSettings(env);
	const data = await bodyOf(request);
	const lookups = whole(data.lookups, 'lookups', LOOKUPS_MAX);
	if (typeof data.lang !== 'string' || !LANG.test(data.lang)) throw new AppError('bad_request', 'lang is an interface language code');
	if (data.first != null && typeof data.first !== 'boolean') throw new AppError('bad_request', 'first is true or false');
	if (data.again != null && typeof data.again !== 'boolean') throw new AppError('bad_request', 'again is true or false');
	const again = data.again === true;
	const days = whole(data.days, 'days', 7);
	const minutes = whole(data.minutes, 'minutes', 1440);
	const errors = whole(data.errors, 'errors', TIMES_MAX);
	const features = times(data.features, 'features', (k) => FEATURES.includes(k));
	// Turned off by an owner, or a staff device: taken, so the app does not keep it to send again, and not kept.
	if (set['usage.counting'] === 'off' || (await staffSkipped(request, env, set))) return json({ ok: true, counted: false }, NO_STORE);
	const { platform, version, country, city } = origin(request, set, siteVersion);
	usage.writeDataPoint({
		// A top-up is kept apart, so the rollup does not count its device again.
		indexes: [again ? 'more' : 'ping'],
		blobs: [platform, version, country, data.lang, features.map(([k, n]) => `${k}:${n}`).join(','), city],
		doubles: [lookups, !again && data.first ? 1 : 0, again ? 0 : days, minutes, errors],
	});
	return json({ ok: true }, NO_STORE);
}

/** @param {Request} request @param {CountingEnv} env @param {string} siteVersion */
export async function pulse(request, env, siteVersion) {
	const usage = writer(env);
	const set = await usageSettings(env);
	const data = await bodyOf(request);
	if (typeof data.sitting !== 'string' || !SITTING.test(data.sitting)) throw new AppError('bad_request', 'sitting is a random id of 8 to 32 letters and digits');
	if (typeof data.view !== 'string' || !VIEW.test(data.view)) throw new AppError('bad_request', 'view is the name of what is in front');
	if (set['usage.counting'] === 'off' || set['usage.live'] === 'off' || (await staffSkipped(request, env, set))) return json({ ok: true, counted: false }, NO_STORE);
	const { platform, version, country, city } = origin(request, set, siteVersion);
	usage.writeDataPoint({ indexes: ['pulse'], blobs: [platform, version, country, data.view, data.sitting, city] });
	return json({ ok: true }, NO_STORE);
}

/** @param {Request} request @param {CountingEnv} env */
async function admin(request, env) {
	const me = await currentMember(request, /** @type {any} */ (env));
	if (!me || !atLeast(me.role, 'admin')) throw new AppError('forbidden', 'Only admins and owners see the counts.');
	return me;
}

/**
 * The daily totals of a period, by day and in all, with the period before.
 * @param {Request} request @param {CountingEnv} env
 */
export async function stats(request, env) {
	await admin(request, env);
	const days = Number(new URL(request.url).searchParams.get('days') ?? 7);
	if (!PERIODS.includes(days)) throw new AppError('bad_request', `days is one of ${PERIODS.join(', ')}`);
	const site = siteOf(env);
	const today = new Date();
	const back = (/** @type {number} */ n) => dayOf(new Date(today.getTime() - n * 86400000));
	const from = back(days - 1);
	const before = back(2 * days - 1);
	const { results } = await env.APP.prepare('SELECT day, metric, key, n FROM usage_daily WHERE site = ?1 AND day >= ?2 ORDER BY day').bind(site, before).all();
	const rows = /** @type {{ day: string, metric: string, key: string, n: number }[]} */ (results);
	const now = rows.filter((r) => r.day >= from);
	const was = rows.filter((r) => r.day < from);
	const sum = (/** @type {typeof rows} */ list, /** @type {string} */ metric) => list.filter((r) => r.metric === metric).reduce((a, r) => a + Number(r.n), 0);
	const byKey = (/** @type {typeof rows} */ list, /** @type {string} */ metric) => {
		/** @type {Map<string, number>} */
		const out = new Map();
		for (const r of list) if (r.metric === metric) out.set(r.key, (out.get(r.key) ?? 0) + Number(r.n));
		return [...out].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
	};
	const dayList = Array.from({ length: days }, (_, i) => back(days - 1 - i));
	/** @type {Map<string, typeof rows>} */
	const at = new Map();
	for (const r of now) {
		if (!at.has(r.day)) at.set(r.day, []);
		at.get(r.day)?.push(r);
	}
	const versions = byKey(now, 'version');
	const top = versions.slice(0, 4).map((v) => v.key);
	const daily = dayList.map((day) => {
		const list = at.get(day) ?? [];
		const of = (/** @type {string} */ metric, key = '') => Number(list.find((r) => r.metric === metric && r.key === key)?.n ?? 0);
		const all = list.filter((r) => r.metric === 'version').reduce((a, r) => a + Number(r.n), 0);
		return {
			day,
			devices: Object.fromEntries(PLATFORMS.map((p) => [p, of('devices', p)])),
			lookups: of('lookups'),
			newDevices: PLATFORMS.reduce((a, p) => a + of('new', p), 0),
			sittings: of('sittings'),
			minutes: of('minutes'),
			reporting: list.filter((r) => r.metric === 'regular').reduce((a, r) => a + Number(r.n), 0),
			versions: [...top.map((v) => of('version', v)), all - top.reduce((a, v) => a + of('version', v), 0)],
		};
	});
	const hours = Array.from({ length: 24 }, (_, h) => sum(now.filter((r) => r.key === String(h).padStart(2, '0')), 'hour'));
	const ran = await env.APP.prepare('SELECT ran_at, ok, message FROM usage_rollups WHERE site = ?1').bind(site).first();
	return json(
		{
			days,
			from,
			to: back(0),
			site,
			totals: {
				devices: sum(now, 'devices'),
				lookups: sum(now, 'lookups'),
				newDevices: sum(now, 'new'),
				minutes: sum(now, 'minutes'),
				reporting: sum(now, 'regular'),
				sittings: sum(now, 'sittings'),
				errors: sum(now, 'errors'),
			},
			previous: { devices: sum(was, 'devices'), lookups: sum(was, 'lookups'), newDevices: sum(was, 'new'), minutes: sum(was, 'minutes'), reporting: sum(was, 'regular') },
			daily,
			adoption: top,
			versions: versions.slice(0, 6),
			languages: byKey(now, 'lang'),
			countries: byKey(now, 'country').slice(0, 12),
			cities: byKey(now, 'city').slice(0, 12),
			platforms: byKey(now, 'devices'),
			features: byKey(now, 'feature'),
			errors: byKey(now, 'errors').slice(0, 6),
			regular: ['1', '2-3', '4-6', '7'].map((key) => ({ key, n: Number(byKey(now, 'regular').find((r) => r.key === key)?.n ?? 0) })),
			views: byKey(now, 'view').slice(0, 8),
			hours,
			rollup: ran ? { at: new Date(Number(ran.ran_at) * 1000).toISOString(), ok: Number(ran.ok) === 1, message: ran.message } : null,
		},
		NO_STORE,
	);
}

/** @param {Request} request @param {CountingEnv} env @param {typeof fetch} [fetcher] */
export async function rollupNow(request, env, fetcher = fetch) {
	await admin(request, env);
	return json(await rollup(env, { fetcher }), NO_STORE);
}

/**
 * The last 30 minutes: per minute, the sittings in front; reading now; and
 * by country, platform, version and view.
 * @param {Request} request @param {CountingEnv} env @param {typeof fetch} [fetcher]
 */
export async function live(request, env, fetcher = fetch) {
	await admin(request, env);
	const asked = new URL(request.url).searchParams.get('window');
	const window = asked === null ? NOW_MINUTES : Number(asked);
	if (!NOW_CHOICES.includes(window)) throw new AppError('bad_request', `window is one of ${NOW_CHOICES.join(', ')} (minutes)`);
	const ds = dataset(env);
	const recent = `index1 = 'pulse' AND timestamp > now() - INTERVAL '${LIVE_MINUTES}' MINUTE`;
	const [minutes, sittings] = await Promise.all([
		query(env, `SELECT toStartOfInterval(timestamp, INTERVAL '1' MINUTE) AS minute, count(DISTINCT blob5) AS n FROM ${ds} WHERE ${recent} GROUP BY minute ORDER BY minute`, fetcher),
		query(
			env,
			`SELECT blob5 AS sitting, argMax(blob1, timestamp) AS platform, argMax(blob2, timestamp) AS version, argMax(blob3, timestamp) AS country, argMax(blob4, timestamp) AS view, argMax(blob6, timestamp) AS city, toUnixTimestamp(max(timestamp)) AS last FROM ${ds} WHERE ${recent} GROUP BY sitting`,
			fetcher,
		),
	]);
	const at = Math.floor(Date.now() / 1000);
	const start = Math.floor(at / 60) * 60 - (LIVE_MINUTES - 1) * 60;
	const per = new Map(minutes.map((r) => [Math.floor(Date.parse(`${String(r.minute).replace(' ', 'T')}Z`) / 1000), Number(r.n)]));
	const nowOnes = sittings.filter((s) => at - Number(s.last) <= window * 60);
	const tally = (/** @type {Record<string, string | number>[]} */ list, /** @type {string} */ field) => {
		/** @type {Map<string, number>} */
		const out = new Map();
		for (const r of list) out.set(String(r[field]), (out.get(String(r[field])) ?? 0) + 1);
		return [...out].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
	};
	return json(
		{
			at: new Date(at * 1000).toISOString(),
			window,
			now: nowOnes.length,
			recent: sittings.length,
			minutes: Array.from({ length: LIVE_MINUTES }, (_, i) => per.get(start + i * 60) ?? 0),
			countries: tally(sittings, 'country').slice(0, 6),
			cities: tally(
				sittings.filter((s) => s.city).map((s) => ({ place: `${s.country}:${s.city}` })),
				'place',
			).slice(0, 6),
			platforms: tally(sittings, 'platform'),
			versions: tally(sittings, 'version').slice(0, 4),
			views: tally(nowOnes, 'view').slice(0, 6),
		},
		NO_STORE,
	);
}
