export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

let currentLevel: LogLevel = 'info';

/**
 * Where a host keeps core's warnings and errors (1 Dec 2026). Core logged to
 * the console only, which neither app keeps — so "[agent] compression
 * FAILED: <why>" was written on every failed compression and never seen.
 */
let sink: ((level: LogLevel, message: string) => void) | null = null;

export function setLogSink(fn: ((level: LogLevel, message: string) => void) | null): void {
  sink = fn;
}

function toSink(level: LogLevel, message: string, args: unknown[]): void {
  if (!sink) return;
  try {
    const extra = args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })()));
    sink(level, [message, ...extra].join(' '));
  } catch { /* a host's log must never break core */ }
}

export function setLogLevel(level: LogLevel): void {
  currentLevel = level;
}

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVELS[level] >= LOG_LEVELS[currentLevel];
}

export const logger = {
  debug(message: string, ...args: unknown[]): void {
    if (shouldLog('debug')) console.debug(`[DEBUG] ${message}`, ...args);
  },

  info(message: string, ...args: unknown[]): void {
    if (shouldLog('info')) console.info(`[INFO] ${message}`, ...args);
  },

  warn(message: string, ...args: unknown[]): void {
    if (shouldLog('warn')) console.warn(`[WARN] ${message}`, ...args);
    toSink('warn', message, args);
  },

  error(message: string, ...args: unknown[]): void {
    if (shouldLog('error')) console.error(`[ERROR] ${message}`, ...args);
    toSink('error', message, args);
  },
};
