import { randomToken } from '@/data/model';
import type { CubeTypeId } from '@/domain';
import { ToolError } from './storage';

export const CONFIRMATION_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_CONFIRM_BASE_URL = 'https://mcp.conflux.reiun.com/confirm';

export type DestructiveAction = 'delete_space' | 'purge_part';

export type ConfirmationStatus = 'pending' | 'approved' | 'consumed' | 'cancelled' | 'expired';

export type ConfirmationTarget =
  | { readonly action: 'delete_space'; readonly spaceId: string }
  | { readonly action: 'purge_part'; readonly spaceId: string; readonly partId: string; readonly expectedRev: number };

export type ConfirmationSummary =
  | {
      readonly action: 'delete_space';
      readonly spaceId: string;
      readonly spaceName: string;
      readonly activePartCount: number;
      readonly trashedPartCount: number;
    }
  | {
      readonly action: 'purge_part';
      readonly spaceId: string;
      readonly spaceName: string;
      readonly partId: string;
      readonly partName: string;
      readonly cubeType: CubeTypeId;
      readonly expectedRev: number;
    };

export interface ConfirmationChallenge {
  readonly id: string;
  readonly status: ConfirmationStatus;
  readonly uid: string;
  readonly clientId: string | null;
  readonly target: ConfirmationTarget;
  readonly summary: ConfirmationSummary;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly approvedAt: number | null;
  readonly consumedAt: number | null;
  readonly cancelledAt: number | null;
}

export interface ConfirmationRequest {
  readonly uid: string;
  readonly clientId: string | null;
  readonly target: ConfirmationTarget;
  readonly summary: ConfirmationSummary;
}

export interface ConfirmationPrompt {
  readonly status: 'confirmation_required';
  readonly confirmationId: string;
  readonly confirmUrl: string;
  readonly expiresAt: number;
  readonly summary: ConfirmationSummary;
}

export interface ConfirmationVerification {
  readonly confirmationId: string;
  readonly uid: string;
  readonly clientId: string | null;
  readonly target: ConfirmationTarget;
}

export interface ConfirmationApprovalInput {
  readonly uid: string;
  readonly spaceNameConfirmation?: string;
}

export interface ConfirmationView {
  readonly id: string;
  readonly status: ConfirmationStatus;
  readonly summary: ConfirmationSummary;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly approvedAt: number | null;
  readonly consumedAt: number | null;
  readonly cancelledAt: number | null;
  readonly requiresSpaceNameConfirmation: boolean;
}

declare const receiptBrand: unique symbol;

export interface ConfirmationReceipt {
  readonly [receiptBrand]: true;
  readonly confirmationId: string;
  readonly uid: string;
  readonly clientId: string | null;
  readonly target: ConfirmationTarget;
  readonly consumedAt: number;
}

export interface ConfirmationTransition<T> {
  readonly next?: ConfirmationChallenge;
  readonly result: T;
}

export interface ConfirmationStore {
  create(challenge: ConfirmationChallenge): Promise<void>;
  get(id: string): Promise<ConfirmationChallenge | null>;
  // The adapter must hold the read and commit in the same transaction.
  transition<T>(
    id: string,
    plan: (current: ConfirmationChallenge | null, now: number) => ConfirmationTransition<T>,
  ): Promise<T>;
}

export interface ConfirmationGate {
  issue(request: ConfirmationRequest): Promise<ConfirmationPrompt>;
  inspect(id: string, uid: string): Promise<ConfirmationView>;
  approve(id: string, input: ConfirmationApprovalInput): Promise<ConfirmationChallenge>;
  cancel(id: string, uid: string): Promise<ConfirmationChallenge>;
  expire(id: string): Promise<boolean>;
  consume(verification: ConfirmationVerification): Promise<ConfirmationReceipt>;
}

export interface ConfirmationGateOptions {
  readonly store: ConfirmationStore;
  readonly confirmBaseUrl?: string;
  readonly ttlMs?: number;
  readonly now?: () => number;
}

type TransitionOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ToolError['details'] };

function targetsEqual(a: ConfirmationTarget, b: ConfirmationTarget): boolean {
  if (a.action !== b.action || a.spaceId !== b.spaceId) return false;
  if (a.action === 'purge_part' && b.action === 'purge_part') {
    return a.partId === b.partId && a.expectedRev === b.expectedRev;
  }
  return true;
}

