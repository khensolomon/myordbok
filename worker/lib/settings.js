// @ts-check
/**
 * Site settings admins change in the workspace (table settings, migration
 * 0005). Each known key has a default and a check; a key not listed here is
 * refused, and a stored value that no longer passes its check is an error,
 * not a quiet return to the default.
 */
import { ACCESS } from '../../shared/packs.js';
import { AppError } from '../../shared/errors.js';

const onOff = (/** @type {unknown} */ v) => v === 'on' || v === 'off';

/** Lines of the home page's invitation: 1 to 12, each English (1–140) and, if given, Myanmar (up to 200). */
export const SUPPORT_LINES_MAX = 12;
const supportLines = (/** @type {unknown} */ v) =>
	Array.isArray(v) &&
	v.length >= 1 &&
	v.length <= SUPPORT_LINES_MAX &&
	v.every(
		(l) =>
			l !== null &&
			typeof l === 'object' &&
			Object.keys(l).every((k) => k === 'en' || k === 'my') &&
			typeof l.en === 'string' &&
			l.en.trim().length >= 1 &&
			l.en.length <= 140 &&
			(l.my === undefined || (typeof l.my === 'string' && l.my.length <= 200)),
	);
/** @param {number} min @param {number} max */
const whole = (min, max) => (/** @type {unknown} */ v) => Number.isInteger(v) && /** @type {number} */ (v) >= min && /** @type {number} */ (v) <= max;

/**
 * Every setting: its default, its check, and what it does. Start, stop and
 * pause switches, and a few numbers, all read when they are used, so a
 * change takes effect at once, without a release.
 * @type {Record<string, { fallback: unknown, valid: (v: unknown) => boolean, about: string }>}
 */
export const SETTINGS = {
	'site.readonly': {
		fallback: 'off',
		valid: onOff,
		about: 'Read-only: every write but signing in (linking the app too) and this setting is refused (ratings, suggestions, comments, messages, reviews); reading and searching go on.',
	},
	'signup.open': { fallback: 'on', valid: onOff, about: 'Whether a sign-in may create a new account. Members who have one still sign in.' },
	'signin.apple': {
		fallback: 'on',
		valid: (v) => v === 'on' || v === 'existing' || v === 'off',
		about: 'Sign in with Apple: on; existing (members who already sign in with Apple still do, and are asked to add Google or GitHub; no new Apple accounts or links); off (not offered). Needs the Apple configuration (docs/deploy.md, Sign-in).',
	},
	'comments.open': { fallback: 'on', valid: (v) => v === 'on' || v === 'off' || v === 'hidden', about: 'Comments on entries: on, closed to new ones (off), or hidden from entries altogether (hidden).' },
	'comments.daily': { fallback: 30, valid: whole(1, 500), about: 'Most comments one member posts in a day.' },
	'comments.newcomer': { fallback: 3, valid: whole(0, 100), about: 'Most comments an account posts on its first day; 0: none until a day has passed.' },
	'suggestions.open': { fallback: 'on', valid: onOff, about: 'Whether members may suggest changes to entries.' },
	'edits.live': {
		fallback: 'on',
		valid: onOff,
		about: 'Whether edits an admin or owner approved are shown to readers at once, before the data release that carries them; off shows the release alone.',
	},
	'ratings.open': { fallback: 'on', valid: onOff, about: 'Whether readers may rate entries and meanings; off hides the thumbs.' },
	'quiz.open': { fallback: 'on', valid: onOff, about: 'Whether word pages offer “Test yourself” and the practice page its rounds. Questions are made and progress kept on each device.' },
	'help.open': { fallback: 'on', valid: onOff, about: 'Whether signed-in members are asked spelling and meaning questions after a round of Test yourself, for editors to decide on.' },
	'contact.open': { fallback: 'on', valid: onOff, about: 'Whether the contact form takes messages.' },
	'searches.count': { fallback: 'on', valid: onOff, about: 'Whether search pages are counted (search_counts).' },
	'searches.keep_days': { fallback: 0, valid: (v) => v === 0 || whole(30, 36500)(v), about: 'Search counts older than this many days are deleted as new ones come in; 0 keeps them all.' },
	'home.popular': { fallback: 'on', valid: onOff, about: 'Whether the home page lists the words searched most this week.' },
	'home.popular_min': { fallback: 3, valid: whole(1, 1000), about: 'Searches a word needs in a week before the home page lists it.' },
	'offline.access': {
		fallback: 'members',
		valid: (v) => typeof v === 'string' && /** @type {readonly string[]} */ (ACCESS).includes(v),
		about: 'Who may download the offline definitions and related words: members or everyone. Word lists are open to all.',
	},
	'offline.daily': { fallback: 6, valid: whole(1, 100), about: 'Most downloads of the offline definitions one member makes in a day.' },
	'support.lines': {
		fallback: [
			{ en: 'Free since 2010, kept going by readers.', my: '၂၀၁၀ ကတည်းက အခမဲ့၊ စာဖတ်သူများက ဆက်လက်ရှင်သန်စေသည်။' },
			{ en: 'No advertising, no paywall: readers keep MyOrdbok free.', my: 'ကြော်ငြာမရှိ၊ ငွေပေးစရာမလို − စာဖတ်သူများက MyOrdbok ကို အခမဲ့ ဆက်ရှိစေသည်။' },
			{ en: 'Built by one person, kept running by readers like you.', my: 'လူတစ်ဦးတည်း တည်ဆောက်ပြီး သင့်လို စာဖတ်သူများက ဆက်လည်ပတ်စေသည်။' },
			{ en: 'Found what you needed? Help keep it free for the next reader.', my: 'လိုချင်တာ တွေ့ပြီလား။ နောက်စာဖတ်သူအတွက် အခမဲ့ ဆက်ရှိအောင် ကူညီပါ။' },
		],
		valid: supportLines,
		about: 'The lines of the home page’s invitation, one shown at a time and a different one each visit; edited in Sponsors.',
	},
	'support.monthly_cost': { fallback: 0, valid: whole(0, 100000), about: 'What running MyOrdbok costs a month, in whole US dollars, shown on the Support page; 0 shows no cost line. Edited in Sponsors.' },
	'support.ask': { fallback: 'on', valid: onOff, about: 'Whether pages invite readers to support MyOrdbok (a line on the home page). The Support page and its link stay either way; members who support it never see an invitation.' },
	// Counting the app's use (routes/counting.js, docs/usage.md).
	'usage.counting': { fallback: 'on', valid: onOff, about: 'Whether the app’s use is counted at all. Off: the site keeps nothing and the apps stop sending.' },
	'usage.live': { fallback: 'on', valid: onOff, about: 'Whether devices pulse while in front, for the Overview’s Now card. Off: the daily counts go on without it.' },
	'usage.pulse': { fallback: 60, valid: (v) => v === 30 || v === 60 || v === 120, about: 'Seconds between a device’s pulses while it is in front: 30, 60 or 120.' },
	'usage.staff': { fallback: 'skipped', valid: (v) => v === 'skipped' || v === 'counted', about: 'Whether signed-in admins’ and owners’ devices count: skipped (the default) or counted.' },
	'usage.city': { fallback: 'on', valid: onOff, about: 'Whether Cloudflare’s estimate of the city is kept with the country. Off: the country only.' },
	'usage.keep': { fallback: 'forever', valid: (v) => v === 'forever' || v === '2y' || v === '1y', about: 'How long the daily totals stay: forever, 2y or 1y; the hourly rollup removes older ones.' },
	'offline.words_auto': { fallback: 'on', valid: onOff, about: 'Whether the word lists download by themselves after a first visit.' },
};

