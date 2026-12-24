/**
 * core/session-size.js: measures a session.
 *
 * READ THIS BEFORE QUOTING THE NUMBER
 * This is the size of the session as JSON TEXT. The parsed objects usually use
 * several times more heap memory. Use it to compare routes and spot growth,
 * not to predict exact memory use.
 */

/**
 * @param {object} session
 * @returns {number} bytes of UTF-8 JSON
 */
export function measureSessionBytes(session) {
  // Buffer.byteLength counts bytes. A string's .length counts UTF-16 units,
  // which is too low for text such as "é".
  return Buffer.byteLength(JSON.stringify(session));
}
