// @ts-check
/**
 * An Xcode archive around the macOS app Tauri built, so that Xcode's
 * export (xcodebuild -exportArchive) signs, provisions and packages it for
 * the Mac App Store with the team's managed certificates, as it does the
 * iPhone app from its own project (app.yml, mac-store). Standard library
 * only; dry run unless --apply.
 *
 *   node scripts/mac-archive.js --app <MyOrdbok.app> --team <TEAM_ID> --out <MyOrdbok.xcarchive> [--apply]
 *
 * An archive is a folder: Info.plist naming the app and its version, the
 * app under Products/Applications. Beside it is written the export's
 * options (ExportOptions.plist): the App Store Connect method, automatic
 * signing by the team, and the app's own entitlements kept. The version
 * and build come from the app's Info.plist, which Tauri wrote from
 * tauri.ci.json (scripts/app-config.js).
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { app: { type: 'string' }, team: { type: 'string' }, out: { type: 'string' }, apply: { type: 'boolean', default: false } } });
if (!values.app || !values.team || !values.out) throw new Error('mac-archive: --app, --team and --out are needed');
if (!/^[A-Z0-9]{10}$/.test(values.team)) throw new Error(`mac-archive: "${values.team}" is not a team identifier`);
const info = join(values.app, 'Contents', 'Info.plist');
if (!existsSync(info)) throw new Error(`mac-archive: ${values.app} is not an app (no Contents/Info.plist)`);

/** A string value of the app's Info.plist (XML, as Tauri writes it). @param {string} key */
function plist(key) {
	const m = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(readFileSync(info, 'utf8'));
	if (!m) throw new Error(`mac-archive: ${info} has no ${key}`);
	return m[1];
}
const identifier = plist('CFBundleIdentifier');
const version = plist('CFBundleShortVersionString');
const build = plist('CFBundleVersion');
const name = basename(values.app, '.app');
const esc = (/** @type {string} */ s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const archiveInfo = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>ApplicationProperties</key>
	<dict>
		<key>ApplicationPath</key>
		<string>Applications/${esc(name)}.app</string>
		<key>CFBundleIdentifier</key>
		<string>${esc(identifier)}</string>
		<key>CFBundleShortVersionString</key>
		<string>${esc(version)}</string>
		<key>CFBundleVersion</key>
		<string>${esc(build)}</string>
		<key>SigningIdentity</key>
		<string>-</string>
		<key>Team</key>
		<string>${esc(values.team)}</string>
	</dict>
	<key>ArchiveVersion</key>
	<integer>2</integer>
	<key>CreationDate</key>
	<date>${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</date>
	<key>Name</key>
	<string>${esc(name)}</string>
	<key>SchemeName</key>
	<string>${esc(name)}</string>
</dict>
</plist>
`;
const exportOptions = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>method</key>
	<string>app-store-connect</string>
	<key>destination</key>
	<string>export</string>
	<key>signingStyle</key>
	<string>automatic</string>
	<key>teamID</key>
	<string>${esc(values.team)}</string>
	<key>uploadSymbols</key>
	<false/>
</dict>
</plist>
`;
console.log(`${name} ${version} (${build}), ${identifier}, team ${values.team} → ${values.out}`);
if (!values.apply) {
	console.log('Dry run. Re-run with --apply to write the archive.');
	process.exit(0);
}
mkdirSync(join(values.out, 'Products', 'Applications'), { recursive: true });
cpSync(values.app, join(values.out, 'Products', 'Applications', `${name}.app`), { recursive: true, verbatimSymlinks: true });
writeFileSync(join(values.out, 'Info.plist'), archiveInfo);
writeFileSync(join(values.out, 'ExportOptions.plist'), exportOptions);
console.log(`wrote ${values.out}`);
