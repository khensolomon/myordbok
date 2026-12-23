// @ts-check
/**
 * Dictionary data for the reader. Online first; when the network is not
 * there, one word's answer and the search box's suggestions come from the
 * offline copy on this device (offline.js), marked offline: true, and
 * anything that copy lacks fails as it would have.
 *
 * Lookups are kept for the session (the last LOOKUPS_KEPT), so going back
 * and forth between the words of a sentence fetches each word once.
 */
import { getJSON, postJSON } from '#platform/http.js';
import { AppError } from '#shared/errors.js';
import { lookupOffline, suggestOffline } from './offline.js';
import { normalizeQuery } from '#shared/validate.js';

const LOOKUPS_KEPT = 50;
/** @type {Map<string, Promise<any>>} */
const lookups = new Map();
/** @type {Map<string, Promise<any>>} */
const readings = new Map();

/**
 * A request kept for the session: the same URL is asked once, and a failed
 * one is asked again next time. The most recently used are kept.
 * @param {Map<string, Promise<any>>} store
 * @param {string} url
 */
function kept(store, url) {
	const hit = store.get(url);
	if (hit) {
		store.delete(url);
		store.set(url, hit);
		return hit;
	}
	const pending = getJSON(url);
	store.set(url, pending);
	pending.catch(() => store.delete(url));
	if (store.size > LOOKUPS_KEPT) store.delete(/** @type {string} */ (store.keys().next().value));
	return pending;
}

/** Forgets the answers kept for the session: the next ask goes to the server (pull to refresh). */
export function forgetKept() {
	lookups.clear();
	readings.clear();
}

/**
 * What a query is (entry, phrase, sentence or nothing), in one request.
 * @param {string} q
 * @returns {Promise<import('#shared/types.js').Reading>}
 */
export function read(q) {
	// Without a connection, the device reads it the same way (read-offline.js), loaded only then.
	return kept(readings, `/api/read?q=${encodeURIComponent(q)}`).catch((err) => offlineOr(err, async () => (await import('./read-offline.js')).readOffline(normalizeQuery(q))));
}

/**
 * When the network failed, the answer from this device; otherwise, or when
 * the device has none, the error itself.
 * @template T
 * @param {unknown} err
 * @param {() => Promise<T | null>} fromDevice
 * @returns {Promise<T>}
 */
async function offlineOr(err, fromDevice) {
	if (!(err instanceof AppError && err.code === 'unavailable')) throw err;
	const answer = await fromDevice().catch(() => null);
	if (answer === null) throw err;
	return answer;
}

/**
 * Keeps a lookup that arrived with something else, so it is not fetched again.
 * @param {string} q
 * @param {import('#shared/types.js').LookupResult} result
 */
export function remember(q, result) {
	lookups.set(`/api/lookup?q=${encodeURIComponent(q)}`, Promise.resolve(result));
}

/**
 * Headwords starting with `q`, for the search box.
 * @param {string} q
 * @returns {Promise<import('#shared/types.js').Suggestions>}
 */
export function suggest(q) {
	return getJSON(`/api/suggest?q=${encodeURIComponent(q)}`).catch((err) =>
		offlineOr(err, async () => {
			const words = await suggestOffline(q);
			return words ? { q, lang: /[\u1000-\u109f]/.test(q) ? 'my' : 'en', words } : null;
		}),
	);
}

/**
 * "Did you mean": headwords one edit away from `q`.
 * @param {string} q
 * @returns {Promise<import('#shared/types.js').Spelling>}
 */
export function spelling(q) {
	return getJSON(`/api/spelling?q=${encodeURIComponent(q)}`).catch((err) => offlineOr(err, async () => ({ q, words: await (await import('./read-offline.js')).closeOffline(q) })));
}

/**
 * Everything the dictionary knows about `q`.
 * @param {string} q
 * @returns {Promise<import('#shared/types.js').LookupResult>}
 */
export function lookup(q) {
	return kept(lookups, `/api/lookup?q=${encodeURIComponent(q)}`).catch((err) => offlineOr(err, () => lookupOffline(q)));
}

/** True when the reader has asked to save data (Save-Data, Data Saver). */
export function savingData() {
	const connection = /** @type {{ connection?: { saveData?: boolean } }} */ (navigator).connection;
	return connection?.saveData === true;
}

/**
 * @typedef {{ likes: number, dislikes: number, mine: -1 | 0 | 1 }} Counts
 * @typedef {{ lang: 'en' | 'my', word: string, likes: number, dislikes: number, mine: -1 | 0 | 1, senses: Record<string, Counts>, signedIn: boolean }} Reactions
 *   senses: counts per sense id, for the meaning each has now.
 */

/**
 * Likes and dislikes of an entry, and the member's own. Never kept: it
 * changes as members react.
 * @param {'en' | 'my'} lang
 * @param {string} word
 * @returns {Promise<Reactions>}
 */
