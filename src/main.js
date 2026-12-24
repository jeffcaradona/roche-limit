/**
 * main.js: where the program starts (the "composition root").
 *
 * This is the only file that touches the outside world directly: environment
 * variables, the clock, the network port and shutdown signals. It creates each
 * part and hands it what it needs. That is all "dependency injection" means
 * here: plain function arguments, no framework.
 *
 * To learn how the app fits together, read this file first, then shell/app.js.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import v8 from 'node:v8';
import { parseConfig } from './config.js';
import { createApp } from './shell/app.js';
import { createFileSessionStore } from './shell/file-session-store.js';
import { createInFlightLimiter } from './shell/in-flight-limiter.js';
import { createKpiRepository } from './shell/kpi-repository.js';
import { createMetrics } from './shell/metrics.js';
import { createRoutes } from './shell/routes.js';
import { createSessionMeter } from './shell/session-meter.js';

const config = parseConfig(process.env);

const metrics = createMetrics();
const sessionStore = await createFileSessionStore({
  directory: config.sessionDir,
  latencyMs: config.dbLatencyMs,
  wait: sleep,
});
const kpiRepository = createKpiRepository({
  payloadKb: config.kpiPayloadKb,
  latencyMs: config.dbLatencyMs,
  wait: sleep,
});
const routes = createRoutes({
  sessionMode: config.sessionMode,
  routeWorkMs: config.routeWorkMs,
  kpiRepository,
  wait: sleep,
});

const app = createApp({
  sessionSecret: config.sessionSecret,
  sessionStore,
  metrics,
  routes,
  limiter:
    config.maxInFlight > 0
      ? createInFlightLimiter({ limit: config.maxInFlight, metrics })
      : undefined,
  sessionMeter: config.sessionMetrics ? createSessionMeter({ metrics }) : undefined,
});

const server = app.listen(config.port, function announceStart(error) {
  // Express 5 reports startup problems, such as a port in use, through this
  // argument. Rethrowing stops the process instead of leaving it half-alive.
  if (error) throw error;

  // Print the settings that decide the result, so a saved log always shows
  // which run it came from. Never print the secret.
  const { sessionSecret: _secret, ...safeConfig } = config;
  console.log(
    JSON.stringify({
      message: 'started',
      ...safeConfig,
      port: server.address().port,
      nodeVersion: process.version,
      nodeOptions: process.env.NODE_OPTIONS ?? '',
      heapLimitMb: Math.round(v8.getHeapStatistics().heap_size_limit / 1024 / 1024),
    }),
  );
});

// OpenShift sends SIGTERM before it stops a pod. We stop taking new requests
// and let current ones finish. An OOM kill is SIGKILL instead, which no program
// can catch. That is why an OOM-killed pod leaves no final log line.
process.once('SIGTERM', function shutDown() {
  server.close(() => process.exit(0));
});