/**
 * Several settings in one read.
 * @template {string} K
 * @param {{ APP: D1Database }} env
 * @param {readonly K[]} keys
 * @returns {Promise<Record<K, any>>}
 */
export async function getSettings(env, keys) {
	for (const k of keys) if (!SETTINGS[k]) throw new AppError('internal', `No setting ${k}`);
	const { results } = await env.APP.prepare('SELECT key, value FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(keys)).all();
	const stored = new Map(results.map((r) => [String(r.key), String(r.value)]));
	/** @type {Record<string, unknown>} */
	const out = {};
	for (const k of keys) {
		const raw = stored.get(k);
		if (raw === undefined) {
			out[k] = SETTINGS[k].fallback;
			continue;
		}
		const value = JSON.parse(raw);
		if (!SETTINGS[k].valid(value)) throw new AppError('internal', `Setting ${k} holds ${raw}, which is no longer allowed; set it again in the workspace.`);
		out[k] = value;
	}
	return /** @type {Record<K, any>} */ (out);
}

/**
 * Refuses a write while a switch is off.
 * @param {{ APP: D1Database }} env
 * @param {string} key  An on/off setting.
 * @param {string} message  Said when it is off.
 */
export async function requireOn(env, key, message) {
	if ((await getSetting(env, key)) !== 'on') throw new AppError('forbidden', message);
}

/**
 * @param {{ APP: D1Database }} env
 * @param {string} key
 */
export async function getSetting(env, key) {
	const known = SETTINGS[key];
	if (!known) throw new AppError('internal', `No setting ${key}`);
	const row = /** @type {{ value: string } | null} */ (await env.APP.prepare('SELECT value FROM settings WHERE key = ?1').bind(key).first());
	if (!row) return known.fallback;
	const value = JSON.parse(row.value);
	if (!known.valid(value)) throw new AppError('internal', `Setting ${key} holds ${row.value}, which is no longer allowed; set it again in the workspace.`);
	return value;
}

/**
 * Every setting with its value, for the workspace.
 * @param {{ APP: D1Database }} env
 */
export async function allSettings(env) {
	const { results } = await env.APP.prepare('SELECT key, value, updated_at, updated_by FROM settings').all();
	const stored = new Map(results.map((r) => [String(r.key), r]));
	return Object.entries(SETTINGS).map(([key, s]) => {
		const row = stored.get(key);
		return { key, value: row ? JSON.parse(String(row.value)) : s.fallback, fallback: s.fallback, about: s.about, updated_at: row ? Number(row.updated_at) : null };
	});
}

/**
 * @param {{ APP: D1Database }} env
 * @param {string} key
 * @param {unknown} value
 * @param {number} by  The admin's id.
 */
export async function setSetting(env, key, value, by) {
	// Own keys only: "constructor" is on every object, and is no setting.
	const known = Object.hasOwn(SETTINGS, key) ? SETTINGS[key] : null;
	if (!known) throw new AppError('bad_request', `No setting ${key}`);
	if (!known.valid(value)) throw new AppError('bad_request', `${JSON.stringify(value)} is not allowed for ${key}`);
	await env.APP.prepare(
		`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?1, ?2, unixepoch(), ?3)
		 ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
	)
		.bind(key, JSON.stringify(value), by)
		.run();
}