export function reactions(lang, word) {
	return getJSON(`/api/reactions?${new URLSearchParams({ lang, word })}`);
}

/**
 * @param {'en' | 'my'} lang
 * @param {string} word
 * @param {-1 | 0 | 1} value  0 takes the reaction back.
 * @param {number} [senseId]  One sense of the entry instead of the entry.
 * @returns {Promise<Reactions>}
 */
export function react(lang, word, value, senseId) {
	return postJSON('/api/reactions', senseId === undefined ? { lang, word, value } : { lang, word, value, sense_id: senseId });
}

/**
 * @typedef {object} EditableSense
 * @property {number} id
 * @property {string} word
 * @property {number} wrte
 * @property {string} type
 * @property {string} sense
 * @property {string | null} exam
 */

/**
 * @typedef {object} OwnEdit
 * @property {number} id
 * @property {'edit' | 'delete' | 'add'} action
 * @property {number | null} sense_id
 * @property {string | null} field
 * @property {string | null} old_value
 * @property {string | null} new_value
 * @property {string | null} data
 * @property {string} status
 * @property {boolean} live  Shown to readers now, before the release that carries it.
 * @property {string | null} review_note
 */

/**
 * The senses of a headword with their ids, to suggest changes against
 * (signed in only).
 * @param {'en' | 'my'} lang
 * @param {string} word
 * @param {boolean} [fresh]  Editors: with the live edits read anew (the studio, after saving).
 * @returns {Promise<{ senses: EditableSense[], types: Array<{ id: number, name: string }>, kinds: Array<{ id: number, name: string }>, mine: OwnEdit[], role: string }>}
 */
export function editableSenses(lang, word, fresh = false) {
	return getJSON(`/api/senses?${new URLSearchParams(fresh ? { lang, word, fresh: '1' } : { lang, word })}`);
}

/**
 * @param {Record<string, unknown>} suggestion  See worker/routes/contribute.js.
 * @returns {Promise<{ edit: { id: number, status: string, live: boolean } }>}
 */
export function suggestEdit(suggestion) {
	return postJSON('/api/edits', suggestion);
}

// ---------------------------------------------------------------- workspace

/**
 * @typedef {object} WorkspaceEdit
 * @property {number} id
 * @property {'emd' | 'med'} dict
 * @property {'edit' | 'delete' | 'add'} action
 * @property {number | null} sense_id
 * @property {string | null} field
 * @property {string | null} old_value
 * @property {string | null} new_value
 * @property {string} word
 * @property {{ wrte: number, sense: string, exam: string | null } | null} data
 * @property {string} status
 * @property {boolean} live  Made live: shown to readers before the release that carries it.
 * @property {boolean | null} showing  A live edit readers see; false: the meaning changed first. null: not live, or an addition.
 * @property {string | null} live_by  Who made it live.
 * @property {number | null} live_at
 * @property {string | null} note
 * @property {string | null} review_note
 * @property {number} created_at
 * @property {number | null} reviewed_at
 * @property {string} author
 * @property {string | null} reviewer
 * @property {string | null} [source]  The dictionary build it was made against.
 * @property {string | null} old_name  The name of a part of speech or status an edit replaces (their values are ids).
 * @property {string | null} new_name
 * @property {boolean} own
 * @property {{ word: string, type: string, sense: string | null, exam: string | null } | null} current
 */

/** @returns {Promise<{ role: string, mine: Record<string, number>, waiting: number | null, unread?: number, answers: number }>} */
export function workspaceSummary() {
	return getJSON('/api/workspace/summary');
}

/**
 * @param {{ status?: string, mine?: boolean, before?: number, word?: string, lang?: 'en' | 'my' }} options  word with lang: one word's edits.
 * @returns {Promise<{ edits: WorkspaceEdit[], more: boolean, role: string, live_on: boolean }>}
 */
export function workspaceEdits(options) {
	const q = new URLSearchParams({ status: options.status ?? 'pending' });
	if (options.mine) q.set('mine', '1');
	if (options.before) q.set('before', String(options.before));
	if (options.word) q.set('word', options.word);
	if (options.lang) q.set('lang', options.lang);
	return getJSON(`/api/workspace/edits?${q}`);
}

/**
 * @param {number} id
 * @param {'approve' | 'reject'} decision
 * @param {string} note
 */
export function reviewEdit(id, decision, note) {
	return postJSON(`/api/workspace/edits/${id}/review`, { decision, note });
}

/**
 * @typedef {{ lang: 'en' | 'my', word: string, edits: number, at: number, pending: number, live: number, waiting: number }} StudioWord
 *   A word that has edits: how many, the newest one's time, and how many wait for review, are live, or wait for the release.
 */

/**
 * The studio's list: words that have edits, newest first (editors).
 * @param {{ show: string, q: string }} f  show: edited, waiting or live.
 * @param {number} offset
 * @returns {Promise<{ words: StudioWord[], more: boolean, counts: { edited: number, waiting: number, live: number } }>}
 */
