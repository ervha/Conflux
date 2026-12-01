import { z } from 'zod';
import { loadLocalTelemetryEnabled } from '@/data/localUserPreferences';
import { describeError } from './errors';
import {
  dailyRecord, dimensions, errorArea, eventKey, pageKey,
  type TelemetryDaily, type TelemetryDimensions, type TelemetryEvent,
} from './schema';
import pkg from '../../package.json';

export const TELEMETRY_BUFFER_KEY = 'conflux.telemetry.daily.v1';

export interface TelemetrySink {
  send(record: Pick<TelemetryDaily, 'date' | 'counts' | 'errors'>, canSend?: () => boolean): Promise<boolean>;
}

export const noopTelemetrySink: TelemetrySink = {
  async send() { return false; },
};

export type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface TelemetryEnvironment {
  readonly preview: boolean;
  readonly ownerPreview: boolean;
  readonly practiceBoard: boolean;
  readonly dev: boolean;
  readonly webdriver: boolean;
}

interface TelemetryDependencies {
  readonly storage: StorageAccess;
  readonly now: () => Date;
  readonly isEnabled?: () => boolean;
  readonly environment: () => TelemetryEnvironment;
  readonly dimensions: () => TelemetryDimensions;
  readonly onRecord?: () => void;
  readonly findChunk: Parameters<typeof describeError>[0]['findChunk'];
}

const dailyBuffer = z.array(dailyRecord);

export function readTelemetryBuffer(storage: StorageAccess): TelemetryDaily[] {
  const stored = storage.getItem(TELEMETRY_BUFFER_KEY);
  if (!stored) return [];
  try {
    return dailyBuffer.safeParse(JSON.parse(stored)).data ?? [];
  } catch {
    return [];
  }
}

export function createTelemetry({
  storage, now, environment, dimensions: getDimensions, findChunk, onRecord,
  isEnabled = () => loadLocalTelemetryEnabled(storage),
}: TelemetryDependencies) {
  function discardIfDisabled() {
    if (isEnabled()) return false;
    storage.removeItem(TELEMETRY_BUFFER_KEY);
    return true;
  }

  function update(increment: (record: TelemetryDaily) => void) {
    try {
      if (discardIfDisabled() || Object.values(environment()).some(Boolean)) return;
      const date = now().toISOString().slice(0, 10);
      const { viewport, authBucket } = dimensions.parse(getDimensions());
      const records = readTelemetryBuffer(storage);
      let record = records.find((row) => row.date === date && row.appVersion === pkg.version
        && row.viewport === viewport && row.authBucket === authBucket);
      if (!record) {
        record = { schemaVersion: 1, date, appVersion: pkg.version, viewport, authBucket, counts: {}, errors: [] };
        records.push(record);
      }
      increment(record);
      if (discardIfDisabled()) return;
      storage.setItem(TELEMETRY_BUFFER_KEY, JSON.stringify(records));
      onRecord?.();
    } catch {
      // ストレージや例外の読み取りに失敗しても、アプリの動作を妨げない。
    }
  }

  return {
    recordEvent(event: TelemetryEvent) {
      if (!eventKey.safeParse(event).success) return;
      update((record) => {
        record.counts[event] = (record.counts[event] ?? 0) + 1;
      });
    },
    recordError(input: Omit<Parameters<typeof describeError>[0], 'findChunk'>) {
      if (!pageKey.safeParse(input.page).success || !errorArea.safeParse(input.area).success) return;
      update((record) => {
        const details = describeError({ ...input, findChunk });
        const prior = record.errors.find((entry) => JSON.stringify(entry.details) === JSON.stringify(details));
        if (prior) prior.count += 1;
        else record.errors.push({ details, count: 1 });
      });
    },
  };
}
