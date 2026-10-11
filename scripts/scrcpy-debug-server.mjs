import { createServer } from 'node:http';
import { appendFile, mkdir, readdir, stat, unlink } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import path from 'node:path';

const HOST = '192.168.3.167';
const PORT = 6767;
const MAX_BODY_BYTES = 256 * 1024;
const MAX_EVENTS = 50;
const MAX_EVENT_BYTES = 4 * 1024;
const RETENTION_DAYS = 7;
const RETENTION_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const LOG_DIRECTORY = path.resolve(process.cwd(), 'debug-logs');
const LEVELS = new Set(['debug', 'info', 'warn', 'error']);

function hasBoundAddress() {
  return Object.values(networkInterfaces()).flat().some((network) => network?.address === HOST);
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('Payload exceeds 256 KiB');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Request body must be valid JSON');
    error.statusCode = 400;
    throw error;
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateFieldMap(fields) {
  if (fields === undefined) return undefined;
  if (!isPlainObject(fields) || Object.keys(fields).length > 40) return null;
  for (const [key, value] of Object.entries(fields)) {
    if (!/^[a-zA-Z0-9_.-]{1,80}$/.test(key)) return null;
    if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) return null;
    if (typeof value === 'string' && value.length > 1024) return null;
    if (typeof value === 'number' && !Number.isFinite(value)) return null;
  }
  return fields;
}

function normalizeEvent(event) {
  if (!isPlainObject(event)) return null;
  const { timestamp, level, source, message, fields, sessionId } = event;
  if (typeof timestamp !== 'string' || timestamp.length > 40 || Number.isNaN(Date.parse(timestamp))) return null;
  if (!LEVELS.has(level)) return null;
  if (typeof source !== 'string' || !/^[a-zA-Z0-9_.-]{1,64}$/.test(source)) return null;
  if (typeof message !== 'string' || message.length < 1 || message.length > MAX_EVENT_BYTES) return null;
  if (sessionId !== undefined && (typeof sessionId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(sessionId))) return null;
  const normalizedFields = validateFieldMap(fields);
  if (normalizedFields === null) return null;

  const normalized = {
    timestamp,
    level,
    source,
    message,
    ...(normalizedFields === undefined ? {} : { fields: normalizedFields }),
    ...(sessionId === undefined ? {} : { sessionId }),
  };
  if (Buffer.byteLength(JSON.stringify(normalized), 'utf8') > MAX_EVENT_BYTES) return null;
  return normalized;
}

function validateBatch(batch) {
  if (!isPlainObject(batch) || batch.schemaVersion !== 1) return null;
  if (typeof batch.clientId !== 'string' || !/^[a-zA-Z0-9-]{8,64}$/.test(batch.clientId)) return null;
  if (typeof batch.appVersion !== 'string' || batch.appVersion.length < 1 || batch.appVersion.length > 64) return null;
  if (!Array.isArray(batch.events) || batch.events.length < 1 || batch.events.length > MAX_EVENTS) return null;
  const events = batch.events.map(normalizeEvent);
  if (events.some((event) => event === null)) return null;
  return { clientId: batch.clientId, appVersion: batch.appVersion, events };
}

async function pruneOldFiles() {
  const threshold = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const files = await readdir(LOG_DIRECTORY, { withFileTypes: true });
  await Promise.all(files.filter((file) => file.isFile() && /^\d{4}-\d{2}-\d{2}\.ndjson$/.test(file.name)).map(async (file) => {
    const fullPath = path.join(LOG_DIRECTORY, file.name);
    if ((await stat(fullPath)).mtimeMs < threshold) await unlink(fullPath);
  }));
}

async function handleLogs(request, response) {
  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    sendJson(response, error.statusCode ?? 400, { error: error.message });
    return;
  }

  const batch = validateBatch(body);
  if (!batch) {
    sendJson(response, 400, { error: 'Invalid log batch schema' });
    return;
  }

  const receivedAt = new Date().toISOString();
  const day = receivedAt.slice(0, 10);
  const lines = batch.events.map((event) => JSON.stringify({ ...event, receivedAt, clientId: batch.clientId, appVersion: batch.appVersion }));
  try {
    await appendFile(path.join(LOG_DIRECTORY, `${day}.ndjson`), `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch (error) {
    console.error(`[scrcpy-debug] append failed: ${error.message}`);
    sendJson(response, 500, { error: 'Could not save log batch' });
    return;
  }
  console.log(`[scrcpy-debug] stored ${batch.events.length} events from ${batch.clientId} (${batch.appVersion})`);
  sendJson(response, 202, { accepted: batch.events.length });
}

async function start() {
  if (!hasBoundAddress()) {
    console.error(`[scrcpy-debug] ${HOST} is not assigned to a local network interface; refusing to bind elsewhere`);
    process.exitCode = 1;
    return;
  }

  await mkdir(LOG_DIRECTORY, { recursive: true, mode: 0o700 });
  await pruneOldFiles();
  const retentionTimer = setInterval(() => {
    void pruneOldFiles().catch((error) => {
      console.error(`[scrcpy-debug] retention cleanup failed: ${error.message}`);
    });
  }, RETENTION_SWEEP_INTERVAL_MS);
  retentionTimer.unref();
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/health') {
      sendJson(response, 200, { status: 'ok' });
    } else if (request.method === 'POST' && request.url === '/logs') {
      void handleLogs(request, response).catch((error) => {
        console.error(`[scrcpy-debug] request failed: ${error.message}`);
        if (!response.headersSent) sendJson(response, 500, { error: 'Could not process log batch' });
        else response.destroy();
      });
    } else {
      sendJson(response, 404, { error: 'Not found' });
    }
  });

  server.on('error', (error) => {
    if (error.code === 'EADDRNOTAVAIL') {
      console.error(`[scrcpy-debug] cannot bind ${HOST}:${PORT}; the IP is no longer assigned`);
    } else if (error.code === 'EADDRINUSE') {
      console.error(`[scrcpy-debug] ${HOST}:${PORT} is already in use`);
    } else {
      console.error(`[scrcpy-debug] server error: ${error.message}`);
    }
    process.exitCode = 1;
  });

  server.listen(PORT, HOST, () => {
    console.log(`[scrcpy-debug] listening at http://${HOST}:${PORT}`);
    console.log(`[scrcpy-debug] appending to ${LOG_DIRECTORY}/YYYY-MM-DD.ndjson`);
  });

  const close = () => server.close(() => process.exit(0));
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}

await start();