export function studioWords(f, offset) {
	const p = new URLSearchParams({ show: f.show, offset: String(offset) });
	if (f.q) p.set('q', f.q);
	return getJSON(`/api/workspace/studio?${p}`);
}

/**
 * Shows an approved edit to readers now, or takes it off again (admins).
 * @param {number} id
 * @param {boolean} live
 * @returns {Promise<{ edit: { id: number, status: string, live: boolean } }>}
 */
export function liveEdit(id, live) {
	return postJSON(`/api/workspace/edits/${id}/live`, { live });
}

/** @param {number} id */
export function withdrawEdit(id) {
	return postJSON(`/api/workspace/edits/${id}/withdraw`);
}

/**
 * @typedef {object} SideStats
 * @property {number} headwords
 * @property {number} senses
 * @property {number} examples
 * @property {number} awaiting
 * @property {number} drafts
 * @property {Record<string, number>} pos
 * @property {Record<string, number>} labels
 */

/**
 * A build's statistics (scripts/stats.js).
 * @typedef {object} DictStats
 * @property {string} build
 * @property {string | null} source
 * @property {SideStats & { words: number, forms: number, variants: number, synsets: number, links: number, related: number }} en
 * @property {SideStats & { words: number, pronunciations: number, thesaurus: number }} my
 */

/**
 * @typedef {object} Overview
 * @property {string} role
 * @property {{ suggestions: Record<string, number>, ratings: number, rated: { entries: number, senses: number } }} own
 * @property {number} days
 * @property {{ build: string | null, stats: DictStats | null, previous: DictStats | null }} dictionary
 * @property {{ today: number, week: number, month: number, daily: Array<{ day: string, hits: number, missed: number }>, top: Array<{ lang: string, term: string, hits: number }>, wanted: Array<{ lang: string, term: string, hits: number }> }} searches
 * @property {{ members: number, accepted: number, merged: number, ratings: number }} community
 * @property {Record<string, number>} [suggestions]  Editors and admins.
 * @property {{ roles: Record<string, number>, joinedWeek: number }} [members]  Editors and admins.
 * @property {Array<{ dict: string, sense_id: number, word: string, type: string, sense: string, down: number, up: number }>} [disliked]  Editors and admins.
 * @property {number} [unread]  New messages in the Inbox; admins only.
 * @property {number} answers  Answers to the member's own messages, not yet seen.
 * @property {{ beta?: string, live?: string }} [builds]  The build each site reads; editors.
 * @property {{ at: string, name: string, bytes: number, kept: number } | { error: string } | null} [backup]  The newest backup of the app database; admins only.
 * @property {boolean} [insights]  Shown the site's statistics (editors and up, or by an admin's choice).
 * @property {Array<{ day: string, name: string, n: number }>} [usage]  Offline use, two weeks of counters; editors and admins.
 */

/**
 * @typedef {'add' | 'misspelling' | 'noise'} SearchLabel  What a word never found is (migration 0016).
 * @typedef {{ show: 'missed' | 'found' | 'all', days: 1 | 3 | 5 | 7 | 30 | 90 | 0, lang: '' | 'en' | 'my', q: string, order: 'hits' | 'recent' | 'days' | 'az',
 *   label: 'open' | 'none' | SearchLabel | 'all', min: 1 | 2 | 5 | 10 | 25, spread: 1 | 2 | 5, shape: '' | 'word' | 'phrase' | 'digits', fresh: boolean, noted: boolean }} SearchFilter
 * @typedef {{ lang: 'en' | 'my', term: string, hits: number, days: number, first: string, last: string, found: boolean, now: boolean, label: SearchLabel | null, note: string | null }} SearchedWord
 * @typedef {{ show: string, days: number, counts: { words: number, missed: number, found: number, hits: number, listed: number, labels: Record<'none' | SearchLabel, number> }, words: SearchedWord[], more: boolean }} SearchesPage
 * @typedef {{ lang: 'en' | 'my', term: string, hits: number, found: boolean, now: boolean, daily: Array<{ day: string, hits: number, found: boolean }>,
 *   label: SearchLabel | null, note: string | null, marked_by: string | null, marked_at: number | null, near: string[] }} SearchedDetail
 */

/** @param {SearchFilter} f */
export function searchesQuery(f) {
	const p = new URLSearchParams({ show: f.show, days: String(f.days) });
	if (f.lang) p.set('lang', f.lang);
	if (f.q) p.set('q', f.q);
	if (f.order !== 'hits') p.set('order', f.order);
	if (f.label !== 'open') p.set('label', f.label);
	if (f.min !== 1) p.set('min', String(f.min));
	if (f.spread !== 1) p.set('spread', String(f.spread));
	if (f.shape) p.set('shape', f.shape);
	if (f.fresh) p.set('fresh', '1');
	if (f.noted) p.set('noted', '1');
	return p;
}

