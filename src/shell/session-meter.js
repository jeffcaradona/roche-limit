/**
 * shell/session-meter.js: records how much session each request carries.
 *
 * WHERE IT MUST GO
 * AFTER the session middleware, because req.session doesn't exist before it.
 *
 * WHAT IT COSTS
 * One extra JSON.stringify of the whole session per request. express-session
 * already does this about three times to detect changes, so the meter makes a
 * bad situation slightly worse. Use SESSION_METRICS=false to switch it off.
 *
 * WHAT IT MISSES
 * It measures the session as it was LOADED. Data added during login shows up
 * on the user's next request, not on the login itself.
 */
import { measureSessionBytes } from '../core/session-size.js';

/**
 * @param {{ metrics: object }} deps
 */
export function createSessionMeter({ metrics }) {
  return function meterSession(req, res, next) {
    const bytes = measureSessionBytes(req.session);
    metrics.sessionLoaded(bytes);

    res.once('close', function recordSession() {
      // req.route is only known once Express has matched a route, which is why
      // we read it here and not above. We record the PATTERN ("/users/:id"),
      // never the real URL, or every user would create a brand-new metric.
      const route = req.route ? `${req.baseUrl}${req.route.path}` : 'unmatched';
      metrics.sessionReleased({ bytes, method: req.method, route });
    });

    next();
  };
}
