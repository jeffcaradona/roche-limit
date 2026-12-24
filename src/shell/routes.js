/**
 * shell/routes.js: the pages of our pretend app.
 *
 *   POST /login      starts a session (small or huge, depending on the mode)
 *   GET  /dashboard  the ONE page that uses KPI data
 *   GET  /unrelated  any other page; it never touches KPI data
 *
 * Watch /unrelated. In fat mode it pays for KPI data it never uses.
 */
import express from 'express';
import { buildSessionContents, needsKpiAtLogin } from '../core/session-contents.js';

function requireLogin(req, res, next) {
  if (req.session.userId === undefined) {
    res.status(401).json({ error: 'Log in first' });
    return;
  }
  next();
}

/**
 * @param {object} deps
 * @param {string} deps.sessionMode
 * @param {number} deps.routeWorkMs
 * @param {{ getKpiRows: (userId: number) => Promise<object[]> }} deps.kpiRepository
 * @param {(ms: number) => Promise<void>} deps.wait
 */
export function createRoutes({ sessionMode, routeWorkMs, kpiRepository, wait }) {
  const router = express.Router();

  // Express 5 forwards errors from async handlers by itself, so these need no
  // try/catch. In Express 4 a rejected promise here would hang the request.
  router.post('/login', express.json(), async function login(req, res) {
    const userId = req.body?.userId;
    if (!Number.isInteger(userId)) {
      res.status(400).json({ error: 'userId must be a whole number' });
      return;
    }

    const kpiRows = needsKpiAtLogin(sessionMode)
      ? await kpiRepository.getKpiRows(userId)
      : undefined;

    // express-session notices the change and saves it before replying.
    Object.assign(req.session, buildSessionContents({ sessionMode, userId, kpiRows }));
    res.json({ userId });
  });

  router.get('/dashboard', requireLogin, async function showDashboard(req, res) {
    // Fat mode already has the rows on the session. Ids-only mode fetches them
    // now, for this one request, and they can be freed as soon as it ends.
    const kpiRows =
      req.session.kpiRows ?? (await kpiRepository.getKpiRows(req.session.userId));
    await wait(routeWorkMs);
    res.json({ kpiRowCount: kpiRows.length });
  });

  router.get('/unrelated', requireLogin, async function showUnrelated(_req, res) {
    await wait(routeWorkMs);
    res.json({ ok: true });
  });

  return router;
}
