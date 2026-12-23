// @ts-check
/**
 * The app's count of its own use (worker/routes/counting.js,
 * worker/lib/usage-rollup.js): what a ping and a pulse write, what the
 * rollup makes of them, and what the Overview reads back.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../worker/index.js';
import { sha256hex } from '../worker/lib/session.js';
import { rollup, totalsOf } from '../worker/lib/usage-rollup.js';
import { MIGRATION, SAMPLE, d1, sqlite } from './helpers/d1.js';

const assets = { fetch: async () => new Response('asset') };

/** An env with a fake Analytics Engine binding that keeps the points it is given. */
function env() {
	/** @type {any[]} */
	const points = [];
	const app = sqlite(MIGRATION);
	return {
		points,
		env: {
			APP: d1(app),
			BETA: d1(sqlite()),
			LIVE: d1(sqlite(SAMPLE)),
			ASSETS: assets,
			DICT_DB: 'live',
			ENV_NAME: 'live',
			USAGE_DATASET: 'myordbok_test',
			USAGE: { writeDataPoint: (/** @type {any} */ p) => points.push(p) },
			CF_ACCOUNT_ID: 'acc',
			CF_ANALYTICS_TOKEN: 'tok',
		},
		app,
	};
}

/** @param {string} path @param {any} e @param {any} body @param {Record<string, string>} [headers] */
async function post(path, e, body, headers = {}) {
	const res = await worker.fetch(new Request(`https://myordbok.test${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://myordbok.test', ...headers }, body: JSON.stringify(body) }), e);
	return { status: res.status, body: await res.json() };
}

test('a ping writes one point with the platform, version, country, language, features and the numbers', async () => {
	const { env: e, points } = env();
	const r = await post('/api/ping', e, { lang: 'en', lookups: 7, first: true, days: 3, minutes: 12, errors: 1, features: { search: 2, 'look-en': 5 } }, { 'cf-ipcountry': 'NO', 'x-myordbok-app': 'ios/26.12.23+1250' });
	assert.equal(r.status, 200, JSON.stringify(r.body));
	assert.equal(points.length, 1);
	assert.deepEqual(points[0].indexes, ['ping']);
	assert.deepEqual(points[0].blobs.slice(0, 5), ['ios', '26.12.23.1250', 'NO', 'en', 'search:2,look-en:5']);
	assert.deepEqual(points[0].doubles, [7, 1, 3, 12, 1]);
});

test('a top-up is kept apart, a page of the site counts as the web, and a bad feature is refused', async () => {
	const { env: e, points } = env();
	const r = await post('/api/ping', e, { lang: 'my', lookups: 2, again: true, days: 7, first: true });
	assert.equal(r.status, 200);
	assert.deepEqual(points[0].indexes, ['more']);
	assert.equal(points[0].blobs[0], 'web');
	assert.deepEqual(points[0].doubles, [2, 0, 0, 0, 0]);
	const bad = await post('/api/ping', e, { lang: 'en', features: { reading: 1 } });
	assert.equal(bad.status, 400);
	assert.match(bad.body.error.message, /not counted/);
});

test('a pulse writes the view and the sitting; counting off takes it without keeping it', async () => {
	const { env: e, points, app } = env();
	const r = await post('/api/pulse', e, { view: 'definition', sitting: 'abcdefgh1234' });
	assert.equal(r.status, 200, JSON.stringify(r.body));
	assert.deepEqual(points[0].indexes, ['pulse']);
	assert.deepEqual(points[0].blobs.slice(3, 5), ['definition', 'abcdefgh1234']);
	app.prepare("INSERT INTO settings (key, value) VALUES ('usage.counting', '\"off\"')").run();
	const off = await post('/api/ping', e, { lang: 'en' });
	assert.deepEqual(off.body, { ok: true, counted: false });
	assert.equal(points.length, 1);
});

test('the totals of a day: devices once per ping, a top-up adds to what was done, features and regularity', () => {
	const pings = [
		{ index1: 'ping', blob1: 'ios', blob2: '26.12.23.1250', blob3: 'NO', blob4: 'en', blob5: 'search:2,look-en:5', blob6: 'Oslo', double1: 7, double2: 1, double3: 3, double4: 12, double5: 0, _sample_interval: 1 },
		{ index1: 'more', blob1: 'ios', blob2: '26.12.23.1250', blob3: 'NO', blob4: 'en', blob5: 'search:1', blob6: 'Oslo', double1: 3, double2: 0, double3: 0, double4: 5, double5: 1, _sample_interval: 1 },
		{ index1: 'ping', blob1: 'web', blob2: '26.12.23.1251', blob3: 'MM', blob4: 'my', blob5: '', blob6: '', double1: 1, double2: 0, double3: 7, double4: 2, double5: 0, _sample_interval: 1 },
	];
	const t = totalsOf(pings, { hours: [{ hour: '9', n: 2 }], views: [{ view: 'definition', n: 4 }], sittings: 3 });
	assert.equal(t.get('devices\tios'), 1);
	assert.equal(t.get('devices\tweb'), 1);
	assert.equal(t.get('lookups\t'), 11);
	assert.equal(t.get('feature\tsearch'), 3);
	assert.equal(t.get('feature\tlook-en'), 5);
	assert.equal(t.get('new\tios'), 1);
	assert.equal(t.get('regular\t2-3'), 1);
	assert.equal(t.get('regular\t7'), 1);
	assert.equal(t.get('minutes\t'), 19);
	assert.equal(t.get('errors\t26.12.23.1250'), 1);
	assert.equal(t.get('city\tNO:Oslo'), 1);
	assert.equal(t.get('hour\t09'), 2);
	assert.equal(t.get('view\tdefinition'), 4);
	assert.equal(t.get('sittings\t'), 3);
});

test('the rollup keeps the totals that grew and the Overview reads them back; the secrets are named when missing', async () => {
	const { env: e, app } = env();
	app.prepare("INSERT INTO users (id, name, email, role) VALUES (9, 'A', 'a@example.org', 'admin')").run();
	app.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, 9, unixepoch() + 600)').run(await sha256hex('admin-token'));
	const answers = (/** @type {string} */ sql) => {
		if (sql.includes("IN ('ping', 'more')")) return [{ index1: 'ping', blob1: 'android', blob2: '26.12.23.1250', blob3: 'MM', blob4: 'my', blob5: 'practice:4', blob6: '', double1: 20, double2: 0, double3: 2, double4: 30, double5: 0, _sample_interval: 1 }];
		if (sql.includes('GROUP BY hour')) return [{ hour: '14', n: 1 }];
		if (sql.includes('GROUP BY view')) return [{ view: 'practice', n: 10 }];
		return [{ n: 1 }];
	};
	const fetcher = /** @type {typeof fetch} */ (async (_url, init) => new Response(JSON.stringify({ data: answers(String(init?.body)) })));
	const first = await rollup(e, { fetcher });
	assert.equal(first.site, 'live');
	assert.ok(first.written > 5);
	const again = await rollup(e, { fetcher });
	assert.equal(again.written, 0, 'nothing grew');
	const cookie = `__Host-mo_session=admin-token`;
	const res = await worker.fetch(new Request('https://myordbok.test/api/counts?days=7', { headers: { cookie } }), e);
	const data = await res.json();
	assert.equal(res.status, 200, JSON.stringify(data));
	assert.equal(data.totals.devices, 1);
	assert.equal(data.totals.lookups, 20);
	assert.deepEqual(data.features, [{ key: 'practice', n: 4 }]);
	assert.deepEqual(data.platforms, [{ key: 'android', n: 1 }]);
	assert.equal(data.rollup.ok, true);
	// Not an admin: refused.
	assert.equal((await worker.fetch(new Request('https://myordbok.test/api/counts'), e)).status, 403);
	// Without the secrets the Now card says what is missing.
	const bare = { ...e, CF_ACCOUNT_ID: undefined, CF_ANALYTICS_TOKEN: undefined };
	const liveRes = await worker.fetch(new Request('https://myordbok.test/api/counts/live', { headers: { cookie } }), bare);
	assert.equal(liveRes.status, 503);
	assert.match((await liveRes.json()).error.message, /CF_ACCOUNT_ID/);
});