/**
 * Labels searched words (null takes the label off), or writes one word's note; editors.
 * @param {Array<{ lang: 'en' | 'my', term: string }>} words  At most 200.
 * @param {{ label?: SearchLabel | null, note?: string | null }} change
 * @returns {Promise<{ ok: true, marked: number, label: SearchLabel | null, note?: string | null }>}
 */
export function markSearches(words, change) {
	return postJSON('/api/workspace/searches/mark', { words, ...change });
}

/**
 * Words searched, for editors: 50 at a time.
 * @param {SearchFilter} f
 * @param {number} offset
 * @returns {Promise<SearchesPage>}
 */
export function workspaceSearches(f, offset) {
	const p = searchesQuery(f);
	if (offset) p.set('offset', String(offset));
	return getJSON(`/api/workspace/searches?${p}`);
}

/**
 * Deletes the search counts of days older than `days`, for admins.
 * @param {number} days
 * @returns {Promise<{ deleted: number, keptFrom: string }>}
 */
export function pruneSearches(days) {
	return postJSON('/api/workspace/searches/prune', { days });
}

/**
 * One searched word, day by day.
 * @param {string} lang
 * @param {string} term
 * @returns {Promise<SearchedDetail>}
 */
export function searchedWord(lang, term) {
	return getJSON(`/api/workspace/searches/word?${new URLSearchParams({ lang, term })}`);
}

/**
 * @typedef {{ id: number, body: string, at: number, name: string, avatar_url: string | null, editor: boolean, own: boolean, by: number }} EntryComment
 * @typedef {{ id: number, lang: 'en' | 'my', word: string, body: string, at: number, status: 'visible' | 'hidden', author: string, author_id: number }} ModeratedComment
 */

/**
 * An entry's comments, newest first.
 * @param {'en' | 'my'} lang
 * @param {string} word
 * @returns {Promise<{ open: boolean, hidden?: boolean, signedIn: boolean, me?: { name: string, avatar_url: string | null } | null, comments: EntryComment[] }>}
 */
export function entryComments(lang, word) {
	return getJSON(`/api/comments?${new URLSearchParams({ lang, word })}`);
}

/**
 * @param {'en' | 'my'} lang
 * @param {string} word
 * @param {string} body
 * @returns {Promise<{ comment: EntryComment }>}
 */
export function postComment(lang, word, body) {
	return postJSON('/api/comments', { lang, word, body });
}

/** The author deletes their own comment. @param {number} id */
export function deleteComment(id) {
	return postJSON(`/api/comments/${id}/delete`);
}

/**
 * Reports a comment to the editors.
 * @param {number} id
 * @param {'abusive' | 'spam' | 'wrong' | 'other'} reason
 */
export function reportComment(id, reason) {
	return postJSON(`/api/comments/${id}/report`, { reason });
}

/**
 * Comments for editors, newest first, 50 at a time.
 * @param {{ show: 'visible' | 'hidden', q: string }} f
 * @param {number} offset
 * @returns {Promise<{ comments: ModeratedComment[], more: boolean, counts: { visible: number, hidden: number, week: number } }>}
 */
export function workspaceComments(f, offset) {
	const p = new URLSearchParams({ show: f.show });
	if (f.q) p.set('q', f.q);
	if (offset) p.set('offset', String(offset));
	return getJSON(`/api/workspace/comments?${p}`);
}

/**
 * An editor hides a comment or shows it again.
 * @param {number} id
 * @param {'visible' | 'hidden'} status
 */
export function moderateComment(id, status) {
	return postJSON(`/api/workspace/comments/${id}`, { status });
}

/**
 * The switches pages follow (worker/lib/settings.js), the same for everyone.
 * @returns {Promise<{ readonly: boolean, comments: 'on' | 'off' | 'hidden', contact: boolean, ratings: boolean, suggestions: boolean, support_ask: boolean, support_lines: Array<{ en: string, my?: string }>, quiz: boolean, help: boolean, usage: { counting: string, live: string, pulse: number, staff: string }, app: { min: number }, signin: Array<import('../core/member.js').Provider> }>}
 */
export function siteSwitches() {
	return getJSON('/api/site');
}

/**
 * The device's count of its use for a day (core/counting.js): plain numbers,
 * nothing that names it.
 * @param {{ lang: string, lookups: number, minutes: number, features: Record<string, number>, errors: number, first?: boolean, days?: number, again?: boolean }} data
 */
export function sendPing(data) {
	return postJSON('/api/ping', data);
}

/** A device in front, once a minute: the page shown and the sitting. @param {{ view: string, sitting: string }} data */
export function sendPulse(data) {
	return postJSON('/api/pulse', data);
}

/** The counts of the app's use over a period (docs/usage.md); admins and owners. @param {number} days 1, 7, 30 or 365. */
export function usageCounts(days) {
	return getJSON(`/api/counts?days=${days}`);
}

