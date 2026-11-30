import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { AuthState } from '@/data/auth';
import { LocalPreviewBackend } from './localPreviewBackend';
import { PREVIEW_ALLOWED_UIDS } from './previewAllowlist';
import type { AppBackend } from './types';

function allowedUid(auth: AuthState): string | null {
  if ((auth.kind === 'google' || auth.kind === 'email') && PREVIEW_ALLOWED_UIDS.has(auth.uid)) {
    return auth.uid;
  }
  return null;
}

export function useOwnerPreview(normalBackend: AppBackend) {
  const [session, setSession] = useState<{ uid: string; backend: LocalPreviewBackend } | null>(null);
  const getUid = useCallback(() => {
    if (import.meta.env.CONFLUX_PREVIEW || normalBackend.kind !== 'firebase') return null;
    return allowedUid(normalBackend.getAuth());
  }, [normalBackend]);
  const subscribe = useCallback((notify: () => void) => {
    if (import.meta.env.CONFLUX_PREVIEW || normalBackend.kind !== 'firebase' || PREVIEW_ALLOWED_UIDS.size === 0) {
      return () => {};
    }
    return normalBackend.subscribeAuth(notify);
  }, [normalBackend]);
  const uid = useSyncExternalStore(subscribe, getUid, () => null);
  const previewBackend = uid === session?.uid ? session.backend : null;
  if (session && !previewBackend) setSession(null);

  useEffect(() => () => {
    void previewBackend?.dispose();
  }, [previewBackend]);

  return {
    previewBackend,
    onChange: uid === null ? undefined : (enabled: boolean) => {
      if (!enabled || getUid() !== uid) {
        setSession(null);
      } else if (!previewBackend) {
        setSession({ uid, backend: new LocalPreviewBackend() });
      }
    },
  };
}
