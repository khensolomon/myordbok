// @ts-check
/**
 * The desktop app's release files, for the App workflow (app.yml, desktop;
 * docs/deploy.md, The desktop app). Standard library only; dry run unless
 * --apply.
 *
 *   node scripts/desktop-release.js plan
 *       What a desktop release of this version would be: its tag and files,
 *       and whether the updater's public key is in place
 *       (src-tauri/tauri.desktop.json). Fails when the key is still the
 *       placeholder: installed copies would refuse every update.
 *
 *   node scripts/desktop-release.js tag
 *       The release's tag alone, for the workflow: v26.12.23-1243.
 *
 *   node scripts/desktop-release.js collect --os mac --from <bundle dir> --to release [--apply]
 *       Copies the bundles Tauri built under their published names, which
 *       never change (so a link to releases/latest/download/<name> always
 *       serves the newest). Refuses a build that left a file out.
 *
 *   node scripts/desktop-release.js manifest --dir release [--apply]
 *       Writes release/latest.json, the updater's manifest: the version and,
 *       for each system in the release, the download and its signature.
 *       Refuses a directory with no macOS signature.
 *
 * Tags carry the version with its build, "+" written as "-" (v26.12.23-1243),
 * as the stores' file names already do; the manifest keeps the full
 * "26.12.23+1243", which the app compares build and all (src/update.rs).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'khensolomon/myordbok';
const DESKTOP_CONFIG = join(ROOT, 'src-tauri', 'tauri.desktop.json');

/**
 * Each system's bundles: where Tauri leaves them (a glob-free pattern on
 * the file name) and the name they are published under. `signed` marks
 * the one the updater installs, which comes with a .sig.
 */
export const BUNDLES = Object.freeze({
	mac: [
		{ dir: 'dmg', match: /^MyOrdbok_.*\.dmg$/, name: 'MyOrdbok.mac.universal.dmg', signed: false },
		{ dir: 'macos', match: /^MyOrdbok\.app\.tar\.gz$/, name: 'MyOrdbok.mac.universal.app.tar.gz', signed: true },
	],
	win: [{ dir: 'nsis', match: /^MyOrdbok_.*-setup\.exe$/, name: 'MyOrdbok.win.x64.exe', signed: true }],
	linux: [
		{ dir: 'appimage', match: /^MyOrdbok_.*\.AppImage$/, name: 'MyOrdbok.linux.x64.AppImage', signed: true },
		{ dir: 'deb', match: /^MyOrdbok_.*\.deb$/, name: 'MyOrdbok.linux.x64.deb', signed: false },
		{ dir: 'rpm', match: /^MyOrdbok-.*\.rpm$/, name: 'MyOrdbok.linux.x64.rpm', signed: false },
	],
});

/** The updater's platform keys and the published file each installs. */
export const PLATFORMS = Object.freeze({
	'darwin-aarch64': 'MyOrdbok.mac.universal.app.tar.gz',
	'darwin-x86_64': 'MyOrdbok.mac.universal.app.tar.gz',
	'windows-x86_64': 'MyOrdbok.win.x64.exe',
	'linux-x86_64': 'MyOrdbok.linux.x64.AppImage',
});
/** The systems a release must have; the others are added when built. */
const REQUIRED = ['darwin-aarch64', 'darwin-x86_64'];

/** @param {string} version "26.12.23+1243" */
export function tagOf(version) {
	if (!/^\d+\.\d+\.\d+\+\d+$/.test(version)) throw new Error(`desktop-release: version "${version}" is not year.month.day+build`);
	return `v${version.replace('+', '-')}`;
}

/**
 * The updater's public key, when a real one is in tauri.desktop.json: a
 * minisign key, base64 of a text starting "untrusted comment:".
 * @param {string} [text] The config's text; read from disk when left out.
 */
export function publicKey(text = readFileSync(DESKTOP_CONFIG, 'utf8')) {
	const key = JSON.parse(text).plugins?.updater?.pubkey;
	if (typeof key !== 'string' || !key) throw new Error('desktop-release: plugins.updater.pubkey is missing from src-tauri/tauri.desktop.json');
	let decoded = '';
	try {
		decoded = Buffer.from(key, 'base64').toString('utf8');
	} catch {
		decoded = '';
	}
	if (!decoded.startsWith('untrusted comment:')) {
		throw new Error('desktop-release: the updater has no public key yet: run `npx tauri signer generate -w ~/.tauri/myordbok.key`, put the public key in src-tauri/tauri.desktop.json (plugins.updater.pubkey) and the private key in the secret TAURI_SIGNING_PRIVATE_KEY (docs/deploy.md, The desktop app)');
	}
	return key;
}

