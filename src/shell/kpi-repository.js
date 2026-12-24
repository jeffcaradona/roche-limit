/**
 * shell/kpi-repository.js: pretends to be the database that holds KPI data.
 *
 * In a real app this would call a stored procedure through node-mssql:
 *
 *   pool.request().input('UserId', userId).execute('dbo.SomeProcedure')
 *
 * Routes only know "something with a getKpiRows(userId) method". That agreement
 * is the contract, and it means the fake can be swapped for the real thing
 * without touching a route.
 */
import { buildKpiRows } from '../core/kpi-rows.js';

/**
 * @param {object} deps
 * @param {number} deps.payloadKb
 * @param {number} deps.latencyMs
 * @param {(ms: number) => Promise<void>} deps.wait
 *   Injected so tests can pass a version that returns immediately.
 */
export function createKpiRepository({ payloadKb, latencyMs, wait }) {
  async function getKpiRows(userId) {
    await wait(latencyMs);
    return buildKpiRows({ userId, targetKb: payloadKb });
  }

  return Object.freeze({ getKpiRows });
}
