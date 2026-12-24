/**
 * core/session-contents.js: decides what login puts on the session.
 *
 * THIS IS THE HEART OF THE EXPERIMENT. Everything else in the repo exists to
 * measure the difference between the two branches below.
 *
 * WHY THE CHOICE MATTERS
 * req.session looks like a cache, but it isn't one. express-session loads the
 * ENTIRE session from the store at the start of EVERY request, including
 * requests that never look at it. Whatever we put here gets read, parsed and
 * hashed again and again until the user logs out.
 *
 * The rule: the session says WHO YOU ARE; routes fetch WHAT THE PAGE NEEDS.
 */
import { SESSION_MODES } from '../config.js';

/** Does this mode need KPI rows at login? Lets us skip a pointless query. */
export function needsKpiAtLogin(sessionMode) {
  return sessionMode === SESSION_MODES.FAT;
}

/**
 * @param {{ sessionMode: string, userId: number, kpiRows?: object[] }} options
 * @returns {object} the fields to copy onto req.session
 */
export function buildSessionContents({ sessionMode, userId, kpiRows }) {
  if (sessionMode === SESSION_MODES.FAT) return { userId, kpiRows };
  return { userId };
}
