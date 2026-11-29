const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');

const JOBS = [
  {
    id: 'job-1',
    title: 'Frontend Developer',
    company: 'Northwind Labs',
    location: 'Remote',
    type: 'Full-time',
    salary: '$70,000 - $90,000',
    description: 'Build accessible, responsive interfaces.',
    tags: ['JavaScript', 'CSS'],
    postedAt: '2026-11-20',
  },
  {
    id: 'job-2',
    title: 'Backend Developer',
    company: 'Blue Harbor',
    location: 'Bengaluru (Hybrid)',
    type: 'Full-time',
    salary: '₹12 - ₹18 LPA',
    description: 'Design and maintain Node.js services.',
    tags: ['Node.js', 'REST'],
    postedAt: '2026-11-18',
  },
];

async function makeDataDir(t, { jobs = JOBS, saved } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'job-board-test-'));
  const jobsFile = path.join(dir, 'jobs.json');
  const savedFile = path.join(dir, 'saved.json');

  await fs.writeFile(jobsFile, JSON.stringify(jobs, null, 2));

  if (saved !== undefined) {
    await fs.writeFile(savedFile, JSON.stringify(saved, null, 2));
  }

  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  return { dir, jobsFile, savedFile };
}

async function startServer(t, { jobsFile, savedFile }) {
  const app = createApp({ jobsFile, savedFile });

  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));

  t.after(
    () =>
      new Promise((resolve) => {
        if (!app.listening) {
          resolve();
          return;
        }

        app.close(resolve);
      }),
  );

  const { port } = app.address();
  return { app, baseUrl: `http://127.0.0.1:${port}` };
}

async function setup(t, options) {
  const files = await makeDataDir(t, options);
  const server = await startServer(t, files);
  return { ...files, ...server };
}

async function readJson(response) {
  assert.match(response.headers.get('content-type') || '', /application\/json/);
  return response.json();
}

function saveRequest(baseUrl, body, rawBody) {
  return fetch(`${baseUrl}/api/saved`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: rawBody === undefined ? JSON.stringify(body) : rawBody,
  });
}

test('GET /api/jobs returns the job list', async (t) => {
  const { baseUrl } = await setup(t);

  const response = await fetch(`${baseUrl}/api/jobs`);
  assert.equal(response.status, 200);

  const jobs = await readJson(response);
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].id, 'job-1');
  assert.equal(jobs[1].title, 'Backend Developer');
});

test('POST /api/saved saves a job and GET /api/saved returns it', async (t) => {
  const { baseUrl, savedFile } = await setup(t);

  const saveResponse = await saveRequest(baseUrl, { jobId: 'job-1' });
  assert.equal(saveResponse.status, 201);

  const saveBody = await readJson(saveResponse);
  assert.equal(saveBody.saved, true);
  assert.equal(saveBody.alreadySaved, false);
  assert.equal(saveBody.job.id, 'job-1');
  assert.equal(saveBody.job.title, 'Frontend Developer');

  const savedResponse = await fetch(`${baseUrl}/api/saved`);
  assert.equal(savedResponse.status, 200);

  const savedJobs = await readJson(savedResponse);
  assert.deepEqual(
    savedJobs.map((job) => job.id),
    ['job-1'],
  );

  const stored = JSON.parse(await fs.readFile(savedFile, 'utf8'));
  assert.deepEqual(stored, { jobIds: ['job-1'] });
});

test('saving the same job twice keeps one copy', async (t) => {
  const { baseUrl, savedFile } = await setup(t);

  const first = await saveRequest(baseUrl, { jobId: 'job-1' });
  assert.equal(first.status, 201);

  const second = await saveRequest(baseUrl, { jobId: 'job-1' });
  assert.equal(second.status, 200);

  const secondBody = await readJson(second);
  assert.equal(secondBody.saved, true);
  assert.equal(secondBody.alreadySaved, true);

  const savedJobs = await readJson(await fetch(`${baseUrl}/api/saved`));
  assert.equal(savedJobs.length, 1);

  const stored = JSON.parse(await fs.readFile(savedFile, 'utf8'));
  assert.deepEqual(stored.jobIds, ['job-1']);
});

