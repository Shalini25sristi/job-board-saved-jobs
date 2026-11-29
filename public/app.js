(() => {
  'use strict';

  const jobList = document.getElementById('job-list');
  const savedList = document.getElementById('saved-list');
  const savedEmpty = document.getElementById('saved-empty');
  const savedCount = document.getElementById('saved-count');
  const status = document.getElementById('status');

  let jobs = [];
  let savedJobs = [];
  let statusTimer;
  const pending = new Set();

  function setStatus(message, tone = 'info') {
    clearTimeout(statusTimer);
    status.textContent = message;
    status.dataset.tone = tone;

    if (tone === 'success') {
      statusTimer = setTimeout(() => {
        status.textContent = '';
        delete status.dataset.tone;
      }, 4000);
    }
  }

  async function request(path, options = {}) {
    const response = await fetch(path, options);
    let data = {};

    try {
      data = await response.json();
    } catch {
      data = {};
    }

    if (!response.ok) {
      throw new Error(data.error || `Request failed with status ${response.status}.`);
    }

    return data;
  }

  function messageItem(message, modifier = '') {
    const item = document.createElement('li');
    item.className = `empty${modifier ? ` ${modifier}` : ''}`;
    item.textContent = message;
    return item;
  }

  function createTagList(tags) {
    const list = document.createElement('ul');
    list.className = 'tags';

    if (!Array.isArray(tags)) {
      return list;
    }

    for (const tag of tags) {
      const item = document.createElement('li');
      item.className = 'tag';
      item.textContent = tag;
      list.append(item);
    }

    return list;
  }

  function createJobCard(job, mode) {
    const item = document.createElement('li');
    item.className = 'job-card';
    item.dataset.jobId = job.id;

    const header = document.createElement('div');
    header.className = 'job-card__header';

    const heading = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = job.title || 'Untitled role';
    const company = document.createElement('p');
    company.className = 'job-card__company';
    company.textContent = job.company || '';
    heading.append(title, company);

    const salary = document.createElement('p');
    salary.className = 'job-card__salary';
    salary.textContent = job.salary || '';
    header.append(heading, salary);

    const metaParts = [job.location, job.type].filter(Boolean);
    if (job.postedAt) {
      metaParts.push(`Posted ${job.postedAt}`);
    }

    const meta = document.createElement('p');
    meta.className = 'job-card__meta';
    meta.textContent = metaParts.join(' · ');

    const description = document.createElement('p');
    description.className = 'job-card__description';
    description.textContent = job.description || '';

    const footer = document.createElement('div');
    footer.className = 'job-card__footer';

    const isSaved = savedJobs.some((savedJob) => savedJob.id === job.id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button';

    if (mode === 'saved') {
      button.textContent = 'Remove';
      button.classList.add('button--ghost');
      button.setAttribute('aria-label', `Remove ${job.title} from saved jobs`);
      button.addEventListener('click', () => removeJob(job.id, button));
    } else if (isSaved) {
      button.textContent = 'Saved';
      button.classList.add('button--saved');
      button.disabled = true;
      button.setAttribute('aria-label', `${job.title} is already saved`);
    } else {
      button.textContent = 'Save';
      button.setAttribute('aria-label', `Save ${job.title}`);
      button.addEventListener('click', () => saveJob(job.id, button));
    }

    footer.append(createTagList(job.tags), button);
    item.append(header, meta, description, footer);

    return item;
  }

  function renderJobs() {
    if (jobs.length === 0) {
      jobList.replaceChildren(messageItem('No open roles right now.'));
      return;
    }

    jobList.replaceChildren(...jobs.map((job) => createJobCard(job, 'jobs')));
  }

  function renderSaved() {
    savedCount.textContent = String(savedJobs.length);
    savedCount.setAttribute(
      'aria-label',
      `${savedJobs.length} saved job${savedJobs.length === 1 ? '' : 's'}`,
    );
    savedEmpty.hidden = savedJobs.length > 0;
    savedList.replaceChildren(...savedJobs.map((job) => createJobCard(job, 'saved')));
  }

  async function load() {
    jobList.setAttribute('aria-busy', 'true');
    jobList.replaceChildren(messageItem('Loading jobs…'));

    try {
      const [jobsData, savedData] = await Promise.all([
        request('/api/jobs'),
        request('/api/saved'),
      ]);

      jobs = Array.isArray(jobsData) ? jobsData : [];
      savedJobs = Array.isArray(savedData) ? savedData : [];
      renderJobs();
      renderSaved();
    } catch (error) {
      jobList.replaceChildren(messageItem('Could not load jobs. Please refresh the page.', 'empty--error'));
      setStatus(error.message, 'error');
    } finally {
      jobList.removeAttribute('aria-busy');
    }
  }

  async function saveJob(jobId, button) {
    if (pending.has(jobId)) {
      return;
    }

    pending.add(jobId);
    const originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = 'Saving…';

    try {
      const result = await request('/api/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId }),
      });

      if (result.job && !savedJobs.some((job) => job.id === result.job.id)) {
        savedJobs.push(result.job);
      }

      renderJobs();
      renderSaved();
      setStatus(
        result.alreadySaved
          ? 'That job is already in your saved list.'
          : `Saved “${result.job ? result.job.title : 'job'}”.`,
        'success',
      );
    } catch (error) {
      button.disabled = false;
      button.textContent = originalLabel;
      setStatus(error.message, 'error');
    } finally {
      pending.delete(jobId);
    }
  }

  async function removeJob(jobId, button) {
    if (pending.has(jobId)) {
      return;
    }

    pending.add(jobId);
    const originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = 'Removing…';

    try {
      await request(`/api/saved/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
      savedJobs = savedJobs.filter((job) => job.id !== jobId);
      renderJobs();
      renderSaved();
      setStatus('Removed from saved jobs.', 'success');
    } catch (error) {
      button.disabled = false;
      button.textContent = originalLabel;
      setStatus(error.message, 'error');
    } finally {
      pending.delete(jobId);
    }
  }

  load();
})();
