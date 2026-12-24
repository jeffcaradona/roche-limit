/**
 * load/stress.js: the traffic for every run. This runs in k6, not in Node.
 *
 *   k6 run -e BASE_URL=http://localhost:8080 load/stress.js
 *
 * Use the SAME traffic for all runs. If the traffic changes together with the
 * app's settings, you can't tell which one caused the difference.
 *
 * WHAT A "VU" IS
 * A virtual user: one loop that logs in once, then requests pages one after
 * another. Each VU has at most one request open, so 200 VUs means up to 200
 * requests in flight.
 *
 * Optional settings: -e VUS=200  -e RAMP=40s  -e HOLD=3m
 */
import { sleep } from 'k6';
import http from 'k6/http';
import { Counter, Rate } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/+$/, '');
if (!BASE_URL) throw new Error('Set the target: k6 run -e BASE_URL=https://... load/stress.js');

// k6's built-in failure rate mixes two very different things. We split them:
/** The limiter said no. The pod is healthy and protecting itself. */
const turnedAway = new Rate('app_turned_away');
/** No answer, or an error from something other than the limiter. */
const broken = new Rate('app_broken');
/** Logins, including repeat logins after a session was lost. */
const logins = new Counter('app_logins');

export const options = {
  // By default k6 empties each VU's cookies after every loop, which would log
  // the user out each time. Real browsers keep their cookies.
  noCookiesReset: true,
  scenarios: {
    office_morning: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: __ENV.RAMP || '40s', target: Number(__ENV.VUS || 200) },
        { duration: __ENV.HOLD || '3m', target: Number(__ENV.VUS || 200) },
        { duration: '15s', target: 0 },
      ],
    },
  },
  // There are deliberately no pass/fail thresholds. Run 1 is SUPPOSED to break.
};

// Variables out here exist once per VU, so each user tracks their own login.
let loggedIn = false;

/** Sorts a reply into one of our groups. Returns true if it succeeded. */
function record(response) {
  const byLimiter = response.headers['X-Rejected-By'] === 'in-flight-limiter';
  // k6 uses status 0 when it got no reply at all, e.g. the pod just died.
  const isBroken = !byLimiter && (response.status === 0 || response.status >= 500);

  turnedAway.add(byLimiter);
  broken.add(isBroken);
  return response.status === 200;
}

function login() {
  logins.add(1);
  const response = http.post(
    `${BASE_URL}/login`,
    // __VU is this virtual user's number: 1, 2, 3...
    JSON.stringify({ userId: __VU }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  loggedIn = record(response);
}

export default function visitPages() {
  if (!loggedIn) login();
  if (!loggedIn) {
    sleep(1); // same courtesy as below: don't hammer an app in trouble
    return;
  }

  // One page in ten is the dashboard; the rest never use KPI data.
  const path = __ITER % 10 === 0 ? '/dashboard' : '/unrelated';
  const response = http.get(`${BASE_URL}${path}`);

  if (!record(response)) {
    // 401 means the server no longer knows our session, so log in again.
    if (response.status === 401) loggedIn = false;
    // The limiter asks us to wait a second (Retry-After). Without a pause,
    // rejected users would retry instantly and create a flood of their own.
    sleep(1);
  }
}
