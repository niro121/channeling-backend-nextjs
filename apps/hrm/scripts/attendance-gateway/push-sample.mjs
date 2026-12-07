/**
 * Vendor-agnostic attendance push gateway sample.
 *
 * Maps a neutral "vendor event" → HRM punch ingest DTO and POSTs to
 * POST /api/attendance/punches with retries.
 *
 * Prerequisites:
 *   1. HRM running (default http://localhost:3001)
 *   2. ATTENDANCE_DEVICE_API_KEY in apps/hrm/.env
 *   3. Device registered in HRM (DEV-LOCAL auto-seeds on ingest; or set GATEWAY_DEVICE_CODE)
 *
 * Usage (from apps/hrm):
 *   npm run gateway:attendance-sample
 *   node scripts/attendance-gateway/push-sample.mjs
 *   node scripts/attendance-gateway/push-sample.mjs --rfid YOUR-STAFF-RFID
 *   node scripts/attendance-gateway/push-sample.mjs --duplicate   # re-post same externalPunchId
 *
 * Production: replace simulateVendorEvent() / the CLI entry with your SDK / ADMS listener.
 * See docs/ATTENDANCE_DEVICE_GATEWAY.md
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(__dirname, '../..');

function loadDotEnvFile(filePath) {
  if (!existsSync(filePath)) return;
  const text = readFileSync(filePath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadDotEnvFile(resolve(appRoot, '.env'));
loadDotEnvFile(resolve(appRoot, '.env.local'));

const baseUrl = (
  process.env.ATTENDANCE_BASE_URL ||
  process.env.HRM_BASE_URL ||
  'http://localhost:3001'
).replace(/\/$/, '');
const apiKey = process.env.ATTENDANCE_DEVICE_API_KEY?.trim();
const deviceCode = (
  process.env.GATEWAY_DEVICE_CODE ||
  process.env.ATTENDANCE_GATEWAY_DEVICE_CODE ||
  'DEV-LOCAL'
).trim();
const defaultRfid = (
  process.env.ATTENDANCE_SMOKE_RFID ||
  process.env.GATEWAY_RFID ||
  'SMOKE-RFID-001'
).trim();

const MAX_ATTEMPTS = 4;
const BASE_DELAY_MS = 400;

function parseArgs(argv) {
  const out = { rfid: defaultRfid, duplicate: false, externalPunchId: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--rfid' && argv[i + 1]) {
      out.rfid = argv[++i];
    } else if (arg === '--device' && argv[i + 1]) {
      out.deviceCode = argv[++i];
    } else if (arg === '--external-id' && argv[i + 1]) {
      out.externalPunchId = argv[++i];
    } else if (arg === '--duplicate') {
      out.duplicate = true;
    } else if (arg === '--help' || arg === '-h') {
      out.help = true;
    }
  }
  return out;
}

/**
 * Neutral shape your real adapter should produce from the vendor SDK.
 * Field names here are inventable — only the mapped DTO matters to HRM.
 */
function simulateVendorEvent({ deviceCode: code, rfid, externalPunchId }) {
  const now = new Date();
  return {
    terminalCode: code,
    eventId: externalPunchId,
    cardOrUserId: rfid,
    eventTime: now.toISOString(),
    inOutFlag: null,
    vendorMeta: {
      simulated: true,
      terminalSn: `SIM-${code}`,
      receivedAt: now.toISOString()
    }
  };
}

/**
 * Map vendor event → HRM ingest DTO.
 * Swap the property reads when wiring a real SDK.
 */
export function fromVendorEvent(vendorEvent) {
  const direction =
    vendorEvent.inOutFlag === 0 || vendorEvent.inOutFlag === 'in'
      ? 'in'
      : vendorEvent.inOutFlag === 1 || vendorEvent.inOutFlag === 'out'
        ? 'out'
        : 'unknown';

  return {
    deviceCode: String(vendorEvent.terminalCode || '').trim(),
    externalPunchId: String(vendorEvent.eventId || '').trim(),
    rfid: String(vendorEvent.cardOrUserId || '').trim(),
    punchedAt: vendorEvent.eventTime,
    direction,
    source: 'device',
    rawPayload: vendorEvent
  };
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

async function postPunchOnce(dto) {
  const res = await fetch(`${baseUrl}/api/attendance/punches`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Attendance-Api-Key': apiKey
    },
    body: JSON.stringify(dto)
  });

  let json = {};
  try {
    json = await res.json();
  } catch {
    json = { error: 'Non-JSON response' };
  }

  return { status: res.status, json };
}

