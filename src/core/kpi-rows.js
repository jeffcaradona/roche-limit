/**
 * core/kpi-rows.js: makes fake KPI report rows of a chosen size.
 *
 * WHY FAKE DATA
 * No real data belongs in this repo. We only need data with the same
 * SHAPE and SIZE: many small objects, which cost far more memory once parsed
 * than their JSON text suggests.
 *
 * PURE: the same inputs always give the same rows. We avoid Math.random() and
 * Date.now() so that every test run carries exactly the same load.
 */

function buildKpiRow(userId, index) {
  return {
    id: index,
    userId,
    metric: `metric-${index % 25}`,
    location: `LOC-${String(index % 400).padStart(4, '0')}`,
    period: `2026-${String((index % 12) + 1).padStart(2, '0')}`,
    actual: index * 1.5,
    target: index * 1.6,
  };
}

/**
 * Adds rows until their JSON reaches the target size.
 *
 * @param {{ userId: number, targetKb: number }} options
 * @returns {object[]}
 */
export function buildKpiRows({ userId, targetKb }) {
  const targetLength = targetKb * 1024;
  const rows = [];

  // Start at 2 for the surrounding "[]". Each row then adds its own JSON plus
  // a comma. Counting as we go avoids re-stringifying the whole array on every
  // step, which would get slower and slower as the array grew.
  let jsonLength = 2;
  while (jsonLength < targetLength) {
    const row = buildKpiRow(userId, rows.length);
    rows.push(row);
    jsonLength += JSON.stringify(row).length + 1;
  }

  return rows;
}
