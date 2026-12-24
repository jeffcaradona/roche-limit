/**
 * core/admission.js: the rule for letting a request in or turning it away.
 *
 * It is one line of logic, so why give it a file? Because the counting (which
 * changes over time) lives in the middleware, while the RULE lives here where
 * it can be tested without a web server.
 */

/**
 * @param {{ inFlight: number, limit: number }} state
 *   inFlight = requests already being processed, not counting this one
 * @returns {boolean} true if there is a free slot
 */
export function canAdmit({ inFlight, limit }) {
  return inFlight < limit;
}
