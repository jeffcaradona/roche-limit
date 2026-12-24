/** Tests for the watcher's arithmetic, especially what happens at a crash. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addReading, EMPTY_RUN, parseReading, toCsvRow, toReport } from '../tools/run-record.js';

const TEXT = `# HELP ignored
process_start_time_seconds 100
process_resident_memory_bytes 1048576
http_session_bytes_sum{method="GET",route="/unrelated"} 2048
http_session_bytes_count{method="GET",route="/unrelated"} 2
`;

test('parseReading picks out the numbers and defaults the missing ones', () => {
  const reading = parseReading(TEXT);
  assert.equal(reading.startedAt, 100);
  assert.equal(reading.unrelatedBytes, 2048);
  assert.equal(reading.sessionInFlightBytes, 0);
});

test('totals survive a crash, when the counters start again from zero', () => {
  const before = parseReading(TEXT);
  const after = { ...before, startedAt: 200, unrelatedBytes: 1024, unrelatedRequests: 1 };
  const run = [before, null, after].reduce(addReading, EMPTY_RUN);

  assert.equal(run.starts, 2);
  assert.equal(run.missed, 1);
  const report = toReport('demo', run);
  assert.match(report, /requests finished \| 3 \|/);
  assert.match(report, /never used it \| 3\.0 KB \|/);
  assert.match(report, /Restarts seen \| 1 \|/);
});

test('a missed check leaves the memory columns empty instead of zero', () => {
  assert.equal(toCsvRow(5, null), '5,0,,,');
});
