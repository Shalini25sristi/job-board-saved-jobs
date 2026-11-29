# Job Board with Saved Jobs

A small, dependency-free Node.js job board. Browse open roles, save the ones you like, and remove them from a saved list on the same page. Saved jobs persist across page reloads and server restarts.

## What I built

- A **Save** button on every job card.
- A **Saved jobs** panel beside the job list, with a live count and a **Remove** button for each saved role.
- Server-side persistence in `data/saved.json` (created automatically on the first save).
- Duplicate saves are idempotent: saving the same job twice keeps one copy.
- Clear JSON errors for invalid requests and unknown job ids, without crashing the server.
- A responsive, keyboard-accessible UI with status messages announced through an `aria-live` region.
- 19 automated tests using Node's built-in test runner.

## How to run it

Requires Node.js 20 or newer. There are no packages to install.

```bash
npm start
```

Open <http://localhost:3000>.

To use a different port:

```bash
PORT=4000 npm start
```

## How to run the tests

```bash
npm test
```

The tests start the real HTTP server on an ephemeral port and use temporary data directories, so they do not modify `data/saved.json`. Coverage includes:

- saving a job and reading it back
- duplicate saves
- unknown and invalid job ids
- malformed JSON
- removing saved jobs
- persistence across a server restart
- cleaning duplicate or stale ids from the saved file
- method handling and static file serving
- store-level concurrency (serialized writes)

## API

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| `GET` | `/api/jobs` | none | All jobs |
| `GET` | `/api/saved` | none | Saved jobs, in save order |
| `POST` | `/api/saved` | `{ "jobId": "job-1" }` | `201` when newly saved, `200` when already saved, `404` for an unknown job |
| `DELETE` | `/api/saved/:jobId` | none | `200` when removed, `404` when it was not saved |

Example:

```bash
curl -X POST http://localhost:3000/api/saved \
  -H 'Content-Type: application/json' \
  -d '{"jobId":"job-1"}'
```

## One decision and why

I store only the **saved job ids** in `data/saved.json`, not copies of the full job objects. `data/jobs.json` remains the single source of truth, so a saved entry can never show stale title, salary, or company data. When reading the saved list, the server looks each id up in `jobs.json` and silently drops ids that no longer exist. Writes are serialized through a small in-process queue and written to a temporary file before being renamed into place, which avoids partial files and lost updates when two saves happen close together.

## What I would do next

- Add user accounts or sessions so saved jobs belong to a person instead of one shared server list.
- Move saved ids into a database if the list grows or multiple server instances are used.
- Add filtering, sorting, and search to the job list.
- Make the UI optimistic: update the card immediately, then roll back if the request fails.
- Add rate limiting and request logging around the API.

## AI assistance

I used an AI coding assistant (opencode) to help draft the initial server routes, frontend rendering, styles, and tests. I then reviewed the code, tightened request validation and saved-file handling, adjusted the loading/error/success UI states, and ran and fixed the test suite until all tests passed.
