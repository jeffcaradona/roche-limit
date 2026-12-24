/**
 * config.js: turns environment variables into one validated, read-only object.
 *
 * WHY THIS FILE EXISTS
 * Everything in process.env is a string and might be missing or misspelled.
 * We check it all once, at startup, so the rest of the code can trust it.
 * A typo stops the pod immediately with a clear message, which is much better
 * than a stress test that ran for ten minutes with the wrong settings.
 *
 * This function is PURE: it reads only its argument and changes nothing.
 * main.js passes in process.env, and the tests pass in a plain object.
 */

/** The two designs we are comparing. See core/session-contents.js. */
export const SESSION_MODES = Object.freeze({
  /** KPI rows are stored on req.session at login (the design that hurts). */
  FAT: 'fat',
  /** Only the user's id is stored; a route fetches KPI rows when needed. */
  IDS_ONLY: 'ids-only',
});

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Readonly<object>} validated settings
 * @throws {Error} listing EVERY problem, so you fix them in one pass
 */
export function parseConfig(env) {
  const problems = [];

  function readInteger(name, fallback, minimum) {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;

    const value = Number(raw);
    if (!Number.isInteger(value) || value < minimum) {
      problems.push(`${name} must be a whole number >= ${minimum}, got "${raw}"`);
    }
    return value;
  }

  function readBoolean(name, fallback) {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;

    // Boolean("false") is true in JavaScript, because any non-empty string is
    // truthy. So we compare against the exact words instead.
    if (raw !== 'true' && raw !== 'false') {
      problems.push(`${name} must be "true" or "false", got "${raw}"`);
    }
    return raw === 'true';
  }

  const sessionMode = env.SESSION_MODE || SESSION_MODES.FAT;
  if (!Object.values(SESSION_MODES).includes(sessionMode)) {
    const allowed = Object.values(SESSION_MODES).join(' or ');
    problems.push(`SESSION_MODE must be ${allowed}, got "${sessionMode}"`);
  }

  // There is deliberately no default secret. Generating a random one at
  // startup would also be wrong: after an OOM restart every cookie would stop
  // working, and we want users to come back with their big sessions.
  if (!env.SESSION_SECRET) problems.push('SESSION_SECRET is required');

  const config = {
    port: readInteger('PORT', 8080, 0),
    sessionSecret: env.SESSION_SECRET,
    sessionDir: env.SESSION_DIR || '.sessions',
    sessionMode,
    /** Approximate JSON size of one user's KPI data. */
    kpiPayloadKb: readInteger('KPI_PAYLOAD_KB', 1200, 1),
    /** Pretend network + SQL Server time for each database call. */
    dbLatencyMs: readInteger('DB_LATENCY_MS', 20, 0),
    /** Pretend time a normal route spends on its own work. */
    routeWorkMs: readInteger('ROUTE_WORK_MS', 100, 0),
    /** Most requests allowed at once. 0 turns the limiter off. */
    maxInFlight: readInteger('MAX_IN_FLIGHT', 0, 0),
    sessionMetrics: readBoolean('SESSION_METRICS', true),
  };

  if (problems.length > 0) {
    throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  }

  return Object.freeze(config);
}
