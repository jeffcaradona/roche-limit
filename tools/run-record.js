/**
 * tools/run-record.js: the thinking behind the watcher. PURE functions only.
 *
 * It turns the text from /metrics into numbers, adds them up over a run, and
 * writes the final report. No network, files or clock: see watch.js for those.
 */

const BYTES_PER_MB = 1024 * 1024;
const UNRELATED = '{method="GET",route="/unrelated"}';

/**
 * Reads Prometheus text, which has one metric per line: "name{labels} 123".
 *
 * REJECTED ALTERNATIVE: a parsing library. We need six plain numbers, so one
 * split per line is easier to understand than another dependency.
 *
 * @param {string} text
 * @returns {object} one reading
 */
export function parseReading(text) {
  const values = new Map();
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    const lastSpace = line.lastIndexOf(' ');
    values.set(line.slice(0, lastSpace), Number(line.slice(lastSpace + 1)));
  }

  return {
    // Changes whenever the app restarts, which is how we count crashes.
    startedAt: values.get('process_start_time_seconds'),
    rssBytes: values.get('process_resident_memory_bytes') ?? 0,
    heapUsedBytes: values.get('nodejs_heap_size_used_bytes') ?? 0,
    sessionInFlightBytes: values.get('http_session_in_flight_bytes') ?? 0,
    // Missing until the first request finishes, so 0 is the right default.
    unrelatedBytes: values.get(`http_session_bytes_sum${UNRELATED}`) ?? 0,
    unrelatedRequests: values.get(`http_session_bytes_count${UNRELATED}`) ?? 0,
  };
}

/** A run with nothing recorded yet. */
export const EMPTY_RUN = Object.freeze({
  readings: 0,
  missed: 0,
  starts: 0,
  peakRssBytes: 0,
  peakHeapUsedBytes: 0,
  peakSessionInFlightBytes: 0,
  // Totals from app processes that have already died.
  finishedBytes: 0,
  finishedRequests: 0,
  last: null,
});

/**
 * Adds one reading to the run. Returns a NEW run; the old one isn't changed.
 *
 * @param {object} run
 * @param {object | null} reading  null means the app didn't answer
 */
export function addReading(run, reading) {
  if (reading === null) return { ...run, missed: run.missed + 1 };

  // Counters start again from zero after a crash. Before moving on to the new
  // process, we bank what the old one had counted, or we would lose it.
  const restarted = run.last !== null && run.last.startedAt !== reading.startedAt;
  const isNewProcess = run.last === null || restarted;

  return {
    ...run,
    readings: run.readings + 1,
    starts: run.starts + (isNewProcess ? 1 : 0),
    peakRssBytes: Math.max(run.peakRssBytes, reading.rssBytes),
    peakHeapUsedBytes: Math.max(run.peakHeapUsedBytes, reading.heapUsedBytes),
    peakSessionInFlightBytes: Math.max(
      run.peakSessionInFlightBytes,
      reading.sessionInFlightBytes,
    ),
    finishedBytes: run.finishedBytes + (restarted ? run.last.unrelatedBytes : 0),
    finishedRequests: run.finishedRequests + (restarted ? run.last.unrelatedRequests : 0),
    last: reading,
  };
}

function toMb(bytes) {
  return (bytes / BYTES_PER_MB).toFixed(1);
}

function formatSize(bytes) {
  if (bytes < 1024) return `${Math.round(bytes)} bytes`;
  if (bytes < BYTES_PER_MB) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${toMb(bytes)} MB`;
}

export const CSV_HEADER = 'seconds,answered,rss_mb,heap_used_mb,session_in_flight_mb';

/** One CSV line. Memory columns stay empty when the app didn't answer. */
export function toCsvRow(seconds, reading) {
  if (reading === null) return `${seconds},0,,,`;
  return [
    seconds,
    1,
    toMb(reading.rssBytes),
    toMb(reading.heapUsedBytes),
    toMb(reading.sessionInFlightBytes),
  ].join(',');
}

/** The final report, as a Markdown table that can be pasted anywhere. */
export function toReport(name, run) {
  const bytes = run.finishedBytes + (run.last?.unrelatedBytes ?? 0);
  const requests = run.finishedRequests + (run.last?.unrelatedRequests ?? 0);
  const average = requests === 0 ? 'none finished' : formatSize(bytes / requests);

  return [
    `| ${name} | |`,
    '|---|---|',
    `| Session carried by each \`/unrelated\` request (average) | ${average} |`,
    `| \`/unrelated\` requests finished | ${requests} |`,
    `| Total session data loaded for a page that never used it | ${formatSize(bytes)} |`,
    `| Most session data held at one moment (as JSON) | ${formatSize(run.peakSessionInFlightBytes)} |`,
    `| Highest memory seen (RSS) | ${formatSize(run.peakRssBytes)} |`,
    `| Highest JavaScript heap seen | ${formatSize(run.peakHeapUsedBytes)} |`,
    `| Restarts seen | ${Math.max(0, run.starts - 1)} |`,
    `| Checks with no answer | ${run.missed} of ${run.missed + run.readings} |`,
  ].join('\n');
}