test('saving an unknown job returns a clear 404 and does not crash the server', async (t) => {
  const { baseUrl } = await setup(t);

  const response = await saveRequest(baseUrl, { jobId: 'job-999' });
  assert.equal(response.status, 404);

  const body = await readJson(response);
  assert.match(body.error, /job-999/);
  assert.match(body.error, /does not exist/i);

  const jobsResponse = await fetch(`${baseUrl}/api/jobs`);
  assert.equal(jobsResponse.status, 200);

  const savedJobs = await readJson(await fetch(`${baseUrl}/api/saved`));
  assert.deepEqual(savedJobs, []);
});

test('POST /api/saved rejects missing, empty, and non-string job ids', async (t) => {
  const { baseUrl } = await setup(t);
  const invalidBodies = [{}, { jobId: '   ' }, { jobId: 42 }, { jobId: null }];

  for (const body of invalidBodies) {
    const response = await saveRequest(baseUrl, body);
    assert.equal(response.status, 400);

    const data = await readJson(response);
    assert.match(data.error, /jobId/i);
  }
});

test('POST /api/saved rejects malformed JSON', async (t) => {
  const { baseUrl } = await setup(t);

  const response = await saveRequest(baseUrl, null, '{"jobId":');
  assert.equal(response.status, 400);

  const body = await readJson(response);
  assert.match(body.error, /valid JSON/i);
});

test('DELETE /api/saved/:jobId removes a saved job', async (t) => {
  const { baseUrl } = await setup(t);

  await saveRequest(baseUrl, { jobId: 'job-1' });
  await saveRequest(baseUrl, { jobId: 'job-2' });

  const removeResponse = await fetch(`${baseUrl}/api/saved/job-1`, { method: 'DELETE' });
  assert.equal(removeResponse.status, 200);

  const removeBody = await readJson(removeResponse);
  assert.equal(removeBody.removed, true);
  assert.equal(removeBody.jobId, 'job-1');

  const savedJobs = await readJson(await fetch(`${baseUrl}/api/saved`));
  assert.deepEqual(
    savedJobs.map((job) => job.id),
    ['job-2'],
  );
});

test('DELETE /api/saved/:jobId returns 404 when the job is not saved', async (t) => {
  const { baseUrl } = await setup(t);

  const response = await fetch(`${baseUrl}/api/saved/job-1`, { method: 'DELETE' });
  assert.equal(response.status, 404);

  const body = await readJson(response);
  assert.match(body.error, /not in the saved list/i);
});

test('saved jobs survive a server restart', async (t) => {
  const files = await makeDataDir(t);
  const first = await startServer(t, files);

  const saveResponse = await saveRequest(first.baseUrl, { jobId: 'job-2' });
  assert.equal(saveResponse.status, 201);

  await new Promise((resolve) => first.app.close(resolve));

  const second = await startServer(t, files);
  const savedJobs = await readJson(await fetch(`${second.baseUrl}/api/saved`));

  assert.deepEqual(
    savedJobs.map((job) => job.id),
    ['job-2'],
  );
});

test('GET /api/saved ignores duplicate and unknown ids in the saved file', async (t) => {
  const { baseUrl } = await setup(t, {
    saved: { jobIds: ['job-2', 'job-2', 'job-999', 'job-1'] },
  });

  const savedJobs = await readJson(await fetch(`${baseUrl}/api/saved`));
  assert.deepEqual(
    savedJobs.map((job) => job.id),
    ['job-2', 'job-1'],
  );
});

test('unsupported methods return 405 with an Allow header', async (t) => {
  const { baseUrl } = await setup(t);

  const response = await fetch(`${baseUrl}/api/saved`, { method: 'PUT' });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, POST');
});

test('serves the job board page and its frontend script', async (t) => {
  const { baseUrl } = await setup(t);

  const pageResponse = await fetch(`${baseUrl}/`);
  assert.equal(pageResponse.status, 200);
  assert.match(pageResponse.headers.get('content-type') || '', /text\/html/);

  const html = await pageResponse.text();
  assert.match(html, /id="saved-jobs"/);
  assert.match(html, /src="\/app\.js"/);

  const scriptResponse = await fetch(`${baseUrl}/app.js`);
  assert.equal(scriptResponse.status, 200);
  assert.match(scriptResponse.headers.get('content-type') || '', /javascript/);
});
