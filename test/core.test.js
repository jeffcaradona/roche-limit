/**
 * Tests for the pure code. No server, no files, no waiting: values in, values
 * out. This is the payoff for keeping decisions out of the shell.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseConfig } from '../src/config.js';
import { canAdmit } from '../src/core/admission.js';
import { buildKpiRows } from '../src/core/kpi-rows.js';
import { buildSessionContents } from '../src/core/session-contents.js';
import { measureSessionBytes } from '../src/core/session-size.js';

test('parseConfig fills in defaults and freezes the result', () => {
  const config = parseConfig({ SESSION_SECRET: 'x' });
  assert.equal(config.sessionMode, 'fat');
  assert.equal(config.maxInFlight, 0);
  assert.ok(Object.isFrozen(config));
});

test('parseConfig reports every problem at once', () => {
  assert.throws(
    () => parseConfig({ SESSION_MODE: 'big', MAX_IN_FLIGHT: '2.5', SESSION_METRICS: 'yes' }),
    (error) =>
      ['SESSION_MODE', 'MAX_IN_FLIGHT', 'SESSION_METRICS', 'SESSION_SECRET'].every((name) =>
        error.message.includes(name),
      ),
  );
});

test('buildKpiRows lands close to the requested size', () => {
  const size = JSON.stringify(buildKpiRows({ userId: 1, targetKb: 100 })).length;
  assert.ok(size >= 100 * 1024 - 1 && size < 101 * 1024, `got ${size}`);
});

test('only fat mode puts KPI rows on the session', () => {
  const kpiRows = [{ id: 1 }];
  assert.deepEqual(buildSessionContents({ sessionMode: 'fat', userId: 7, kpiRows }), {
    userId: 7,
    kpiRows,
  });
  assert.deepEqual(buildSessionContents({ sessionMode: 'ids-only', userId: 7 }), { userId: 7 });
});

test('canAdmit allows exactly `limit` requests', () => {
  assert.equal(canAdmit({ inFlight: 19, limit: 20 }), true);
  assert.equal(canAdmit({ inFlight: 20, limit: 20 }), false);
});

test('measureSessionBytes counts bytes, not characters', () => {
  assert.equal(measureSessionBytes({ a: 'é' }), 10);
});