/**
 * @param {'mac' | 'win' | 'linux'} os
 * @param {string} from  Tauri's bundle directory.
 * @returns {Array<{ from: string, name: string }>} Each file to publish, the signature after its bundle.
 */
export function collect(os, from) {
	const wanted = BUNDLES[os];
	if (!wanted) throw new Error(`desktop-release: no bundles are described for "${os}" (mac, win or linux)`);
	/** @type {Array<{ from: string, name: string }>} */
	const files = [];
	const missing = [];
	for (const b of wanted) {
		const dir = join(from, b.dir);
		const found = existsSync(dir) ? readdirSync(dir).filter((f) => b.match.test(f)) : [];
		if (found.length !== 1) {
			missing.push(`${b.dir}/${b.match.source} (${found.length ? `${found.length} match` : 'none'})`);
			continue;
		}
		files.push({ from: join(dir, found[0]), name: b.name });
		if (b.signed) {
			const sig = join(dir, `${found[0]}.sig`);
			if (!existsSync(sig)) missing.push(`${b.dir}/${found[0]}.sig (the updater's signature: is TAURI_SIGNING_PRIVATE_KEY set?)`);
			else files.push({ from: sig, name: `${b.name}.sig` });
		}
	}
	if (missing.length) throw new Error(`desktop-release: in ${from}, not built:\n  ${missing.join('\n  ')}`);
	return files;
}

/**
 * @param {{ dir: string, version: string, date?: Date }} o
 */
export function manifest({ dir, version, date = new Date() }) {
	const tag = tagOf(version);
	/** @type {Record<string, { signature: string, url: string }>} */
	const platforms = {};
	for (const [platform, file] of Object.entries(PLATFORMS)) {
		const sig = join(dir, `${file}.sig`);
		if (!existsSync(sig)) {
			if (REQUIRED.includes(platform)) throw new Error(`desktop-release: in ${dir}, no signature ${file}.sig for ${platform}`);
			continue;
		}
		platforms[platform] = { signature: readFileSync(sig, 'utf8').trim(), url: `https://github.com/${REPO}/releases/download/${tag}/${file}` };
	}
	return { version, pub_date: date.toISOString(), platforms };
}

function main() {
	const [task, ...rest] = process.argv.slice(2);
	const { values } = parseArgs({
		args: rest,
		options: { os: { type: 'string' }, from: { type: 'string' }, to: { type: 'string', default: 'release' }, dir: { type: 'string', default: 'release' }, apply: { type: 'boolean', default: false } },
	});
	const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
	if (task === 'plan') {
		const tag = tagOf(version);
		publicKey();
		console.log(`version ${version}\ntag     ${tag}\nfiles   ${BUNDLES.mac.map((b) => b.name).join(', ')} (+ .sig, latest.json)\nkey     plugins.updater.pubkey is set`);
		return;
	}
	if (task === 'tag') return console.log(tagOf(version));
	if (task === 'collect') {
		if (!values.os || !values.from) throw new Error('desktop-release collect: --os and --from are needed');
		const files = collect(/** @type {'mac'} */ (values.os), resolve(values.from));
		const to = resolve(values.to);
		for (const f of files) console.log(`${values.apply ? 'copy' : 'would copy'} ${f.from} → ${join(values.to, f.name)}`);
		if (!values.apply) return console.log('Dry run. Re-run with --apply to copy.');
		mkdirSync(to, { recursive: true });
		for (const f of files) copyFileSync(f.from, join(to, f.name));
		return;
	}
	if (task === 'manifest') {
		const out = manifest({ dir: resolve(values.dir), version });
		const text = `${JSON.stringify(out, null, '\t')}\n`;
		process.stdout.write(text);
		if (!values.apply) return console.log('Dry run. Re-run with --apply to write latest.json.');
		writeFileSync(join(resolve(values.dir), 'latest.json'), text);
		return console.log(`wrote ${join(values.dir, 'latest.json')}`);
	}
	throw new Error(`desktop-release: plan, tag, collect or manifest (not "${task ?? ''}")`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	try {
		main();
	} catch (err) {
		console.error(err instanceof Error ? err.message : String(err));
		process.exit(1);
	}
}
