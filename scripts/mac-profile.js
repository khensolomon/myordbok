// @ts-check
/**
 * The Mac App Store provisioning profile for the app, through the App Store
 * Connect API (app.yml, mac-store; docs/deploy.md, The Mac App Store).
 * Standard library only; dry run unless --apply.
 *
 *   node scripts/mac-profile.js --certs <pem> [--out src-tauri/embedded.provisionprofile] [--apply]
 *
 * The profile ties the app's identifier (com.myordbok.app) to the Apple
 * Distribution certificate the build signs with: the one of that name in
 * --certs, the certificates of the build's .p12 as PEM (`openssl pkcs12
 * -nokeys`), told apart by serial number. The team's profile for the two is used when it is there and
 * active; made when there is none ("MyOrdbok Mac App Store"); with --apply
 * written where Tauri embeds it (tauri.store.json). An expired or invalid
 * profile is deleted and made again, which costs nothing: a profile is a
 * signed statement, not a secret.
 *
 * Needs the API key as the environment has it for the other scripts:
 * APPLE_API_ISSUER, APPLE_API_KEY, APPLE_API_KEY_P8 (the Developer role or
 * higher). Prints the team's identifier last, for the entitlements.
 */
import { X509Certificate, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const API = 'https://api.appstoreconnect.apple.com/v1';
const IDENTIFIER = 'com.myordbok.app';
const NAME = 'MyOrdbok Mac App Store';

/** @param {string} message @returns {never} */
function fail(message) {
	console.error(`mac-profile: ${message}`);
	process.exit(1);
}

/** A token for the API: a JWT the key signs (ES256), good for 20 minutes. */
function token() {
	const { APPLE_API_ISSUER: issuer, APPLE_API_KEY: kid, APPLE_API_KEY_P8: p8 } = process.env;
	if (!issuer || !kid || !p8) fail('APPLE_API_ISSUER, APPLE_API_KEY and APPLE_API_KEY_P8 are needed (the App Store Connect API key)');
	const b64 = (/** @type {object} */ o) => Buffer.from(JSON.stringify(o)).toString('base64url');
	const now = Math.floor(Date.now() / 1000);
	const body = `${b64({ alg: 'ES256', kid, typ: 'JWT' })}.${b64({ iss: issuer, iat: now, exp: now + 1200, aud: 'appstoreconnect-v1' })}`;
	return `${body}.${sign('sha256', Buffer.from(body), { key: p8, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

/**
 * @param {string} what
 * @param {string} path
 * @param {{ method?: string, body?: object }} [init]
 * @returns {Promise<any>}
 */
async function call(what, path, init = {}) {
	const res = await fetch(`${API}${path}`, {
		method: init.method ?? 'GET',
		headers: { authorization: `Bearer ${token()}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
		body: init.body ? JSON.stringify(init.body) : undefined,
	});
	const text = await res.text();
	if (!res.ok) {
		let detail = text;
		try {
			detail = JSON.parse(text).errors?.map((/** @type {any} */ e) => `${e.title}: ${e.detail}`).join('; ') ?? text;
		} catch {
			// as it came
		}
		fail(`${what}: HTTP ${res.status} ${detail}`);
	}
	return text ? JSON.parse(text) : null;
}

async function main() {
	const { values } = parseArgs({ options: { certs: { type: 'string' }, out: { type: 'string', default: 'src-tauri/embedded.provisionprofile' }, apply: { type: 'boolean', default: false } } });
	if (!values.certs) fail('--certs <pem> is needed: the certificates of the .p12');
	const pems = readFileSync(values.certs, 'utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [];
	const signing = pems.map((pem) => new X509Certificate(pem)).find((c) => /CN=Apple Distribution/.test(c.subject));
	if (!signing) fail(`no Apple Distribution certificate among the ${pems.length} in ${values.certs}`);
	const serial = signing.serialNumber.replace(/^0+/, '').toUpperCase();

	const bundles = (await call('Reading the app identifier', `/bundleIds?filter[identifier]=${IDENTIFIER}&filter[platform]=MAC_OS`)).data;
	const bundle = bundles.find((/** @type {any} */ b) => b.attributes.identifier === IDENTIFIER) ?? (await call('Reading the app identifier', `/bundleIds?filter[identifier]=${IDENTIFIER}`)).data.find((/** @type {any} */ b) => b.attributes.identifier === IDENTIFIER);
	if (!bundle) fail(`no App ID ${IDENTIFIER} in the team (developer.apple.com → Identifiers); the iOS one is reused when it is of platform UNIVERSAL, or make a macOS one`);

	const certs = (await call('Reading the certificates', '/certificates?filter[certificateType]=DISTRIBUTION,MAC_APP_DISTRIBUTION&limit=200')).data;
	const cert = certs.find((/** @type {any} */ c) => String(c.attributes.serialNumber).replace(/^0+/, '').toUpperCase() === serial);
	if (!cert) fail(`no Apple Distribution certificate with serial ${serial} in the team: the .p12 in APPLE_MAC_P12 does not hold the team's certificate, or it was revoked (known: ${certs.map((/** @type {any} */ c) => `${c.attributes.displayName} ${c.attributes.serialNumber}`).join(', ') || 'none'})`);

	const profiles = (await call('Reading the profiles', '/profiles?filter[profileType]=MAC_APP_STORE&include=bundleId,certificates&limit=200')).data;
	const fits = (/** @type {any} */ p) => p.relationships.bundleId.data?.id === bundle.id && (p.relationships.certificates.data ?? []).some((/** @type {any} */ c) => c.id === cert.id);
	let profile = profiles.find((p) => fits(p) && p.attributes.profileState === 'ACTIVE');
	const stale = profiles.filter((p) => fits(p) && p.attributes.profileState !== 'ACTIVE');
	console.log(`team ${cert.attributes.displayName}; certificate ${cert.attributes.serialNumber}; App ID ${bundle.attributes.identifier} (${bundle.attributes.platform})`);
	if (profile) console.log(`profile "${profile.attributes.name}" (${profile.id}), active until ${profile.attributes.expirationDate}`);
	else console.log(`${values.apply ? 'making' : 'would make'} the profile "${NAME}"${stale.length ? ` (${stale.length} no longer active, ${values.apply ? 'deleted' : 'to delete'})` : ''}`);
	if (!values.apply) return console.log('Dry run. Re-run with --apply to write the profile.');
	if (!profile) {
		for (const p of stale) await call('Deleting a stale profile', `/profiles/${p.id}`, { method: 'DELETE' });
		profile = (
			await call('Making the profile', '/profiles', {
				method: 'POST',
				body: {
					data: {
						type: 'profiles',
						attributes: { name: NAME, profileType: 'MAC_APP_STORE' },
						relationships: { bundleId: { data: { type: 'bundleIds', id: bundle.id } }, certificates: { data: [{ type: 'certificates', id: cert.id }] } },
					},
				},
			})
		).data;
	}
	const content = profile.attributes.profileContent ?? (await call('Reading the profile', `/profiles/${profile.id}`)).data.attributes.profileContent;
	if (!content) fail('the profile came without content');
	writeFileSync(values.out, Buffer.from(content, 'base64'));
	console.log(`wrote ${values.out}`);
	// The team's identifier, for the entitlements: from the profile's own statement.
	const plist = Buffer.from(content, 'base64').toString('latin1');
	const team = /<key>TeamIdentifier<\/key>\s*<array>\s*<string>([A-Z0-9]+)<\/string>/.exec(plist)?.[1];
	if (!team) fail('the profile names no TeamIdentifier');
	console.log(`TEAM_ID=${team}`);
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
