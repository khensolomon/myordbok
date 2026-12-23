import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { BUNDLES, PLATFORMS, collect, manifest, publicKey, tagOf } from '../scripts/desktop-release.js';

test('desktop release: the tag carries the build, and a version without one is refused', () => {
	assert.equal(tagOf('26.12.23+1243'), 'v26.12.23-1243');
	assert.throws(() => tagOf('26.12.23'), /year\.month\.day\+build/);
});

test('desktop release: the updater key must be a real minisign public key', () => {
	assert.throws(() => publicKey('{"plugins":{"updater":{"pubkey":"REPLACE WITH THE PUBLIC KEY"}}}'), /no public key yet/);
	assert.throws(() => publicKey('{"plugins":{"updater":{}}}'), /pubkey is missing/);
	const real = Buffer.from('untrusted comment: minisign public key\nRWT…\n').toString('base64');
	assert.equal(publicKey(`{"plugins":{"updater":{"pubkey":"${real}"}}}`), real);
});

test('desktop release: the macOS bundles are collected under fixed names, with the updater signature, and nothing may be missing', () => {
	const from = mkdtempSync(join(tmpdir(), 'mo-bundle-'));
	mkdirSync(join(from, 'dmg'));
	mkdirSync(join(from, 'macos'));
	writeFileSync(join(from, 'dmg', 'MyOrdbok_26.12.23_universal.dmg'), 'dmg');
	writeFileSync(join(from, 'macos', 'MyOrdbok.app.tar.gz'), 'app');
	assert.throws(() => collect('mac', from), /MyOrdbok\.app\.tar\.gz\.sig/);
	writeFileSync(join(from, 'macos', 'MyOrdbok.app.tar.gz.sig'), 'sig');
	assert.deepEqual(
		collect('mac', from).map((f) => f.name),
		['MyOrdbok.mac.universal.dmg', 'MyOrdbok.mac.universal.app.tar.gz', 'MyOrdbok.mac.universal.app.tar.gz.sig'],
	);
	assert.throws(() => collect('win', from), /nsis/);
	assert.throws(() => collect(/** @type {any} */ ('bsd'), from), /mac, win or linux/);
	// Every signed bundle is one the updater knows how to install.
	for (const list of Object.values(BUNDLES)) for (const b of list) if (b.signed) assert.ok(Object.values(PLATFORMS).includes(b.name), b.name);
});

test('desktop release: latest.json names each system present, needs macOS, and keeps the full version', () => {
	const dir = mkdtempSync(join(tmpdir(), 'mo-release-'));
	assert.throws(() => manifest({ dir, version: '26.12.23+1243' }), /darwin-aarch64/);
	writeFileSync(join(dir, 'MyOrdbok.mac.universal.app.tar.gz.sig'), 'MACSIG\n');
	const m = manifest({ dir, version: '26.12.23+1243', date: new Date('2026-12-23T10:00:00Z') });
	assert.equal(m.version, '26.12.23+1243');
	assert.equal(m.pub_date, '2026-12-23T10:00:00.000Z');
	assert.deepEqual(Object.keys(m.platforms), ['darwin-aarch64', 'darwin-x86_64']);
	assert.equal(m.platforms['darwin-x86_64'].signature, 'MACSIG');
	assert.equal(m.platforms['darwin-x86_64'].url, 'https://github.com/khensolomon/myordbok/releases/download/v26.12.23-1243/MyOrdbok.mac.universal.app.tar.gz');
	writeFileSync(join(dir, 'MyOrdbok.win.x64.exe.sig'), 'WINSIG');
	assert.ok(manifest({ dir, version: '26.12.23+1243' }).platforms['windows-x86_64']);
});
