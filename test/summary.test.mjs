import test from 'node:test';
import assert from 'node:assert/strict';
import { countsLine } from '../src/lib/summary.mjs';

test('the counts line adds up every verdict', () => {
  const line = countsLine([{ verdict: 'verified' }, { verdict: 'verified' }, { verdict: 'false_ok' }]);
  assert.equal(line, '2 verified · 1 contradicted · 0 unverifiable');
});

test('an empty receipt still reads as a sentence', () => {
  assert.equal(countsLine([]), '0 verified · 0 contradicted · 0 unverifiable');
});
