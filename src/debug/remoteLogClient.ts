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
const MAX_SERIALIZED_NODES = 160;
const MAX_SERIALIZED_TEXT = 6000;
const MAX_ARGUMENTS = 12;
const SENSITIVE_KEY = /pair(?:ing)?[_-]?code|password|passwd|token|authorization|credential|secret|adbkey/i;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const SIX_DIGIT_CODE = /\b\d{6}\b/g;
const SECRET_ASSIGNMENT = /((?:pair(?:ing)?[_ -]?code|password|passwd|token|authorization|credential|secret|adbkey)\s*["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|"(?:\\.|[^"\\\r\n])*\\?(?=[\r\n]|$)|'(?:\\.|[^'\\\r\n])*\\?(?=[\r\n]|$)|[^\r\n,}]+)/gi;
const BEARER_TOKEN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const BASIC_TOKEN = /\bBasic\s+[A-Za-z0-9+/=]+/gi;

type SerializationBudget = { nodes: number; text: number };

let appVersion = 'unknown';
let clientId = createClientId();
let activeSessionId: string | null = null;
let queue: RemoteLogEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushInFlight = false;
let retryCount = 0;
let retryNotBefore = 0;

function createClientId(): string {
  const part = () => Math.floor(Math.random() * 0x1_0000_0000).toString(16).padStart(8, '0');
  return `${part()}-${part()}-${part()}-${part()}`;
}

function redactText(value: string): string {
  return value
    .replace(SECRET_ASSIGNMENT, '$1[redacted]')
    .replace(BEARER_TOKEN, 'Bearer [redacted]')
    .replace(BASIC_TOKEN, 'Basic [redacted]')
    .replace(IPV4, '[redacted-ip]')
    .replace(SIX_DIGIT_CODE, '[redacted-code]');
}

function boundedText(value: string, budget: SerializationBudget, maxLength = 1024): string {
  if (budget.text <= 0) return '[text budget exceeded]';
  const sourceLength = Math.min(value.length, maxLength, budget.text);
  const clipped = value.slice(0, sourceLength);
  budget.text -= sourceLength;
  const redacted = redactText(clipped);
  return value.length > sourceLength ? `${redacted}[truncated]` : redacted;
}

function safeValue(value: unknown, seen: WeakSet<object>, depth: number, budget: SerializationBudget, key?: string): unknown {
  if (key && SENSITIVE_KEY.test(key)) return '[redacted]';
  if (budget.nodes <= 0) return '[node budget exceeded]';
  budget.nodes -= 1;
  if (typeof value === 'string') return boundedText(value, budget);
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;
  }
  if (typeof value === 'bigint') return `${boundedText(value.toString(), budget)}n`;
  if (typeof value === 'undefined') return '[undefined]';
  if (typeof value === 'function') return `[Function ${boundedText(value.name || 'anonymous', budget, 80)}]`;
  if (typeof value !== 'object') return boundedText(String(value), budget);
  if (depth >= 4) return '[max depth]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);

  if (value instanceof Error) {
    return {
      name: boundedText(value.name, budget, 100),
      message: boundedText(value.message, budget),
      ...(value.stack ? { stack: boundedText(value.stack, budget, 2048) } : {}),
    };
  }
  if (Array.isArray(value)) {
    const result: unknown[] = [];
    const limit = Math.min(value.length, 30);
    for (let index = 0; index < limit && budget.nodes > 0; index += 1) {
      result.push(safeValue(value[index], seen, depth + 1, budget));
    }
    if (value.length > limit) result.push('[items truncated]');
    return result;
  }

  const record: Record<string, unknown> = {};
  const input = value as Record<string, unknown>;
  let fieldCount = 0;
  for (const field in input) {
    if (!Object.prototype.hasOwnProperty.call(input, field)) continue;
    if (fieldCount >= 40 || budget.nodes <= 0) break;
    fieldCount += 1;
    record[field.slice(0, 80)] = safeValue(input[field], seen, depth + 1, budget, field);
  }
  if (fieldCount >= 40) record['[truncated]'] = '[additional fields omitted]';
  return record;
}

function formatArgument(value: unknown, budget: SerializationBudget): string {
  const safe = safeValue(value, new WeakSet(), 0, budget);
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
  const budget: SerializationBudget = { nodes: 100, text: 2400 };
  let fieldCount = 0;
  for (const key in fields) {
    if (!Object.prototype.hasOwnProperty.call(fields, key)) continue;
    if (fieldCount >= 20 || budget.nodes <= 0) break;
    fieldCount += 1;
    const value = safeValue(fields[key], new WeakSet(), 0, budget, key);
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

function retryDelayMs(): number {
  return Math.min(1000 * 2 ** Math.min(retryCount - 1, 6), MAX_RETRY_DELAY_MS);
}

function remainingRetryDelayMs(): number {
  return Math.max(0, retryNotBefore - Date.now());
}

function enqueue(event: RemoteLogEvent): void {
  queue.push(event);
  if (queue.length > MAX_QUEUE_EVENTS) queue.splice(0, queue.length - MAX_QUEUE_EVENTS);
  if (retryCount > 0) {
    scheduleFlush(remainingRetryDelayMs());
    return;
  }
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
  if (retryCount > 0 && remainingRetryDelayMs() > 0) {
    scheduleFlush(remainingRetryDelayMs());
    return;
  }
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
    retryNotBefore = 0;
  } catch {
    queue = [...events, ...queue];
    if (queue.length > MAX_QUEUE_EVENTS) queue.splice(0, queue.length - MAX_QUEUE_EVENTS);
    retryCount += 1;
    retryNotBefore = Date.now() + retryDelayMs();
  } finally {
    clearTimeout(timeout);
    flushInFlight = false;
  }

  if (queue.length > 0) {
    const retryDelay = retryCount === 0 ? 0 : remainingRetryDelayMs();
    scheduleFlush(retryDelay);
  }
}

function boundEvent(event: RemoteLogEvent): RemoteLogEvent {
  const bounded = { ...event, message: event.message || '[empty log]' };
  const fits = () => utf8ByteLength(JSON.stringify(bounded)) <= MAX_EVENT_BYTES;

  while (bounded.fields && Object.keys(bounded.fields).length > 0 && !fits()) {
    const lastKey = Object.keys(bounded.fields).at(-1);
    if (!lastKey) break;
    delete bounded.fields[lastKey];
    if (Object.keys(bounded.fields).length === 0) delete bounded.fields;
  }
  while (!fits() && bounded.message.length > 1) {
    const targetLength = Math.floor((bounded.message.length - 1) * 0.75);
    bounded.message = `${bounded.message.slice(0, targetLength)}…`;
  }
  if (!fits()) {
    return {
      timestamp: bounded.timestamp,
      level: bounded.level,
      source: bounded.source,
      message: '[log truncated]',
      ...(bounded.sessionId ? { sessionId: bounded.sessionId.slice(0, 64) } : {}),
    };
  }
  return bounded;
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
        message: boundedText(message, { nodes: 1, text: 3000 }, 3000) || '[empty log]',
        ...(fields ? { fields: normalizeFields(fields) } : {}),
        ...((sessionId ?? activeSessionId) ? { sessionId: (sessionId ?? activeSessionId ?? '').slice(0, 64) } : {}),
      };
      enqueue(boundEvent(event));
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
    const budget: SerializationBudget = { nodes: MAX_SERIALIZED_NODES, text: MAX_SERIALIZED_TEXT };
    return args.slice(0, MAX_ARGUMENTS).map((value) => formatArgument(value, budget)).join(' ').slice(0, MAX_SERIALIZED_TEXT);
  } catch {
    return '[failed to serialize log arguments]';
  }
}
