import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HALF_MIN, foldOf, reportOfRegions, sameFold, segmentsOf } from '../app/core/fold.js';

const duoOpen = { width: 951, height: 669 };
const division = (active) => ({ x: 455.5, y: 0, width: 40, height: 669, active });

test('fold: two segments side by side are a book, with the fold where the first ends', () => {
	const fold = foldOf({ segments: [{ x: 0, y: 0, width: 455.5, height: 669 }, { x: 495.5, y: 0, width: 455.5, height: 669 }] });
	assert.deepEqual(fold, { kind: 'book', at: 455.5, gap: 40 });
});

test('fold: one over the other is a tabletop only while folded; flat is one page', () => {
	const segments = [{ x: 0, y: 0, width: 669, height: 455 }, { x: 0, y: 495, width: 669, height: 456 }];
	assert.deepEqual(foldOf({ segments, posture: 'folded' }), { kind: 'tabletop', at: 455, gap: 40 });
	assert.deepEqual(foldOf({ segments, posture: 'continuous' }), { kind: 'none' });
});

test('fold: a half too narrow, one segment, or a bad report is no fold', () => {
	assert.deepEqual(foldOf({ segments: [{ x: 0, y: 0, width: HALF_MIN - 1, height: 600 }, { x: 260, y: 0, width: 500, height: 600 }] }), { kind: 'none' });
	assert.deepEqual(foldOf({ segments: [{ x: 0, y: 0, width: 951, height: 669 }] }), { kind: 'none' });
	assert.deepEqual(foldOf({ segments: null }), { kind: 'none' });
	assert.deepEqual(foldOf(), { kind: 'none' });
	assert.equal(segmentsOf([{ x: 0, y: 0, width: 0, height: 10 }, { x: 1, y: 0, width: 2, height: 10 }]), null);
	assert.equal(segmentsOf([{ x: 'a', y: 0, width: 1, height: 10 }, { x: 1, y: 0, width: 2, height: 10 }]), null);
});

test('fold: the iOS reserved regions become segments while the division is active, and one page when not', () => {
	const open = reportOfRegions({ ...duoOpen, occlusions: [], divisions: [division(true)] });
	assert.equal(open.posture, 'folded');
	assert.deepEqual(open.segments, [{ x: 0, y: 0, width: 455.5, height: 669 }, { x: 495.5, y: 0, width: 455.5, height: 669 }]);
	assert.deepEqual(foldOf(open), { kind: 'book', at: 455.5, gap: 40 });
	assert.deepEqual(reportOfRegions({ ...duoOpen, occlusions: [], divisions: [division(false)] }), { segments: null, posture: 'continuous' });
	assert.deepEqual(reportOfRegions({ ...duoOpen, occlusions: [], divisions: [] }), { segments: null, posture: 'continuous' });
	assert.deepEqual(reportOfRegions(null), { segments: null, posture: 'continuous' });
	assert.deepEqual(reportOfRegions({ width: 951 }), { segments: null, posture: 'continuous' });
	// A division across the screen, the device turned: one half over the other.
	const across = reportOfRegions({ width: 669, height: 951, occlusions: [], divisions: [{ x: 0, y: 455.5, width: 669, height: 40, active: true }] });
	assert.deepEqual(across.segments, [{ x: 0, y: 0, width: 669, height: 455.5 }, { x: 0, y: 495.5, width: 669, height: 455.5 }]);
	assert.equal(foldOf(across).kind, 'tabletop');
});

test('fold: the same fold is the same layout', () => {
	assert.ok(sameFold({ kind: 'none' }, { kind: 'none' }));
	assert.ok(sameFold({ kind: 'book', at: 455.5, gap: 40 }, { kind: 'book', at: 455.7, gap: 40.2 }));
	assert.ok(!sameFold({ kind: 'book', at: 455.5, gap: 40 }, { kind: 'book', at: 400, gap: 40 }));
	assert.ok(!sameFold({ kind: 'book', at: 455.5, gap: 40 }, { kind: 'tabletop', at: 455.5, gap: 40 }));
});
