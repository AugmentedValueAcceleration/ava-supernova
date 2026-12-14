import * as https from 'node:https';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AVA_HOME } from '@ava/core';

const PLATFORM_API = 'https://avasupernova.com/api';

export { PLATFORM_API };

// A random id for this computer, made once and kept in ~/.ava/device-id. It
// lets the website count one person's rating of a recipe or course once. It
// is deliberately random (14 Dec 2026): it used to be a hash of the computer's
// name, the user name and the hardware, which is a fingerprint. Same idea as
// the IDE's id.
let _deviceId: string | null = null;
export function getDeviceId(): string {
  if (_deviceId) return _deviceId;
  const file = path.join(AVA_HOME, 'device-id');
  try {
    const saved = fs.readFileSync(file, 'utf-8').trim();
    if (/^[0-9a-f-]{36}$/i.test(saved)) return (_deviceId = saved);
  } catch { /* not made yet */ }
  _deviceId = crypto.randomUUID();
  try {
    fs.mkdirSync(AVA_HOME, { recursive: true });
    fs.writeFileSync(file, _deviceId, 'utf-8');
  } catch { /* kept for this session only */ }
  return _deviceId;
}

/** Default request timeout. Without this, a slow / unreachable platform
 *  can make Node's default socket timeout (which is long — minutes on
 *  HTTPS keep-alive idle hosts) bubble all the way up to the dashboard,
 *  showing a blank screen for 2-3 minutes on cold starts. 10s covers
 *  every healthy call we make today; callers that genuinely need more
 *  pass `timeoutMs` explicitly. */
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * This machine's IANA timezone, for surfaces that bucket by the user's day.
 *
 * Sent on every request rather than added to the handful of URLs that need it
 * today, because a header cannot be forgotten by the next caller. Servers that
 * do not read it ignore it; servers that do fall back to UTC when it is absent
 * or unrecognised, so an old client keeps working unchanged.
 *
 * An IANA name and not an offset — an offset is wrong twice a year.
 */
function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export async function apiFetch(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    timeoutMs?: number;
    /** Extra headers to attach (e.g. BYOK provider/key for the health
     *  generation passthrough). */
    extraHeaders?: Record<string, string>;
  },
): Promise<{ ok: boolean; status: number; data: unknown }> {
  return new Promise((resolve) => {
    const url = new URL(PLATFORM_API + path);
    if (url.protocol !== 'https:') { resolve({ ok: false, status: 0, data: 'HTTPS required' }); return; }
    const body = options.body ? JSON.stringify(options.body) : undefined;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let settled = false;
    const settle = (val: { ok: boolean; status: number; data: unknown }) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Ava-Platform': 'extension',
      'X-Ava-Device': getDeviceId(),
      'X-Ava-Timezone': localTimezone(),
      ...(options.extraHeaders ?? {}),
      ...(body ? { 'Content-Length': String(Buffer.byteLength(body)) } : {}),
    };

    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: options.method ?? 'GET',
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
        timeout: timeoutMs,
        headers,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk: string) => (raw += chunk));
        res.on('end', () => {
          try {
            settle({ ok: (res.statusCode ?? 0) < 400, status: res.statusCode ?? 0, data: JSON.parse(raw) });
          } catch {
            settle({ ok: (res.statusCode ?? 0) < 400, status: res.statusCode ?? 0, data: raw });
          }
        });
      },
    );

    req.on('error', (err) => settle({ ok: false, status: 0, data: err.message }));
    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
      settle({ ok: false, status: 0, data: `timeout after ${timeoutMs}ms` });
    });
    if (body) req.write(body);
    req.end();
  });
}