function isChallengeExpired(challenge: ConfirmationChallenge, currentTime: number): boolean {
  return challenge.status === 'expired'
    || ((challenge.status === 'pending' || challenge.status === 'approved') && currentTime >= challenge.expiresAt);
}

function effectiveStatus(challenge: ConfirmationChallenge, currentTime: number): ConfirmationStatus {
  return isChallengeExpired(challenge, currentTime) ? 'expired' : challenge.status;
}

function expiredError(): ToolError['details'] {
  return { code: 'confirmation_expired', message: '確認リクエストの有効期限が切れています。再確認をやり直してください。' };
}

function inactiveOutcome(
  current: ConfirmationChallenge,
  currentTime: number,
  confirmUrl: string,
): ConfirmationTransition<TransitionOutcome<never>> {
  if (isChallengeExpired(current, currentTime)) {
    return {
      next: current.status === 'expired' ? undefined : { ...current, status: 'expired' },
      result: { ok: false, error: expiredError() },
    };
  }
  switch (current.status) {
    case 'consumed':
      return { result: { ok: false, error: { code: 'confirmation_consumed', message: 'この確認リクエストはすでに使用済みです。' } } };
    case 'cancelled':
      return { result: { ok: false, error: { code: 'confirmation_cancelled', message: 'この確認リクエストは取り消されました。' } } };
    case 'pending':
      return {
        result: {
          ok: false,
          error: {
            code: 'confirmation_pending',
            message: 'ブラウザでの承認が完了していません。確認 URL を開いて承認してから再実行してください。',
            confirmUrl,
            expiresAt: current.expiresAt,
          },
        },
      };
    case 'approved':
      return {
        result: { ok: false, error: { code: 'confirmation_already_approved', message: 'この確認リクエストはすでに承認済みです。' } },
      };
    case 'expired':
      return { result: { ok: false, error: expiredError() } };
  }
}

export function createMemoryConfirmationStore(now: () => number = Date.now): ConfirmationStore {
  const challenges = new Map<string, ConfirmationChallenge>();

  return {
    async create(challenge) {
      if (challenges.has(challenge.id)) {
        throw new Error('確認リクエスト ID が重複しています。');
      }
      challenges.set(challenge.id, structuredClone(challenge));
    },
    async get(id) {
      const entry = challenges.get(id);
      return entry ? structuredClone(entry) : null;
    },
    async transition(id, plan) {
      const current = challenges.get(id);
      const { next, result } = plan(current ? structuredClone(current) : null, now());
      if (next) challenges.set(id, structuredClone(next));
      return result;
    },
  };
}

