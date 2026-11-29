const fs = require('node:fs/promises');
const path = require('node:path');

class JobStore {
  constructor({ jobsFile, savedFile }) {
    if (!jobsFile || !savedFile) {
      throw new Error('JobStore requires jobsFile and savedFile');
    }

    this.jobsFile = jobsFile;
    this.savedFile = savedFile;
    this.writeQueue = Promise.resolve();
  }

  async getJobs() {
    const raw = await fs.readFile(this.jobsFile, 'utf8');
    const jobs = JSON.parse(raw);

    if (!Array.isArray(jobs)) {
      throw new Error('Jobs data must be an array');
    }

    return jobs;
  }

  async getSavedIds() {
    let raw;

    try {
      raw = await fs.readFile(this.savedFile, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') {
        return [];
      }

      throw error;
    }

    if (raw.trim() === '') {
      return [];
    }

    const data = JSON.parse(raw);
    const ids = Array.isArray(data) ? data : data && data.jobIds;

    if (!Array.isArray(ids)) {
      return [];
    }

    const validIds = ids.filter((id) => typeof id === 'string' && id.length > 0);
    return [...new Set(validIds)];
  }

  async getSavedJobs() {
    const [jobs, savedIds] = await Promise.all([this.getJobs(), this.getSavedIds()]);
    const jobsById = new Map(jobs.map((job) => [job.id, job]));

    return savedIds.map((id) => jobsById.get(id)).filter(Boolean);
  }

  async save(jobId) {
    return this.#withWriteLock(async () => {
      const jobs = await this.getJobs();

      if (!jobs.some((job) => job.id === jobId)) {
        return { status: 'unknown' };
      }

      const savedIds = await this.getSavedIds();

      if (savedIds.includes(jobId)) {
        return { status: 'exists' };
      }

      savedIds.push(jobId);
      await this.#writeSavedIds(savedIds);
      return { status: 'saved' };
    });
  }

  async remove(jobId) {
    return this.#withWriteLock(async () => {
      const savedIds = await this.getSavedIds();
      const remainingIds = savedIds.filter((id) => id !== jobId);

      if (remainingIds.length === savedIds.length) {
        return { status: 'notSaved' };
      }

      await this.#writeSavedIds(remainingIds);
      return { status: 'removed' };
    });
  }

  #withWriteLock(task) {
    const result = this.writeQueue.then(task, task);
    this.writeQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async #writeSavedIds(ids) {
    await fs.mkdir(path.dirname(this.savedFile), { recursive: true });

    const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const temporaryFile = `${this.savedFile}.${suffix}.tmp`;
    const contents = `${JSON.stringify({ jobIds: ids }, null, 2)}\n`;

    await fs.writeFile(temporaryFile, contents);
    await fs.rename(temporaryFile, this.savedFile);
  }
}

module.exports = { JobStore };
