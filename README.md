# roche-limit

A small Express app that shows how putting too much data in `req.session` kills
a memory-limited container, and which fixes actually help.

> The Roche limit is the distance at which a body is torn apart because the
> forces on it exceed what holds it together. Here, the limit is 350 MiB.

*The code and docs were written by Claude (an AI) at Jeff Caradona's direction.
All data is fake.*

## The idea in one minute

`req.session` looks like a cache, but `express-session` loads the **whole**
session on **every** request, including requests that never use it. The app has
two modes:

| Mode | What login stores | What `/unrelated` pays for |
|---|---|---|
| `fat` | user id + 2.4 MB of KPI rows | all 2.4 MB, though it never uses them |
| `ids-only` | user id | a few bytes |

**The session says who you are. Routes fetch what the page needs.**

Slow routes make it worse. Each request holds its copy of the session until it
finishes, so memory grows with *session size × requests in progress*.

## Results so far

200 users, 2.4 MB of KPI data, 5-second routes, 350 MiB limit, Node 22.24. Each
row is **one** 80-second run in a Linux memory cgroup, using a load script
equivalent to `load/stress.js`. Expect different numbers on your machine; look at
the pattern.

| Run | Settings | Outcome | Peak RSS | Pages served |
|---|---|---|---|---|
| 0 | Node's defaults (259 MB heap) | Died, exit **134** | 353 MB | 383 |
| 1 | Heap allowed to reach 1 GB | Died, exit **137** (OOM-killed) | 376 MB | 94 |
| 2 | Heap sized to fit the pod | Died, exit **134** | 290 MB | 162 |
| 3 | Run 2 + max 20 at a time | Survived, most requests got a 503 | 184 MB | 313 |
| 4 | Run 2's flags, small sessions | **Survived, no errors** | 226 MB | **2,480** |

RSS includes shared file pages the limit can reclaim, so it can read slightly
above 350.

- **Flags choose how you die, not whether.** Run 2 still crashed.
- **The limiter keeps the pod alive** by turning users away.
- **Only the smaller session fixed it**, and it served the most pages.
- Run 4 isn't free: `/dashboard` still holds its data while it runs.

### The exit code is a clue

| Exit code | Who ended it | Usual meaning |
|---|---|---|
| **137** | The kernel (`OOMKilled`) | The process outgrew the pod. Check for a heap setting too big for the limit, or memory outside the heap (buffers, native code) |
| **134** | Node itself (`JavaScript heap out of memory`) | JavaScript objects outgrew the heap limit |

## Try it without a cluster

You need Podman (or Docker) and [k6](https://k6.io).

```
podman build -t roche-limit -f Containerfile .
podman run --name roche-limit --memory=350m --memory-swap=350m -p 8080:8080 -e SESSION_SECRET=local-only --env-file runs/run-1-oomkilled.env roche-limit
```

In a second terminal:

```
k6 run -e BASE_URL=http://localhost:8080 load/stress.js
```

Then see how it ended, and clean up before the next run:

```
podman inspect roche-limit --format "{{.State.ExitCode}} {{.State.OOMKilled}}"
podman rm -f roche-limit
```

Run the tests with `npm ci`, then `npm test`.

## Seeing what the session costs

k6 shows *that* the app broke. `tools/watch.js` shows *why*. It records memory
and session size once a second, from outside the container, so the numbers
survive a crash. It needs Node 22 or newer, but no `npm install`.

Start it in its own terminal **before** k6, giving each run a name. Press Ctrl+C
when k6 finishes:

```
node tools/watch.js http://localhost:8080 run-1
```

It saves `results/run-1.csv` (one line a second, ready to chart) and
`results/run-1.md` (the summary). Two 70-second runs, 200 users each:

| | Run 1: KPI data in session | Run 4: ids only |
|---|---|---|
| Session carried by each `/unrelated` request | **2.3 MB** | **105 bytes** |
| Most session data held at one moment (as JSON) | **126.6 MB** | **20.6 KB** |
| `/unrelated` requests finished | 38 | 1,786 |
| Total loaded for a page that never used it | 89.1 MB | 183.8 KB |
| Highest memory seen (RSS) | 369.5 MB | 228.7 MB |
| Ended | OOM-killed (137) | still running |

Two cautions. Run 1 also had the oversized heap setting, so compare run 2 with
run 4 to isolate the session. And because it checks once a second, the real peak
in a crashing run is higher than the one it reports.

## Reading k6's output

| Number | Meaning |
|---|---|
| `app_broken` | Requests with no answer or a real error. The pod is in trouble |
| `app_turned_away` | Polite 503s from the limiter. The pod is fine |
| `app_logins` | Counts login attempts. Far more than the number of users means logins are failing or being turned away, or sessions are being lost |

The app publishes its own numbers at `/metrics`. Start with
`http_session_bytes`, `http_session_in_flight_bytes` and
`process_resident_memory_bytes`.

## Reading the code

Start at `src/main.js`, then `src/shell/app.js`, then
`src/core/session-contents.js`, where the two designs differ.

- **`src/core/`** is the *functional core*: decisions only. Same input, same
  output, nothing outside is touched. Easy to test.
- **`src/shell/`** is the *imperative shell*: HTTP, files, metrics, counters. It
  does the work and asks the core for decisions.
- **`src/main.js`** creates every part and passes it what it needs. That is all
  *dependency injection* means here.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `SESSION_SECRET` | required | Signs the session cookie |
| `SESSION_MODE` | `fat` | `fat` or `ids-only` |
| `KPI_PAYLOAD_KB` | `1200` | Size of one user's KPI data. **Set this to match your own sessions** |
| `ROUTE_WORK_MS` | `100` | How long a page takes |
| `DB_LATENCY_MS` | `20` | Pretend database delay |
| `MAX_IN_FLIGHT` | `0` | Most requests at once; `0` = no limit |
| `SESSION_METRICS` | `true` | Measure sessions (costs one extra stringify per request) |
| `SESSION_DIR` | `.sessions` | Where session files go |
| `PORT` | `8080` | Port to listen on |

## What this does not prove

Sessions are stored in files here, not SQL Server. A real driver adds its own
buffers, and a real app has its own baseline. Use this to compare designs, not to
choose a production memory limit.