/**
 * POST with retry on network / 5xx / 429. Do not retry 401 / 400 / duplicate success.
 */
export async function pushPunch(dto) {
  let last;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      last = await postPunchOnce(dto);
      const { status, json } = last;

      if (status === 401 || status === 503) {
        return { ok: false, retryable: false, status, json, attempts: attempt };
      }
      if (status === 429) {
        if (attempt < MAX_ATTEMPTS) {
          const retryAfterSec = Number(json?.retryAfterSec) || attempt;
          await sleep(Math.max(BASE_DELAY_MS, retryAfterSec * 1000));
          continue;
        }
        return { ok: false, retryable: true, status, json, attempts: attempt };
      }
      if (status >= 400 && status < 500) {
        return { ok: false, retryable: false, status, json, attempts: attempt };
      }
      if (status >= 500) {
        if (attempt < MAX_ATTEMPTS) {
          await sleep(BASE_DELAY_MS * attempt);
          continue;
        }
        return { ok: false, retryable: true, status, json, attempts: attempt };
      }

      return {
        ok: Boolean(json?.success),
        duplicate: Boolean(json?.duplicate),
        status,
        json,
        attempts: attempt
      };
    } catch (err) {
      last = { status: 0, json: { error: err?.message || String(err) } };
      if (attempt < MAX_ATTEMPTS) {
        await sleep(BASE_DELAY_MS * attempt);
        continue;
      }
      return {
        ok: false,
        retryable: true,
        status: 0,
        json: last.json,
        attempts: attempt
      };
    }
  }
  return { ok: false, status: last?.status ?? 0, json: last?.json, attempts: MAX_ATTEMPTS };
}

function printHelp() {
  console.log(`Attendance push gateway sample

Env:
  ATTENDANCE_DEVICE_API_KEY   required
  ATTENDANCE_BASE_URL         default http://localhost:3001
  GATEWAY_DEVICE_CODE         default DEV-LOCAL
  ATTENDANCE_SMOKE_RFID       default RFID used when --rfid omitted

Flags:
  --rfid <id>           staff fingerPrintRfid / card id
  --device <code>       override deviceCode
  --external-id <id>    fixed externalPunchId (for replay tests)
  --duplicate           post twice with the same externalPunchId
  --help
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    process.exit(0);
  }

  if (!apiKey) {
    console.error(
      'ATTENDANCE_DEVICE_API_KEY is missing. Set it in apps/hrm/.env or the shell.'
    );
    process.exit(1);
  }

  const code = (args.deviceCode || deviceCode).trim();
  const externalPunchId =
    args.externalPunchId ||
    `${code}-${new Date().toISOString().replace(/[:.]/g, '')}-${randomUUID().slice(0, 8)}`;

  const vendorEvent = simulateVendorEvent({
    deviceCode: code,
    rfid: args.rfid,
    externalPunchId
  });
  const dto = fromVendorEvent(vendorEvent);

  console.log('HRM:', `${baseUrl}/api/attendance/punches`);
  console.log('DTO:', JSON.stringify(dto, null, 2));

  const first = await pushPunch(dto);
  console.log(
    `Result #1 (attempts=${first.attempts}):`,
    JSON.stringify({ status: first.status, ...first.json }, null, 2)
  );

  if (!first.ok) {
    process.exit(1);
  }

  if (args.duplicate) {
    const second = await pushPunch(dto);
    console.log(
      `Result #2 duplicate probe (attempts=${second.attempts}):`,
      JSON.stringify({ status: second.status, ...second.json }, null, 2)
    );
    if (!second.ok || !second.duplicate) {
      console.error('Expected duplicate: true on second post');
      process.exit(1);
    }
  }

  console.log('Gateway sample OK');
}

const isDirectRun =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