/** The last half hour from the pulses: who is reading now. @param {number} [window] Minutes a pulse counts as "now": 2, 3 or 5. */
export function usageLive(window = 3) {
	return getJSON(`/api/counts/live?window=${window}`);
}

/** Runs the hourly rollup now. @returns {Promise<{ site: string, days: string[], written: number }>} */
export function usageRollup() {
	return postJSON('/api/counts/rollup', {});
}

/** @returns {Promise<Overview>} The home board; editors and admins get the site's figures. */
export function workspaceOverview() {
	return getJSON('/api/workspace/overview');
}

/**
 * Deletes the signed-in account.
 * @param {string} confirm  The account's email, or DELETE when it has none.
 */
export function deleteAccount(confirm) {
	return postJSON('/api/workspace/account/delete', { confirm });
}

/**
 * A message through the contact form.
 * @param {{ kind: 'feedback' | 'question' | 'problem' | 'word', body: string, reply_to?: string, page?: string, lang: string, website?: string }} message
 */
export function sendMessage(message) {
	return postJSON('/api/messages', message);
}

/** @typedef {'new' | 'read' | 'replied' | 'done'} MessageState */

/**
 * @typedef {object} InboxMessage
 * @property {number} id
 * @property {number} created_at
 * @property {'feedback' | 'question' | 'problem' | 'word'} kind
 * @property {string} body
 * @property {string | null} reply_to
 * @property {string | null} page
 * @property {'en' | 'my'} lang
 * @property {MessageState} status
 * @property {string | null} note  The admins' own note.
 * @property {string | null} member
 * @property {string | null} handled_by
 * @property {number | null} handled_at
 * @property {string | null} answer  What the sender reads in their own Inbox.
 * @property {number | null} answered_at
 * @property {boolean} answer_seen  The sender has opened their Inbox since.
 */

/**
 * @typedef {object} OwnMessage  A message as its sender sees it.
 * @property {number} id
 * @property {number} created_at
 * @property {'feedback' | 'question' | 'problem' | 'word'} kind
 * @property {string} body
 * @property {string | null} page
 * @property {'en' | 'my'} lang
 * @property {MessageState} status
 * @property {string | null} answer
 * @property {number | null} answered_at
 * @property {boolean} unseen  Answered since the sender last looked.
 */

/** A member's own messages with their answers. @returns {Promise<{ messages: OwnMessage[] }>} */
export function myMessages() {
	return getJSON('/api/messages');
}

/** The member has seen the answers. */
export function messagesSeen() {
	return postJSON('/api/messages/seen', {});
}

/**
 * @typedef {{ status: MessageState | 'all', kind: '' | InboxMessage['kind'], from: '' | 'member' | 'visitor', lang: '' | 'en' | 'my', answer: '' | 'yes' | 'no', q: string }} InboxFilter
 */

/** The filter as an address query; what is at its default is left out. @param {InboxFilter} f */
export function inboxQuery(f) {
	const p = new URLSearchParams();
	if (f.status !== 'new') p.set('status', f.status);
	for (const k of /** @type {const} */ (['kind', 'from', 'lang', 'answer', 'q'])) if (f[k]) p.set(k, f[k]);
	return p;
}

/**
 * The Inbox, for admins: 30 at a time, newest first.
 * @param {InboxFilter} f
 * @param {number} [before]  The id of the last message already listed.
 * @returns {Promise<{ messages: InboxMessage[], more: boolean, unread: number, counts: Record<MessageState, number> }>}
 */
export function inboxMessages(f, before) {
	const p = inboxQuery(f);
	p.set('status', f.status);
	if (before) p.set('before', String(before));
	return getJSON(`/api/workspace/messages?${p}`);
}

/**
 * One action on several messages (at most 200): a state, thanks to each member in their language, or deleting them.
 * @param {number[]} ids
 * @param {'new' | 'read' | 'done' | 'thank' | 'delete'} action
 * @param {{ en: string, my: string }} [answer]  The thanks, for action "thank".
 * @returns {Promise<{ ok: true, action: string, changed: number, skipped: number }>}
 */
export function bulkMessages(ids, action, answer) {
	return postJSON('/api/workspace/messages/bulk', { ids, action, ...(answer ? { answer } : {}) });
}

/**
 * A message's state, its note (null clears it), its answer (null takes it back), or several.
 * @param {number} id
 * @param {{ status?: MessageState, note?: string | null, answer?: string | null }} change
 * @returns {Promise<{ ok: true, status: MessageState, note: string | null, answer: string | null, answered_at: number | null }>}
 */
export function updateMessage(id, change) {
	return postJSON(`/api/workspace/messages/${id}`, change);
}

/** Site settings, for admins. @returns {Promise<{ settings: Array<{ key: string, value: unknown, fallback: unknown, about: string, updated_at: number | null }> }>} */
export function siteSettings() {
	return getJSON('/api/workspace/settings');
}

/**
 * @param {string} key
 * @param {unknown} value
 */
export function updateSetting(key, value) {
	return postJSON('/api/workspace/settings', { key, value });
}

