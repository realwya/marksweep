import { useEffect, useState } from 'react';
import type { SyncStatus } from './types';
import { isActiveSyncPhase, isLiveSyncStatus, SYNC_STATUS_TTL_MS } from './sync-utils';

export function useSyncStatus(): { syncStatus: SyncStatus | null; liveSyncing: boolean } {
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    chrome.storage.session.get('syncStatus')
      .then((r) => {
        setSyncStatus((r.syncStatus as SyncStatus) || null);
        setNow(Date.now());
      })
      .catch(() => {});

    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && 'syncStatus' in changes) {
        setSyncStatus((changes.syncStatus.newValue as SyncStatus) || null);
        setNow(Date.now());
      }
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  // Re-evaluate once TTL expires so a crashed tab never leaves the UI stuck in "Syncing..."
  useEffect(() => {
    if (!syncStatus || !isActiveSyncPhase(syncStatus.phase)) return;
    const remainingMs = SYNC_STATUS_TTL_MS - (Date.now() - (syncStatus.updatedAt || 0));
    if (remainingMs <= 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), remainingMs + 50);
    return () => clearTimeout(timer);
  }, [syncStatus]);

  return {
    syncStatus,
    liveSyncing: isLiveSyncStatus(syncStatus, now),
  };
}
