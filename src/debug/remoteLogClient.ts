export type RemoteLogLevel = 'debug' | 'info' | 'warn' | 'error';

type LogScalar = string | number | boolean | null;
type RemoteLogEvent = {
  timestamp: string;
  level: RemoteLogLevel;
  source: string;
  message: string;
  fields?: Record<string, LogScalar>;
  sessionId?: string;
};

type RemoteLogEnvelope = {
  schemaVersion: 1;
  clientId: string;
  appVersion: string;
  events: RemoteLogEvent[];
};

const LOG_ENDPOINT = 'http://192.168.3.167:6767/logs';
const MAX_BATCH_EVENTS = 50;
const MAX_QUEUE_EVENTS = 1000;
const MAX_EVENT_BYTES = 4 * 1024;
const FLUSH_INTERVAL_MS = 2000;
const REQUEST_TIMEOUT_MS = 5000;
const MAX_RETRY_DELAY_MS = 60_000;
const SENSITIVE_KEY = /pair(?:ing)?[_-]?code|password|passwd|token|authorization|credential|secret|adbkey/i;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const SIX_DIGIT_CODE = /\b\d{6}\b/g;
const SECRET_ASSIGNMENT = /((?:pair(?:ing)?[_ -]?code|password|passwd|token|authorization|credential|secret|adbkey)\s*["']?\s*[:=]\s*["']?)[^\s,"'}]+/gi;
const BEARER_TOKEN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;

let appVersion = 'unknown';
let clientId = createClientId();
let activeSessionId: string | null = null;
let queue: RemoteLogEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushInFlight = false;
let retryCount = 0;

function createClientId(): string {
  const part = () => Math.floor(Math.random() * 0x1_0000_0000).toString(16).padStart(8, '0');
  return `${part()}-${part()}-${part()}-${part()}`;
}

function redactText(value: string): string {
  return value
    .replace(SECRET_ASSIGNMENT, '$1[redacted]')
    .replace(BEARER_TOKEN, 'Bearer [redacted]')
    .replace(IPV4, '[redacted-ip]')
    .replace(SIX_DIGIT_CODE, '[redacted-code]');
}

function safeValue(value: unknown, seen: WeakSet<object>, depth: number, key?: string): unknown {
  if (key && SENSITIVE_KEY.test(key)) return '[redacted]';
  if (typeof value === 'string') return redactText(value).slice(0, 1024);
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;
  }
  if (typeof value === 'bigint') return `${value.toString()}n`;
  if (typeof value === 'undefined') return '[undefined]';
  if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`;
  if (typeof value !== 'object') return String(value);
  if (depth >= 4) return '[max depth]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);

  if (value instanceof Error) {
    return {
      name: redactText(value.name).slice(0, 100),
      message: redactText(value.message).slice(0, 1024),
      ...(value.stack ? { stack: redactText(value.stack).slice(0, 2048) } : {}),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => safeValue(item, seen, depth + 1));
  }

  const record: Record<string, unknown> = {};
  for (const [field, fieldValue] of Object.entries(value).slice(0, 40)) {
    record[field.slice(0, 80)] = safeValue(fieldValue, seen, depth + 1, field);
  }
  return record;
}

function formatArgument(value: unknown): string {
  const safe = safeValue(value, new WeakSet(), 0);
  if (typeof safe === 'string') return safe;
  try {
    return JSON.stringify(safe);
  } catch {
    return '[unserializable]';
  }
}

function normalizeFields(fields: Record<string, unknown> | undefined): Record<string, LogScalar> | undefined {
  if (!fields) return undefined;
  const result: Record<string, LogScalar> = {};
  for (const [key, rawValue] of Object.entries(fields).slice(0, 6)) {
    const value = safeValue(rawValue, new WeakSet(), 0, key);
    const safeKey = key.slice(0, 48);
    if (typeof value === 'string') {
      result[safeKey] = value.slice(0, 128);
    } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      result[safeKey] = value;
    } else {
      result[safeKey] = JSON.stringify(value).slice(0, 128);
    }
  }
  return result;
}

function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    bytes += codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
  }
  return bytes;
}

function scheduleFlush(delay = FLUSH_INTERVAL_MS): void {
  if (flushTimer || queue.length === 0) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flush();
  }, delay);
}

function enqueue(event: RemoteLogEvent): void {
  queue.push(event);
  if (queue.length > MAX_QUEUE_EVENTS) queue.splice(0, queue.length - MAX_QUEUE_EVENTS);
  if (queue.length >= MAX_BATCH_EVENTS) {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
    void flush();
  } else {
    scheduleFlush();
  }
}

async function flush(): Promise<void> {
  if (flushInFlight || queue.length === 0) return;
  flushInFlight = true;
  const events = queue.splice(0, MAX_BATCH_EVENTS);
  const envelope: RemoteLogEnvelope = { schemaVersion: 1, clientId, appVersion, events };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(LOG_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(envelope),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    retryCount = 0;
  } catch {
    queue = [...events, ...queue];
    if (queue.length > MAX_QUEUE_EVENTS) queue.splice(0, queue.length - MAX_QUEUE_EVENTS);
    retryCount += 1;
  } finally {
    clearTimeout(timeout);
    flushInFlight = false;
  }

  if (queue.length > 0) {
    const retryDelay = retryCount === 0 ? 0 : Math.min(1000 * 2 ** Math.min(retryCount - 1, 6), MAX_RETRY_DELAY_MS);
    scheduleFlush(retryDelay);
  }
}

export const RemoteLogClient = {
  configure(version: string): void {
    appVersion = redactText(version).slice(0, 64) || 'unknown';
  },

  log(level: RemoteLogLevel, source: string, message: string, fields?: Record<string, unknown>, sessionId?: string | null): void {
    try {
      const event: RemoteLogEvent = {
        timestamp: new Date().toISOString(),
        level,
        source: source.replace(/[^a-zA-Z0-9_.-]/g, '-').slice(0, 64) || 'app',
        message: redactText(message).slice(0, 3000) || '[empty log]',
        ...(fields ? { fields: normalizeFields(fields) } : {}),
        ...((sessionId ?? activeSessionId) ? { sessionId: sessionId ?? activeSessionId ?? undefined } : {}),
      };
      while (utf8ByteLength(JSON.stringify(event)) > MAX_EVENT_BYTES && event.message.length > 0) {
        event.message = event.message.slice(0, Math.max(0, Math.floor(event.message.length * 0.8)));
      }
      enqueue(event);
    } catch {
      // Diagnostics must never affect connection or video behavior.
    }
  },

  setSessionId(sessionId: string | null): void {
    activeSessionId = sessionId;
  },

  flush(): Promise<void> {
    return flush();
  },
};

export function serializeLogArguments(args: unknown[]): string {
  try {
    return args.map(formatArgument).join(' ').slice(0, 6000);
  } catch {
    return '[failed to serialize log arguments]';
  }
}
