/**
 * shell/metrics.js: the numbers this app publishes for Prometheus.
 *
 * The rest of the app never imports @prometheus-io/client. It receives this object and
 * calls plainly named methods, so changing metrics libraries means changing
 * only this file.
 */
import client from '@prometheus-io/client';

export function createMetrics() {
  // We make our own registry rather than use @prometheus-io/client's global one. Metric
  // names must be unique per registry, so with the global one a second test
  // creating a second app would crash with "already registered".
  const registry = new client.Registry();

  // Adds Node's own metrics, including:
  //   process_resident_memory_bytes      what the pod limit roughly sees (RSS)
  //   nodejs_heap_space_size_used_bytes  each V8 heap space, such as old
  client.collectDefaultMetrics({ register: registry });

  const sessionBytes = new client.Histogram({
    name: 'http_session_bytes',
    help: 'Session size as JSON, measured as each request loads it',
    labelNames: ['method', 'route'],
    buckets: [1, 4, 16, 64, 256, 1024, 4096].map((kb) => kb * 1024),
    registers: [registry],
  });

  const sessionBytesInFlight = new client.Gauge({
    name: 'http_session_in_flight_bytes',
    help: 'Combined session size of all requests being processed right now',
    registers: [registry],
  });

  const requestsInFlight = new client.Gauge({
    name: 'http_requests_in_flight',
    help: 'Requests holding a slot in the in-flight limiter',
    registers: [registry],
  });

  const requestsRejected = new client.Counter({
    name: 'http_requests_rejected_total',
    help: 'Requests turned away with a 503 by the in-flight limiter',
    registers: [registry],
  });

  return Object.freeze({
    contentType: registry.contentType,
    render: () => registry.metrics(),
    sessionLoaded: (bytes) => sessionBytesInFlight.inc(bytes),
    sessionReleased: ({ bytes, method, route }) => {
      sessionBytesInFlight.dec(bytes);
      sessionBytes.observe({ method, route }, bytes);
    },
    setRequestsInFlight: (count) => requestsInFlight.set(count),
    requestRejected: () => requestsRejected.inc(),
  });
}
