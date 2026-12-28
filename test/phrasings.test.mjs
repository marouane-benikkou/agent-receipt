import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyClaim } from '../src/claims.mjs';

test('"no regressions" reads as a test claim', () => {
  assert.equal(classifyClaim('No regressions found.').kind, 'tests');
});

test('"tests are green" reads as a test claim', () => {
  assert.equal(classifyClaim('The tests are all green now.').kind, 'tests');
});

test('other phrasings still fall through to unverifiable claims', () => {
  assert.equal(classifyClaim('Improved the accuracy of claim detection.').kind, 'other');
});
