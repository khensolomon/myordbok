// @ts-check
/**
 * The team's identifier (the App ID prefix, "AB12CD34EF"), from the App
 * Store Connect API: what the App ID com.myordbok.app is registered under.
 * Printed alone, for the Mac App Store build (app.yml, mac-store; the
 * archive's export options). Standard library only.
 *
 *   node scripts/apple-team.js
 *
 * Needs the API key: APPLE_API_ISSUER, APPLE_API_KEY, and the key itself as
 * APPLE_API_KEY_P8 (its text) or APPLE_API_KEY_PATH (its file, as Xcode
 * has it).
 */
import { sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const API = 'https://api.appstoreconnect.apple.com/v1';
const IDENTIFIER = 'com.myordbok.app';

/** @param {string} message @returns {never} */
function fail(message) {
	console.error(`apple-team: ${message}`);
	process.exit(1);
}

/** A token for the API: a JWT the key signs (ES256), good for 20 minutes. */
function token() {
	const { APPLE_API_ISSUER: issuer, APPLE_API_KEY: kid, APPLE_API_KEY_PATH: path } = process.env;
	const p8 = process.env.APPLE_API_KEY_P8 || (path ? readFileSync(path, 'utf8') : '');
	if (!issuer || !kid || !p8) fail('APPLE_API_ISSUER, APPLE_API_KEY and APPLE_API_KEY_P8 (or APPLE_API_KEY_PATH) are needed (the App Store Connect API key)');
	const b64 = (/** @type {object} */ o) => Buffer.from(JSON.stringify(o)).toString('base64url');
	const now = Math.floor(Date.now() / 1000);
	const body = `${b64({ alg: 'ES256', kid, typ: 'JWT' })}.${b64({ iss: issuer, iat: now, exp: now + 1200, aud: 'appstoreconnect-v1' })}`;
	return `${body}.${sign('sha256', Buffer.from(body), { key: p8, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

const res = await fetch(`${API}/bundleIds?filter[identifier]=${IDENTIFIER}&limit=200`, { headers: { authorization: `Bearer ${token()}` } });
const text = await res.text();
if (!res.ok) fail(`reading the App IDs: HTTP ${res.status} ${text.slice(0, 300)}`);
/** @type {{ data: Array<{ attributes: { identifier: string, seedId: string, platform: string } }> }} */
const { data } = JSON.parse(text);
const ids = data.filter((b) => b.attributes.identifier === IDENTIFIER);
if (!ids.length) fail(`no App ID ${IDENTIFIER} in the team (developer.apple.com → Identifiers)`);
const mac = ids.find((b) => ['MAC_OS', 'UNIVERSAL'].includes(b.attributes.platform)) ?? ids[0];
if (!['MAC_OS', 'UNIVERSAL'].includes(mac.attributes.platform)) fail(`the App ID ${IDENTIFIER} is registered for ${mac.attributes.platform} only: register it for macOS too (developer.apple.com → Identifiers), or Xcode cannot provision the Mac app`);
if (!/^[A-Z0-9]{10}$/.test(mac.attributes.seedId)) fail(`the App ID's prefix "${mac.attributes.seedId}" is not a team identifier`);
console.log(mac.attributes.seedId);
