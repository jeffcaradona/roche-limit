/**
 * shell/app.js: puts the middleware in order.
 *
 * ORDER IS THE WHOLE POINT OF THIS FILE. Express runs middleware from top to
 * bottom, so a request only pays for what sits above the place it is answered:
 *
 *   1. /healthz, /metrics   always answer, never load a session
 *   2. in-flight limiter    says no BEFORE any memory is spent
 *   3. session              loads the whole session (the expensive part)
 *   4. session meter        measures what step 3 loaded
 *   5. routes
 *
 * This function only connects parts it is given. It never reads process.env or
 * opens a port, which lets the tests build a complete app of their own.
 */
import express from 'express';
import session from 'express-session';

/**
 * @param {object} deps
 * @param {string} deps.sessionSecret
 * @param {object} deps.sessionStore
 * @param {object} deps.metrics
 * @param {Function} deps.routes
 * @param {Function} [deps.limiter]       left out = no limit
 * @param {Function} [deps.sessionMeter]  left out = no measuring
 */
export function createApp({
  sessionSecret,
  sessionStore,
  metrics,
  routes,
  limiter,
  sessionMeter,
}) {
  const app = express();
  app.disable('x-powered-by');

  // If the health check sat below the limiter, a busy pod would answer it with
  // 503, and OpenShift would treat a pod that is only busy as broken.
  app.get('/healthz', function healthz(_req, res) {
    res.json({ status: 'ok' });
  });

  app.get('/metrics', async function renderMetrics(_req, res) {
    res.type(metrics.contentType).send(await metrics.render());
  });

  if (limiter) app.use(limiter);

  app.use(
    session({
      secret: sessionSecret,
      store: sessionStore,
      // false = don't write the session back when nothing changed. The default
      // (true) would rewrite the whole blob on every single request.
      resave: false,
      // false = don't store empty sessions for visitors who never log in.
      saveUninitialized: false,
      // "secure" cookies are left off because the pod itself receives plain
      // HTTP (the router handles TLS). Fine for fake data; a real app should
      // set secure: true together with app.set('trust proxy', 1).
      cookie: { httpOnly: true, sameSite: 'lax' },
    }),
  );

  if (sessionMeter) app.use(sessionMeter);
  app.use(routes);

  return app;
}