export function createConfirmationGate(options: ConfirmationGateOptions): ConfirmationGate {
  const baseUrl = (options.confirmBaseUrl ?? DEFAULT_CONFIRM_BASE_URL).replace(/\/+$/, '');
  const ttlMs = options.ttlMs ?? CONFIRMATION_TTL_MS;
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new RangeError('確認リクエストの有効期間は正の有限数である必要があります。');
  }

  const clock = options.now ?? Date.now;
  const buildConfirmUrl = (id: string) => `${baseUrl}/${encodeURIComponent(id)}`;

  async function runTransition<T>(
    id: string,
    plan: (current: ConfirmationChallenge | null, currentTime: number) => ConfirmationTransition<TransitionOutcome<T>>,
  ): Promise<T> {
    const outcome = await options.store.transition(id, (current, storeNow) =>
      plan(current, options.now ? options.now() : storeNow),
    );
    if (!outcome.ok) throw new ToolError(outcome.error);
    return outcome.value;
  }

  return {
    async issue(request) {
      const createdAt = clock();
      const expiresAt = createdAt + ttlMs;
      const id = randomToken();
      const challenge: ConfirmationChallenge = {
        id,
        status: 'pending',
        uid: request.uid,
        clientId: request.clientId,
        target: request.target,
        summary: request.summary,
        createdAt,
        expiresAt,
        approvedAt: null,
        consumedAt: null,
        cancelledAt: null,
      };
      await options.store.create(challenge);
      return {
        status: 'confirmation_required',
        confirmationId: id,
        confirmUrl: buildConfirmUrl(id),
        expiresAt,
        summary: request.summary,
      };
    },

    async inspect(id, uid) {
      const current = await options.store.get(id);
      if (!current) {
        throw new ToolError({ code: 'confirmation_not_found', message: '確認リクエストが見つかりません。' });
      }
      if (current.uid !== uid) {
        throw new ToolError({ code: 'confirmation_mismatch', message: 'この確認リクエストを閲覧する権限がありません。' });
      }
      const status = effectiveStatus(current, clock());
      return {
        id: current.id,
        status,
        summary: current.summary,
        createdAt: current.createdAt,
        expiresAt: current.expiresAt,
        approvedAt: current.approvedAt,
        consumedAt: current.consumedAt,
        cancelledAt: current.cancelledAt,
        requiresSpaceNameConfirmation: current.target.action === 'delete_space',
      };
    },

    approve(id, input) {
      return runTransition(id, (current, currentTime) => {
        if (!current) {
          return { result: { ok: false, error: { code: 'confirmation_not_found', message: '確認リクエストが見つかりません。' } } };
        }
        if (current.uid !== input.uid) {
          return { result: { ok: false, error: { code: 'confirmation_mismatch', message: 'この確認リクエストを承認する権限がありません。' } } };
        }
        if (current.status !== 'pending' || isChallengeExpired(current, currentTime)) {
          return inactiveOutcome(current, currentTime, buildConfirmUrl(id));
        }
        if (current.summary.action === 'delete_space' && input.spaceNameConfirmation !== current.summary.spaceName) {
          return { result: { ok: false, error: { code: 'confirmation_name_mismatch', message: 'スペース名が一致しません。' } } };
        }
        const next: ConfirmationChallenge = { ...current, status: 'approved', approvedAt: currentTime };
        return { next, result: { ok: true, value: next } };
      });
    },

    cancel(id, uid) {
      return runTransition(id, (current, currentTime) => {
        if (!current) {
          return { result: { ok: false, error: { code: 'confirmation_not_found', message: '確認リクエストが見つかりません。' } } };
        }
        if (current.uid !== uid) {
          return { result: { ok: false, error: { code: 'confirmation_mismatch', message: 'この確認リクエストを取り消す権限がありません。' } } };
        }
        if (current.status === 'cancelled') {
          return { result: { ok: true, value: current } };
        }
        if ((current.status !== 'pending' && current.status !== 'approved') || isChallengeExpired(current, currentTime)) {
          return inactiveOutcome(current, currentTime, buildConfirmUrl(id));
        }
        const next: ConfirmationChallenge = { ...current, status: 'cancelled', cancelledAt: currentTime };
        return { next, result: { ok: true, value: next } };
      });
    },

    expire(id) {
      return options.store.transition(id, (current) => {
        if (!current || (current.status !== 'pending' && current.status !== 'approved')) {
          return { result: false };
        }
        return { next: { ...current, status: 'expired' }, result: true };
      });
    },

    consume(verification) {
      return runTransition(verification.confirmationId, (current, currentTime) => {
        if (!current) {
          return {
            result: {
              ok: false,
              error: { code: 'confirmation_not_found', message: '確認リクエストが見つかりません。再確認をやり直してください。' },
            },
          };
        }
        // Check identity and target binding before revealing or changing challenge state.
        if (
          current.uid !== verification.uid ||
          current.clientId !== verification.clientId ||
          !targetsEqual(current.target, verification.target)
        ) {
          return {
            result: {
              ok: false,
              error: { code: 'confirmation_mismatch', message: '確認リクエストの実行主体または対象が一致しません。' },
            },
          };
        }
        if (current.status !== 'approved' || isChallengeExpired(current, currentTime)) {
          return inactiveOutcome(current, currentTime, buildConfirmUrl(verification.confirmationId));
        }
        const next: ConfirmationChallenge = { ...current, status: 'consumed', consumedAt: currentTime };
        const receipt = {
          confirmationId: current.id,
          uid: current.uid,
          clientId: current.clientId,
          target: current.target,
          consumedAt: currentTime,
        } as ConfirmationReceipt;
        return { next, result: { ok: true, value: receipt } };
      });
    },
  };
}
