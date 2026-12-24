/**
 * Tests for the assembled app over real HTTP. They prove the parts are
 * connected in the right ORDER, which the pure tests can't show.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createApp } from '../src/shell/app.js';
import { createFileSessionStore } from '../src/shell/file-session-store.js';
import { createInFlightLimiter } from '../src/shell/in-flight-limiter.js';
import { createKpiRepository } from '../src/shell/kpi-repository.js';
import { createMetrics } from '../src/shell/metrics.js';
import { createRoutes } from '../src/shell/routes.js';
import { createSessionMeter } from '../src/shell/session-meter.js';

/** Starts a complete app on a free port and cleans up after the test. */
async function startApp(t, { sessionMode, limit = 0, routeWorkMs = 0 }) {
  const directory = await mkdtemp(join(tmpdir(), 'roche-limit-'));
  const metrics = createMetrics();
  const app = createApp({
    sessionSecret: 'test',
    sessionStore: await createFileSessionStore({ directory, latencyMs: 0, wait: sleep }),
    metrics,
    routes: createRoutes({
      sessionMode,
      routeWorkMs,
      kpiRepository: createKpiRepository({ payloadKb: 50, latencyMs: 0, wait: sleep }),
      wait: sleep,
    }),
    limiter: limit > 0 ? createInFlightLimiter({ limit, metrics }) : undefined,
    sessionMeter: createSessionMeter({ metrics }),
  });

  const server = app.listen(0);
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await rm(directory, { recursive: true, force: true });
  });

  const base = `http://localhost:${server.address().port}`;

  async function login() {
    const response = await fetch(`${base}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: 1 }),
    });
    assert.equal(response.status, 200);
    // Wait for the WHOLE reply. express-session sends the headers first, saves
    // the session, then finishes the body. fetch() returns at the headers, so
    // without this line the next request could arrive before the save is done.
    await response.text();
    return { cookie: response.headers.get('set-cookie').split(';')[0] };
  }

  async function readMetric(prefix) {
    const text = await (await fetch(`${base}/metrics`)).text();
    const line = text.split('\n').find((candidate) => candidate.startsWith(prefix));
    return Number(line?.split(' ').at(-1));
  }

  return { base, login, readMetric };
}

const UNRELATED_BYTES = 'http_session_bytes_sum{method="GET",route="/unrelated"}';

test('fat mode: an unrelated page still carries the KPI data', async (t) => {
  const { base, login, readMetric } = await startApp(t, { sessionMode: 'fat' });
  const headers = await login();
  assert.equal((await fetch(`${base}/unrelated`, { headers })).status, 200);
  await sleep(20); // the metric is recorded just after the response closes
  assert.ok((await readMetric(UNRELATED_BYTES)) > 50 * 1024);
});

test('ids-only mode: small session, and the dashboard still works', async (t) => {
  const { base, login, readMetric } = await startApp(t, { sessionMode: 'ids-only' });
  const headers = await login();
  await fetch(`${base}/unrelated`, { headers });
  await sleep(20);
  assert.ok((await readMetric(UNRELATED_BYTES)) < 200);

  const dashboard = await (await fetch(`${base}/dashboard`, { headers })).json();
  assert.ok(dashboard.kpiRowCount > 0);
});

test('pages ask for a login when there is no session', async (t) => {
  const { base } = await startApp(t, { sessionMode: 'fat' });
  assert.equal((await fetch(`${base}/unrelated`)).status, 401);
});

test('limiter rejects extra requests, keeps health up, and frees slots', async (t) => {
  const { base, login } = await startApp(t, {
    sessionMode: 'ids-only',
    limit: 1,
    routeWorkMs: 200,
  });
  const headers = await login();
  await sleep(20);

  const first = fetch(`${base}/unrelated`, { headers });
  await sleep(50); // let the first request take the only slot
  const second = await fetch(`${base}/unrelated`, { headers });
  assert.equal(second.status, 503);
  assert.equal(second.headers.get('x-rejected-by'), 'in-flight-limiter');
  assert.equal((await fetch(`${base}/healthz`)).status, 200);

  assert.equal((await first).status, 200);
  await sleep(20);
  assert.equal((await fetch(`${base}/unrelated`, { headers })).status, 200);
});

test('limiter frees the slot when a user disconnects early', async (t) => {
  const { base, login, readMetric } = await startApp(t, {
    sessionMode: 'ids-only',
    limit: 1,
    routeWorkMs: 200,
  });
  const headers = await login();
  await sleep(20);

  const signal = AbortSignal.timeout(50);
  await assert.rejects(fetch(`${base}/unrelated`, { headers, signal }));
  await sleep(50);
  assert.equal(await readMetric('http_requests_in_flight '), 0);
});
