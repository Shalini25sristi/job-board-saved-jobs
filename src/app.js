const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { JobStore } = require('./store');

const DEFAULT_PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BODY_BYTES = 10_000;

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function createApp({ jobsFile, savedFile, publicDir = DEFAULT_PUBLIC_DIR } = {}) {
  const store = new JobStore({ jobsFile, savedFile });

  return http.createServer((request, response) => {
    handleRequest(request, response, store, publicDir).catch((error) => {
      console.error(error);

      if (!response.headersSent) {
        sendJson(response, 500, { error: 'Internal server error' });
      } else {
        response.end();
      }
    });
  });
}

async function handleRequest(request, response, store, publicDir) {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  const { pathname } = url;

  if (pathname === '/api/jobs') {
    if (request.method !== 'GET') {
      return methodNotAllowed(response, ['GET']);
    }

    return sendJson(response, 200, await store.getJobs());
  }

  if (pathname === '/api/saved') {
    if (request.method === 'GET') {
      return sendJson(response, 200, await store.getSavedJobs());
    }

    if (request.method === 'POST') {
      return handleSave(request, response, store);
    }

    return methodNotAllowed(response, ['GET', 'POST']);
  }

  const savedJobMatch = pathname.match(/^\/api\/saved\/([^/]+)$/);

  if (savedJobMatch) {
    if (request.method !== 'DELETE') {
      return methodNotAllowed(response, ['DELETE']);
    }

    return handleRemove(response, store, savedJobMatch[1]);
  }

  if (pathname.startsWith('/api/')) {
    return sendJson(response, 404, { error: 'API route not found' });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return methodNotAllowed(response, ['GET', 'HEAD']);
  }

  return serveStatic(request, response, pathname, publicDir);
}

async function handleSave(request, response, store) {
  let body;

  try {
    body = await readJsonBody(request);
  } catch (error) {
    return sendJson(response, error.statusCode || 400, { error: error.message });
  }

  const jobId = body && body.jobId;

  if (typeof jobId !== 'string' || jobId.trim() === '') {
    return sendJson(response, 400, { error: 'A non-empty "jobId" string is required.' });
  }

  const trimmedJobId = jobId.trim();
  const result = await store.save(trimmedJobId);

  if (result.status === 'unknown') {
    return sendJson(response, 404, { error: `Job "${trimmedJobId}" does not exist.` });
  }

  const savedJobs = await store.getSavedJobs();

  return sendJson(response, result.status === 'saved' ? 201 : 200, {
    saved: true,
    alreadySaved: result.status === 'exists',
    job: savedJobs.find((job) => job.id === trimmedJobId) || null,
  });
}

async function handleRemove(response, store, encodedJobId) {
  let jobId;

  try {
    jobId = decodeURIComponent(encodedJobId);
  } catch {
    return sendJson(response, 400, { error: 'Invalid job id.' });
  }

  const result = await store.remove(jobId);

  if (result.status === 'notSaved') {
    return sendJson(response, 404, { error: `Job "${jobId}" is not in the saved list.` });
  }

  return sendJson(response, 200, { removed: true, jobId });
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;

    if (size > MAX_BODY_BYTES) {
      const error = new Error('Request body is too large.');
      error.statusCode = 413;
      throw error;
    }

    chunks.push(chunk);
  }

  const rawBody = Buffer.concat(chunks).toString('utf8');

  if (rawBody.trim() === '') {
    return {};
  }

  try {
    return JSON.parse(rawBody);
  } catch {
    const error = new Error('Request body must be valid JSON.');
    error.statusCode = 400;
    throw error;
  }
}

async function serveStatic(request, response, pathname, publicDir) {
  const relativePath = pathname === '/' ? 'index.html' : pathname.slice(1);
  const publicRoot = path.resolve(publicDir);
  let decodedPath;

  try {
    decodedPath = decodeURIComponent(relativePath);
  } catch {
    return sendText(response, 400, 'Bad request');
  }

  const filePath = path.resolve(publicRoot, decodedPath);

  if (filePath !== publicRoot && !filePath.startsWith(`${publicRoot}${path.sep}`)) {
    return sendText(response, 404, 'Not found');
  }

  try {
    const contents = await fs.readFile(filePath);
    const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';

    response.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': contents.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });

    return response.end(request.method === 'HEAD' ? undefined : contents);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') {
      return sendText(response, 404, 'Not found');
    }

    throw error;
  }
}

function sendJson(response, statusCode, data) {
  const body = JSON.stringify(data);

  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });

  response.end(body);
}

function sendText(response, statusCode, message) {
  response.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(message),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });

  response.end(message);
}

function methodNotAllowed(response, allowedMethods) {
  response.setHeader('Allow', allowedMethods.join(', '));
  return sendJson(response, 405, { error: 'Method not allowed' });
}

module.exports = { createApp };