/**
 * @typedef {{ dict: 'emd' | 'med', sense_id: number, value: 1 | -1, at: number, word: string | null, type: string | null, sense: string | null, state: 'current' | 'changed' | 'gone' }} RatedSense
 * @typedef {{ lang: 'en' | 'my', word: string, value: 1 | -1, at: number }} RatedEntry
 * @typedef {{ lang: 'en' | 'my', word: string, up: number, down: number }} EntryScore
 * @typedef {{ dict: 'emd' | 'med', sense_id: number, word: string, type: string, sense: string, up: number, down: number }} SenseScore
 */

/**
 * @typedef {{ scope: 'mine' | 'site', kind: 'senses' | 'entries', value: 'all' | 'up' | 'down', order: 'down' | 'up' | 'new', q: string }} RatingsFilter
 * @typedef {{ senses: number, entries: number, up: number, down: number }} RatingsCounts
 * @typedef {{ scope: 'mine' | 'site', kind: 'senses' | 'entries', counts: RatingsCounts, items: Array<RatedSense | RatedEntry | (SenseScore & { at: number }) | (EntryScore & { at: number })>, more: boolean }} RatingsPage
 */

/**
 * Ratings, 50 at a time: the member's own, or the site's for editors.
 * @param {RatingsFilter} f
 * @param {number} [offset]
 * @returns {Promise<RatingsPage>}
 */
export function workspaceRatings(f, offset = 0) {
	const p = new URLSearchParams({ scope: f.scope, kind: f.kind });
	if (f.scope === 'mine' && f.value !== 'all') p.set('value', f.value);
	if (f.scope === 'site') p.set('order', f.order);
	if (f.q) p.set('q', f.q);
	if (offset) p.set('offset', String(offset));
	return getJSON(`/api/workspace/ratings?${p}`);
}

/**
 * @typedef {object} MemberRow
 * @property {number} id
 * @property {string} name
 * @property {string | null} email
 * @property {string | null} avatar_url
 * @property {import('#shared/roles.js').Role} role
 * @property {'active' | 'suspended'} status
 * @property {boolean} insights  Shown the site's statistics.
 * @property {{ today: number, total: number }} offline  Downloads of the offline definitions.
 * @property {number} created_at
 * @property {number | null} seen_at
 * @property {Array<import('../core/member.js').Provider>} providers
 * @property {number} suggestions
 * @property {number} devices  Sign-ins still open: browsers and apps.
 * @property {boolean} self
 * @property {{ roles: Array<import('#shared/roles.js').Role>, suspend: boolean }} may  What the one asking may change.
 */

/**
 * @typedef {MemberRow & { edits: Record<string, number>, ratings: number, sessions: number, history: Array<{ role: string, at: number, by: string | null }> }} MemberDetail
 */

/**
 * Members, for admins and owners.
 * @param {Record<string, string>} filter  q, role, status, provider, joined, seen, gave, supporter, insights, order; what is empty is left out.
 * @param {number} [offset]
 * @returns {Promise<{ members: MemberRow[], more: boolean, listed: number, counts: Array<{ role: string, status: string, n: number }> }>}
 */
export function workspaceMembers(filter, offset) {
	const p = membersQuery(filter);
	if (offset) p.set('offset', String(offset));
	return getJSON(`/api/workspace/members${p.size ? `?${p}` : ''}`);
}

/** @param {Record<string, string>} filter */
export function membersQuery(filter) {
	return new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
}

/** @param {number} id @returns {Promise<{ member: MemberDetail }>} */
export function workspaceMember(id) {
	return getJSON(`/api/workspace/members/${id}`);
}

/**
 * @param {number} id
 * @param {{ role?: import('#shared/roles.js').Role, status?: 'active' | 'suspended', insights?: boolean }} change
 * @returns {Promise<{ member: MemberDetail }>}
 */
export function changeMember(id, change) {
	return postJSON(`/api/workspace/members/${id}`, change);
}

/** The words searched most this week (found words only), for the home page. @returns {Promise<{ days: number, words: Array<{ lang: 'en' | 'my', term: string }> }>} */
export function popularWords() {
	return getJSON('/api/popular');
}

/**
 * @typedef {object} ActiveNotice
 * @property {number} id
 * @property {import('#shared/notices.js').NoticeKind} kind
 * @property {string | null} text_en
 * @property {string | null} text_my
 * @property {string | null} link
 * @property {number} starts  This occurrence's start, Unix seconds.
 * @property {number} ends
 * @property {number} version  Changes whenever the notice is edited.
 */

/**
 * The site notices in effect now; with forMe, also those for the signed-in member's level.
 * @param {boolean} forMe
 * @returns {Promise<{ notices: ActiveNotice[] }>}
 */
export function activeNotices(forMe) {
	return getJSON(forMe ? '/api/notices?for=me' : '/api/notices');
}

