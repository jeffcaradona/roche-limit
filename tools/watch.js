/**
 * tools/watch.js: records the app's memory and session numbers during a run.
 *
 *   node tools/watch.js http://localhost:8080 run-1
 *
 * Start it before k6. Press Ctrl+C when k6 is done to get the report.
 *
 * WHY A SEPARATE PROGRAM
 * The app keeps its metrics in its own memory, so they disappear when it is
 * killed. That is exactly the moment we care about. Something outside has to
 * write them down as they happen.
 *
 * WHAT IT CAN MISS
 * It checks once a second. Memory can jump between the last check and a kill,
 * so in a crashing run the true peak is HIGHER than the one reported, and
 * requests that never finished aren't counted.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { addReading, CSV_HEADER, EMPTY_RUN, parseReading, toCsvRow, toReport } from './run-record.js';

const [baseUrl, name] = process.argv.slice(2);
// The name becomes a file name, so we allow only safe characters.
if (!baseUrl || !/^[\w-]+$/.test(name ?? '')) {
  console.error('Usage: node tools/watch.js BASE_URL RUN_NAME   (letters, digits, - and _)');
  process.exit(1);
}

const metricsUrl = new URL('/metrics', baseUrl);
const csvPath = join('results', `${name}.csv`);
const reportPath = join('results', `${name}.md`);

/** Returns null when the app is down or too busy to answer in time. */
async function takeReading() {
  try {
    const response = await fetch(metricsUrl, { signal: AbortSignal.timeout(2000) });
    return response.ok ? parseReading(await response.text()) : null;
  } catch {
    return null;
  }
}

mkdirSync('results', { recursive: true });
writeFileSync(csvPath, `${CSV_HEADER}\n`); // starts fresh, replacing an old run

let run = EMPTY_RUN;
const startedAt = performance.now();

process.once('SIGINT', function finish() {
  const report = toReport(name, run);
  writeFileSync(reportPath, `${report}\n`);
  console.log(`\n${report}\n\nSaved ${csvPath} and ${reportPath}`);
  process.exit(0);
});

console.log(`Watching ${metricsUrl}. Press Ctrl+C when k6 finishes.\n${CSV_HEADER}`);
while (true) {
  const reading = await takeReading();
  run = addReading(run, reading);

  const row = toCsvRow(Math.round((performance.now() - startedAt) / 1000), reading);
  // Written straight away, so closing the window by accident loses nothing.
  appendFileSync(csvPath, `${row}\n`);
  console.log(row);
  await sleep(1000);
}
