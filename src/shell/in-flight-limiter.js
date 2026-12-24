/**
 * shell/in-flight-limiter.js: caps how many requests run at the same time.
 *
 * WHY THIS PROTECTS MEMORY
 * Each request being processed ("in flight") holds its own copy of its session.
 * Memory therefore grows with requests in flight, not with requests per second.
 * Capping the first caps the second problem: how much we hold at once.
 *
 * WHERE IT MUST GO
 * BEFORE the session middleware. Once the session is loaded, the memory is
 * already spent and rejecting the request saves nothing.
 *
 * REJECTED ALTERNATIVE: a waiting queue. It is friendlier to users, but a
 * plain rejection is easier to count, and here we want to see the true cost.
 */
import { canAdmit } from '../core/admission.js';

/**
 * @param {{ limit: number, metrics: object }} deps
 */
export function createInFlightLimiter({ limit, metrics }) {
  // Each call to this factory gets its own private counter (a "closure").
  let inFlight = 0;

  return function limitInFlight(_req, res, next) {
    if (!canAdmit({ inFlight, limit })) {
      metrics.requestRejected();
      // OpenShift's router also sends 503s when a pod is down. This header
      // lets the load test tell "we said no" apart from "the pod is dead".
      res.set('X-Rejected-By', 'in-flight-limiter');
      res.set('Retry-After', '1');
      res.sendStatus(503);
      return;
    }

    inFlight += 1;
    metrics.setRequestsInFlight(inFlight);

    // Listen for 'close', not 'finish'. 'finish' never fires if the user
    // disconnects early, so those slots would leak until nobody could get in.
    res.once('close', function releaseSlot() {
      inFlight -= 1;
      metrics.setRequestsInFlight(inFlight);
    });

    next();
  };
}
