import { z } from 'zod';
import { readTelemetryBuffer, TELEMETRY_BUFFER_KEY, type StorageAccess, type TelemetrySink } from './core';
import { eventKey, type TelemetryDaily } from './schema';

const STATUS_KEY = 'conflux.telemetry.flush.v1';
const DAY_MS = 86_400_000;
const MAX_COUNT = 1000;
const MAX_TOTAL = 10000;
// firestore.rules の式評価上限内で変更されたキーを検証できる件数。
const MAX_CHANGED_KEYS = 12;
const MAX_FLUSHES = 30;
const MAX_ERRORS = 10;
const MAX_FAILURES = 3;

type Payload = Parameters<TelemetrySink['send']>[0];
type Subtraction = { row: TelemetryDaily; sent: Payload };
const statusSchema = z.record(z.iso.date(), z.object({
  counts: z.partialRecord(eventKey, z.int().nonnegative()),
  errors: z.record(z.string().regex(/^[0-9a-f]{8}$/), z.int().nonnegative()),
  flushes: z.int().nonnegative(),
  failures: z.int().nonnegative(),
}));
type DayStatus = z.infer<typeof statusSchema>[string];

export function telemetryExpiry(date: string): Date {
  return new Date(Date.parse(date) + 90 * DAY_MS);
}

function readStatus(storage: StorageAccess) {
  try {
    return statusSchema.parse(JSON.parse(storage.getItem(STATUS_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

function selectPayload(date: string, rows: TelemetryDaily[], status: DayStatus) {
  const payload: Payload = { date, counts: {}, errors: [] };
  const subtractions: Subtraction[] = [];
  let total = Object.values(status.counts).reduce((sum, count) => sum + count, 0);

  for (const row of rows) {
    const sent: Payload = { date, counts: {}, errors: [] };
    for (const key of eventKey.options) {
      const count = Math.min(row.counts[key] ?? 0, MAX_COUNT - (status.counts[key] ?? 0), MAX_TOTAL - total);
      if (count <= 0) continue;
      if (!(key in payload.counts) && Object.keys(payload.counts).length >= MAX_CHANGED_KEYS) continue;
      sent.counts[key] = count;
      payload.counts[key] = (payload.counts[key] ?? 0) + count;
      status.counts[key] = (status.counts[key] ?? 0) + count;
      total += count;
    }
    for (const { details, count } of row.errors) {
      const key = details.fingerprint;
      if (!(key in status.errors) && Object.keys(status.errors).length >= MAX_ERRORS) continue;
      const delta = Math.min(count, MAX_COUNT - (status.errors[key] ?? 0));
      if (delta <= 0) continue;
      sent.errors.push({ details, count: delta });
      const prior = payload.errors.find((entry) => entry.details.fingerprint === key);
      if (prior) prior.count += delta;
      else payload.errors.push({ details, count: delta });
      status.errors[key] = (status.errors[key] ?? 0) + delta;
    }
    subtractions.push({ row, sent });
  }
  return { payload, subtractions };
}

function subtractSent(storage: StorageAccess, subtractions: Subtraction[]) {
  const records = readTelemetryBuffer(storage);
  for (const { row, sent } of subtractions) {
    const current = records.find((entry) => entry.date === row.date && entry.appVersion === row.appVersion
      && entry.viewport === row.viewport && entry.authBucket === row.authBucket);
    if (!current) continue;
    for (const key of eventKey.options) {
      const count = (current.counts[key] ?? 0) - (sent.counts[key] ?? 0);
      if (count > 0) current.counts[key] = count;
      else delete current.counts[key];
    }
    for (const error of current.errors) {
      const prior = sent.errors.find((entry) => JSON.stringify(entry.details) === JSON.stringify(error.details));
      error.count -= prior?.count ?? 0;
    }
    current.errors = current.errors.filter(({ count }) => count > 0);
  }
  storage.setItem(TELEMETRY_BUFFER_KEY, JSON.stringify(records.filter((row) =>
    telemetryExpiry(row.date).getTime() > Date.now()
    && (Object.keys(row.counts).length > 0 || row.errors.length > 0))));
}

export async function flushTelemetry({
  storage, canSend, canAcknowledge, send,
}: {
  storage: StorageAccess;
  canSend: () => boolean;
  canAcknowledge: () => boolean;
  send: TelemetrySink['send'];
}) {
  if (!canSend()) return;
  const today = new Date().toISOString().slice(0, 10);
  const status = readStatus(storage);
  for (const date of Object.keys(status)) {
    if (telemetryExpiry(date).getTime() <= Date.now()) delete status[date];
  }

  const buffer = readTelemetryBuffer(storage);
  for (const date of new Set(buffer.map((row) => row.date))) {
    if (!canSend()) return;
    if (date > today || telemetryExpiry(date).getTime() <= Date.now()) continue;
    let previous = status[date] ?? { counts: {}, errors: {}, flushes: 0, failures: 0 };
    while (canSend() && previous.failures < MAX_FAILURES && previous.flushes < MAX_FLUSHES) {
      const next = { ...previous, counts: { ...previous.counts }, errors: { ...previous.errors } };
      const rows = readTelemetryBuffer(storage).filter((row) => row.date === date);
      const { payload, subtractions } = selectPayload(date, rows, next);
      const keyCount = Object.keys(payload.counts).length;
      if (keyCount === 0 && payload.errors.length === 0) break;
      try {
        if (!await send(payload, canSend)) return;
      } catch {
        if (canAcknowledge()) {
          status[date] = { ...previous, failures: previous.failures + 1 };
          storage.setItem(STATUS_KEY, JSON.stringify(status));
        }
        break;
      }

      previous = { ...next, failures: 0, flushes: previous.flushes + 1 };
      status[date] = previous;
      storage.setItem(STATUS_KEY, JSON.stringify(status));
      if (!canAcknowledge()) return;
      subtractSent(storage, subtractions);
      if (keyCount < MAX_CHANGED_KEYS) break;
    }
  }
}