/**
 * @typedef {object} Notice
 * @property {number} id
 * @property {import('#shared/notices.js').NoticeKind} kind
 * @property {string | null} text_en
 * @property {string | null} text_my
 * @property {string | null} link
 * @property {import('#shared/notices.js').Audience} audience
 * @property {number | null} announce_at
 * @property {number} starts_at
 * @property {number} ends_at
 * @property {0 | 1} yearly
 * @property {number} updated_at
 * @property {string | null} updated_by
 * @property {import('#shared/notices.js').Showing | null} next  Showing now or next; null once over.
 */

/** Every notice, for admins. @returns {Promise<{ notices: Notice[], now: number }>} */
export function workspaceNotices() {
	return getJSON('/api/workspace/notices');
}

/**
 * Keeps a notice: a new one without an id.
 * @param {Omit<Notice, 'id' | 'updated_at' | 'updated_by' | 'next'>} notice
 * @param {number} [id]
 * @returns {Promise<{ ok: true, id: number }>}
 */
export function saveNotice(notice, id) {
	return postJSON(id ? `/api/workspace/notices/${id}` : '/api/workspace/notices', notice);
}

/** @param {number} id */
export function deleteNotice(id) {
	return postJSON(`/api/workspace/notices/${id}/delete`, {});
}

/**
 * The dictionary in figures (the build the site reads), or null when none were kept.
 * @returns {Promise<{ stats: null | { build: string, en: { headwords: number, senses: number, examples: number, forms: number, synsets: number }, my: { headwords: number, senses: number, examples: number, pronunciations: number } } }>}
 */
export function dictionaryStats() {
	return getJSON('/api/stats');
}

/**
 * @typedef {{ count: number, cents: number, since: string | null, years: Array<{ year: string, names: Array<{ name: string, avatar_url: string | null }>, anonymous: number }>, monthly_cost: number | null }} SupportFigures
 * @typedef {{ id: number, name: string, shown: boolean, user_id: number | null, member: string | null, note: string | null, count: number, cents: number, first: string | null, last: string | null }} Donor
 * @typedef {{ id: number, day: string, cents: number, method: string, recurring: boolean }} Donation
 */

/** @returns {Promise<SupportFigures>} The Support page's totals and the names shown. */
export function supportFigures() {
	return getJSON('/api/support');
}

/** @returns {Promise<{ donors: Donor[], totals: { count: number, cents: number, since: string | null } }>} */
export function workspaceSponsors() {
	return getJSON('/api/workspace/sponsors');
}

/**
 * @param {number} id
 * @returns {Promise<{ donor: Donor, donations: Donation[] }>}
 */
export function workspaceDonor(id) {
	return getJSON(`/api/workspace/sponsors/${id}`);
}

/**
 * A donor kept: a new one without an id. member: an id or sign-in email, or '' to unlink.
 * @param {{ name: string, shown: boolean, member: string, note: string }} donor
 * @param {number | null} id
 * @returns {Promise<{ donor: Donor, donations: Donation[] }>}
 */
export function saveDonor(donor, id) {
	return postJSON(id ? `/api/workspace/sponsors/${id}` : '/api/workspace/sponsors', donor);
}

/** @param {number} id */
export function deleteDonor(id) {
	return postJSON(`/api/workspace/sponsors/${id}/delete`, {});
}

/**
 * @param {number} donorId
 * @param {{ day: string, amount: string, method: string, recurring: boolean }} donation
 * @returns {Promise<{ donor: Donor, donations: Donation[] }>}
 */
export function addDonation(donorId, donation) {
	return postJSON(`/api/workspace/sponsors/${donorId}/donations`, donation);
}

/**
 * @param {number} id
 * @returns {Promise<{ donor: Donor, donations: Donation[] }>}
 */
export function deleteDonation(id) {
	return postJSON(`/api/workspace/donations/${id}/delete`, {});
}

/**
 * A round's answers, counted by question and choice (worker/routes/quiz.js).
 * Sent only when the reader allowed usage statistics.
 * @param {Array<{ kind: string, word: string, answer: string, chosen: string }>} answers
 */
export function sendQuizAnswers(answers) {
	return postJSON('/api/quiz/answers', { answers });
}

/**
 * @param {{ kind: string, word: string, prompt: string, answer: string, choices: string[], chosen: string | null, reason: 'answer' | 'choices' | 'spelling' | 'other', note: string | null, lang: 'en' | 'my' }} report
 * @returns {Promise<{ ok: true, id: number }>}
 */
export function reportQuestion(report) {
	return postJSON('/api/quiz/reports', report);
}

/**
 * @typedef {object} QuestionReport
 * @property {number} id
 * @property {'en-my' | 'my-en' | 'gap' | 'listen' | 'type' | 'sense'} kind
 * @property {string} word
 * @property {string} prompt
 * @property {string} answer
 * @property {string[]} choices
 * @property {string | null} chosen
 * @property {'answer' | 'choices' | 'spelling' | 'other'} reason
 * @property {string | null} note
 * @property {'en' | 'my'} lang
 * @property {'new' | 'done'} status
 * @property {number} at
 * @property {string | null} member
 */
