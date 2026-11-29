const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { JobStore } = require('../src/store');

const JOBS = [
  { id: 'job-1', title: 'Frontend Developer' },
  { id: 'job-2', title: 'Backend Developer' },
];

async function makeStore(t, { jobs = JOBS, saved } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'job-store-test-'));
  const jobsFile = path.join(dir, 'jobs.json');
  const savedFile = path.join(dir, 'saved.json');

  await fs.writeFile(jobsFile, JSON.stringify(jobs));

  if (saved !== undefined) {
    await fs.writeFile(savedFile, typeof saved === 'string' ? saved : JSON.stringify(saved));
  }

  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  return { store: new JobStore({ jobsFile, savedFile }), savedFile };
}

test('getSavedIds returns an empty list when the saved file does not exist', async (t) => {
  const { store } = await makeStore(t);
  assert.deepEqual(await store.getSavedIds(), []);
});

test('getSavedIds treats an empty saved file as an empty list', async (t) => {
  const { store } = await makeStore(t, { saved: '' });
  assert.deepEqual(await store.getSavedIds(), []);
});

test('save stores an id once and reports duplicates', async (t) => {
  const { store } = await makeStore(t);

  assert.deepEqual(await store.save('job-1'), { status: 'saved' });
  assert.deepEqual(await store.save('job-1'), { status: 'exists' });
  assert.deepEqual(await store.getSavedIds(), ['job-1']);
});

test('save rejects an unknown job without writing a saved file', async (t) => {
  const { store, savedFile } = await makeStore(t);

  assert.deepEqual(await store.save('job-999'), { status: 'unknown' });
  await assert.rejects(fs.access(savedFile), { code: 'ENOENT' });
});

test('remove deletes a saved id and reports ids that were not saved', async (t) => {
  const { store } = await makeStore(t);

  await store.save('job-1');
  await store.save('job-2');

  assert.deepEqual(await store.remove('job-1'), { status: 'removed' });
  assert.deepEqual(await store.getSavedIds(), ['job-2']);
  assert.deepEqual(await store.remove('job-1'), { status: 'notSaved' });
});

test('getSavedJobs preserves saved order and ignores unknown ids', async (t) => {
  const { store } = await makeStore(t, {
    saved: { jobIds: ['job-2', 'job-999', 'job-1'] },
  });

  const savedJobs = await store.getSavedJobs();
  assert.deepEqual(
    savedJobs.map((job) => job.id),
    ['job-2', 'job-1'],
  );
});

test('concurrent saves keep both jobs without losing a write', async (t) => {
  const { store } = await makeStore(t);

  const results = await Promise.all([
    store.save('job-1'),
    store.save('job-2'),
    store.save('job-1'),
  ]);

  assert.deepEqual(
    results.map((result) => result.status),
    ['saved', 'saved', 'exists'],
  );

  const savedIds = await store.getSavedIds();
  assert.deepEqual(savedIds, ['job-1', 'job-2']);
});
