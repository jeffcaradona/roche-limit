/**
 * shell/file-session-store.js: stands in for connect-mssql-v2.
 *
 * WHAT WE ARE IMITATING
 * connect-mssql-v2 keeps each session as one JSON string in a SQL Server row.
 * get() reads the whole string and JSON.parses it. set() stringifies the whole
 * session and writes it back. There is no way to load just part of a session.
 *
 * WHY FILES, AND NOT A Map IN MEMORY
 * A Map would keep every user's session inside the very process whose memory we
 * are measuring. With a real store those bytes sit in SQL Server. Files keep them outside
 * the heap, and they survive a container restart, just as SQL Server would.
 * That matters: after an OOM kill, users return with the same huge sessions.
 *
 * WHAT WE ARE NOT IMITATING
 * The SQL driver's own buffers and the network. Expect the real app to use
 * somewhat MORE memory than this one.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import session from 'express-session';

/**
 * @param {object} deps
 * @param {string} deps.directory
 * @param {number} deps.latencyMs
 * @param {(ms: number) => Promise<void>} deps.wait
 */
export async function createFileSessionStore({ directory, latencyMs, wait }) {
  await mkdir(directory, { recursive: true });

  // Hashing the id gives a safe file name whatever characters it contains, so
  // a strange id can never point at a file outside our directory.
  function pathFor(sessionId) {
    const name = createHash('sha256').update(sessionId).digest('hex');
    return join(directory, `${name}.json`);
  }

  async function readSession(sessionId) {
    await wait(latencyMs);
    try {
      return JSON.parse(await readFile(pathFor(sessionId), 'utf8'));
    } catch (error) {
      // ENOENT means "no such file". That is normal, not a failure: it is how
      // we find out that a session doesn't exist.
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function writeSession(sessionId, contents) {
    await wait(latencyMs);
    // Write to a temporary file, then rename it into place. A rename happens
    // all at once, so a request reading at the same moment sees either the old
    // session or the new one, never a half-written file.
    const temporaryPath = join(directory, `${randomUUID()}.tmp`);
    await writeFile(temporaryPath, JSON.stringify(contents));
    await rename(temporaryPath, pathFor(sessionId));
  }

  async function deleteSession(sessionId) {
    await wait(latencyMs);
    await rm(pathFor(sessionId), { force: true });
  }

  // express-session predates promises and expects callback(error, result).
  // We pass BOTH handlers to a single .then() on purpose. With
  // .then(...).catch(...), an error thrown inside the callback itself would be
  // caught too, and the callback would run a second time.
  function settle(promise, callback) {
    promise.then(
      (result) => callback?.(null, result),
      (error) => callback?.(error),
    );
  }

  // Elsewhere our factories return frozen plain objects. This one can't:
  // express-session needs a real Store, because it adds listeners to it and
  // uses its built-in createSession() method.
  const store = new session.Store();
  store.get = (id, callback) => settle(readSession(id), callback);
  store.set = (id, contents, callback) => settle(writeSession(id, contents), callback);
  store.destroy = (id, callback) => settle(deleteSession(id), callback);
  // The real store runs a small UPDATE here to push back the expiry date. Our
  // test sessions never expire, so we only imitate the wait.
  store.touch = (_id, _contents, callback) => settle(wait(latencyMs), callback);

  return store;
}