/**
 * @typedef {object} MissedQuestion
 * @property {'en-my' | 'my-en' | 'gap' | 'listen' | 'type' | 'sense'} kind
 * @property {string} word
 * @property {string} answer
 * @property {number} answers
 * @property {number} wrong
 * @property {number} at
 * @property {Array<{ text: string, n: number }>} picks
 */
/** @typedef {{ view: 'reports' | 'missed', status: 'new' | 'done' | 'all', order: 'wrong' | 'answers', q: string }} QuestionsFilter */

/**
 * @param {QuestionsFilter} f
 * @param {number} [offset]
 * @returns {Promise<{ counts: { new: number, done: number, missed: number }, view: string, items: Array<QuestionReport | MissedQuestion>, more: boolean }>}
 */
export function workspaceQuestions(f, offset = 0) {
	const p = new URLSearchParams({ view: f.view });
	if (f.view === 'reports') p.set('status', f.status);
	else p.set('order', f.order);
	if (f.q) p.set('q', f.q);
	if (offset) p.set('offset', String(offset));
	return getJSON(`/api/workspace/questions?${p}`);
}

/**
 * @param {number} id
 * @param {'new' | 'done'} status
 */
export function setQuestionReport(id, status) {
	return postJSON(`/api/workspace/questions/${id}`, { status });
}

/**
 * @typedef {{ id: number, kind: 'spelling', options: string[] } | { id: number, kind: 'meaning', word: string, type: string | null, gloss: string }} HelpQuestion
 */

/**
 * Spelling and meaning questions for a signed-in member, after a round on `word` (worker/routes/help.js).
 * @param {string} word
 * @returns {Promise<{ questions: HelpQuestion[] }>}
 */
export function helpQuestions(word) {
	return getJSON(`/api/help/next?word=${encodeURIComponent(word)}`);
}

/**
 * @param {number} id
 * @param {number | 'many' | 'unsure' | 'yes' | 'no'} answer
 */
export function answerHelp(id, answer) {
	return postJSON('/api/help/answer', { id, answer });
}

/**
 * @typedef {object} VoteItem
 * @property {number} id
 * @property {'spelling' | 'meaning'} kind
 * @property {string[] | null} options
 * @property {string | null} word
 * @property {string | null} type
 * @property {number | null} sense_id
 * @property {string | null} gloss
 * @property {'search' | 'editor' | 'review'} source
 * @property {'ready' | 'collecting' | 'split' | 'decided' | 'set_aside'} state
 * @property {string | null} decision
 * @property {number} votes  Counted: from members whose checks show they read Myanmar, "not sure" left out.
 * @property {number} asked  Every answer, counted or not.
 * @property {number} searched  Times the spellings were searched and not found.
 * @property {Array<{ text: string, n: number }>} answers
 * @property {number} at
 */
/** @typedef {{ kind: 'spelling' | 'meaning', state: VoteItem['state'], q: string }} VotesFilter */

/**
 * @param {VotesFilter} f
 * @param {number} [offset]
 * @returns {Promise<{ counts: Record<VoteItem['state'], number>, items: VoteItem[], more: boolean, rules: { checks: number, fluent: number, votes: number, share: number } }>}
 */
export function workspaceVotes(f, offset = 0) {
	const p = new URLSearchParams({ kind: f.kind, state: f.state });
	if (f.q) p.set('q', f.q);
	if (offset) p.set('offset', String(offset));
	return getJSON(`/api/workspace/votes?${p}`);
}

/**
 * @param {number} id
 * @param {'decided' | 'set_aside' | 'collecting'} status
 * @param {string} [decision]
 */
export function decideVote(id, status, decision) {
	return postJSON(`/api/workspace/votes/${id}`, decision === undefined ? { status } : { status, decision });
}

/** @param {string[]} options */
export function addSpellingVote(options) {
	return postJSON('/api/workspace/votes', { options });
}

/** @returns {Promise<{ added: number, looked: number }>} */
export function findSpellingVotes() {
	return postJSON('/api/workspace/votes/find', {});
}

/**
 * The device's Test yourself progress merged with the member's (worker/routes/quiz.js); null forgets it.
 * @param {import('#shared/quiz.js').Progress | null} progress
 * @returns {Promise<{ progress: import('#shared/quiz.js').Progress | null, helped?: number }>}
 */
export function syncQuizProgress(progress) {
	return postJSON('/api/quiz/progress', { progress });
}

/**
 * The word of the day for the reader's own day (worker/routes/today.js).
 * @param {string} day  YYYY-MM-DD, local.
 * @returns {Promise<{ day: string, word: string | null, type?: string, gloss?: string, example?: string | null }>}
 */
export function wordOfTheDay(day) {
	return getJSON(`/api/today?day=${day}`);
}
