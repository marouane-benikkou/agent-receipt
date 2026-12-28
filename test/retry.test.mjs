import test from 'node:test';
import assert from 'node:assert/strict';
import { retry } from '../src/lib/retry.mjs';

test('retry calls the function until it succeeds', async () => {
  let calls = 0;
  const result = await retry(async () => {
    calls += 1;
    if (calls < 3) throw new Error('flaky');
    return 'ok';
  }, { attempts: 3, baseDelayMs: 1 });
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
});

test('retry gives up after the last attempt', async () => {
  await assert.rejects(() => retry(async () => { throw new Error('always'); }, { attempts: 2, baseDelayMs: 1 }));
});
