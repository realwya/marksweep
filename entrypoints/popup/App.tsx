import { useEffect, useState } from 'react';
import { useSyncStatus } from '../../src/core/useSyncStatus';
import { formatRelativeTime } from '../../src/i18n/messages';
import { useI18n } from '../../src/i18n/react';

interface Stats { unprocessed: number; read: number; trash: number; lastSyncAt: number; }

const STAT_CARDS = [
  { key: 'unprocessed', label: 'tabUnprocessed', box: 'bg-[#F4FAFF]', num: 'text-[#0D74CE]' },
  { key: 'read', label: 'tabRead', box: 'bg-[#F4FBF6]', num: 'text-[#218358]' },
  { key: 'trash', label: 'tabTrash', box: 'bg-[#FFF7F7]', num: 'text-[#CE2C31]' },
] as const;

function BroomIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" className="shrink-0" aria-hidden="true">
      <path d="M12.522 3.472C12.834 3.059 12.751 2.471 12.338 2.16C11.924 1.848 11.336 1.931 11.025 2.344L9.144 4.84C8.833 5.253 8.915 5.841 9.329 6.153C9.742 6.464 10.33 6.382 10.642 5.968L12.522 3.472Z" fill="#FAFAFA" stroke="#FAFAFA" strokeWidth="1.813" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10.304 6.105L9.106 5.202C8.858 5.015 8.505 5.065 8.318 5.313L7.942 5.812C7.755 6.06 7.805 6.413 8.053 6.6L9.251 7.503C9.499 7.69 9.851 7.64 10.038 7.392L10.415 6.893C10.601 6.645 10.552 6.292 10.304 6.105Z" fill="#FAFAFA" stroke="#FAFAFA" strokeWidth="1.813" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5.553 6.594L6.004 5.995C6.203 5.73 6.5 5.556 6.828 5.51C7.157 5.463 7.49 5.55 7.755 5.749L10.15 7.555C10.415 7.754 10.59 8.051 10.636 8.379C10.682 8.707 10.596 9.04 10.396 9.305L9.945 9.904L5.553 6.594Z" fill="#FAFAFA" stroke="#FAFAFA" strokeWidth="1.813" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5.84 6.732C4.475 7.817 2.873 8.488 1.448 8.822C1.06 8.921 0.866 9.324 1.011 9.714C1.853 11.711 3.924 13.741 6.034 14.783C6.416 14.961 6.849 14.802 7.01 14.422C7.688 12.899 8.742 11.189 9.733 9.666L5.84 6.732Z" fill="#FAFAFA" stroke="#FAFAFA" strokeWidth="1.813" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5.84 6.732C4.475 7.817 2.873 8.488 1.448 8.822C1.06 8.921 0.866 9.324 1.011 9.714C1.853 11.711 3.924 13.741 6.034 14.783C6.416 14.961 6.849 14.802 7.01 14.422C7.688 12.899 8.742 11.189 9.733 9.666L5.84 6.732Z" fill="#FAFAFA" stroke="#202020" strokeWidth="0.813" strokeLinejoin="round" />
      <path d="M5.521 9.544C4.22 10.129 3.069 10.514 2.005 10.886" fill="none" stroke="#202020" strokeWidth="0.725" strokeLinecap="round" />
      <path d="M6.992 11.122C6.09 12.008 5.264 12.793 4.474 13.529" fill="none" stroke="#202020" strokeWidth="0.725" strokeLinecap="round" />
      <path d="M12.522 3.472C12.834 3.059 12.751 2.471 12.338 2.16C11.924 1.848 11.336 1.931 11.025 2.344L9.144 4.84C8.833 5.253 8.915 5.841 9.329 6.153C9.742 6.464 10.33 6.382 10.642 5.968L12.522 3.472Z" fill="#202020" />
      <path d="M10.304 6.105L9.106 5.202C8.858 5.015 8.505 5.065 8.318 5.313L7.942 5.812C7.755 6.06 7.805 6.413 8.053 6.6L9.251 7.503C9.499 7.69 9.851 7.64 10.038 7.392L10.415 6.893C10.601 6.645 10.552 6.292 10.304 6.105Z" fill="#FAFAFA" stroke="#202020" strokeWidth="0.625" />
      <path d="M5.427 6.656L5.954 5.958C6.154 5.693 6.45 5.518 6.778 5.472C7.107 5.426 7.44 5.512 7.705 5.712L10.2 7.592C10.465 7.792 10.64 8.088 10.686 8.417C10.732 8.745 10.646 9.078 10.446 9.343L9.92 10.042L5.427 6.656Z" fill="#202020" />
    </svg>
  );
}

function SyncArrowIcon({ size = 16, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="3.5 3.5 16 16"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path
        d="M6.487 13.313c0.916 2.654 3.88 4.099 6.545 3.296a5.373 5.373 0 0 0 2.668-1.821 5.334 5.334 0 0 0 0.462-0.695c0.125-0.226 0.202-0.508 0.432-0.66 0.422-0.276 1.002 0.017 1.03 0.521 0.015 0.268-0.168 0.549-0.284 0.763a6.666 6.666 0 0 1-1.654 1.972c-2.681 2.184-6.719 1.905-9.063-0.644a6.8 6.8 0 0 1-1.724-3.605 6 6 0 0 1-0.066-0.866c0-0.22 0.08-0.424 0.247-0.574 0.257-0.23 0.607-0.226 0.894-0.06l1.785 1.203c0.097 0.075 0.178 0.154 0.237 0.261 0.254 0.463-0.091 1.064-0.617 1.077-0.25 0.007-0.806-0.15-0.892-0.168m10.026-3.626c-0.916-2.654-3.88-4.098-6.545-3.296A5.373 5.373 0 0 0 7.3 8.212a5.334 5.334 0 0 0-0.462 0.695c-0.125 0.226-0.202 0.509-0.432 0.66-0.422 0.276-1.002-0.017-1.03-0.521-0.015-0.268 0.168-0.549 0.284-0.763a6.666 6.666 0 0 1 1.654-1.972c2.681-2.184 6.719-1.904 9.063 0.644a6.8 6.8 0 0 1 1.724 3.605c0.042 0.279 0.067 0.584 0.066 0.866 0 0.22-0.08 0.424-0.247 0.574-0.257 0.23-0.607 0.226-0.893 0.06l-1.786-1.203a0.867 0.867 0 0 1-0.237-0.261c-0.254-0.463 0.091-1.063 0.617-1.077 0.25-0.007 0.806 0.15 0.892 0.168"
        fill="currentColor"
      />
    </svg>
  );
}

export default function App() {
  const { locale, t, fmt } = useI18n();
  const [stats, setStats] = useState<Stats | null>(null);
  const { syncStatus, liveSyncing } = useSyncStatus();

  useEffect(() => {
    chrome.runtime.sendMessage({ kind: 'get-stats' })
      .then((res) => {
        if (res && typeof res.unprocessed === 'number') setStats(res as Stats);
      })
      .catch(() => {});
  }, []);

  const sendAndClose = async (kind: string) => {
    await chrome.runtime.sendMessage({ kind }).catch(() => {});
    window.close();
  };

  const hasSynced = Boolean(stats && stats.lastSyncAt > 0);
  const useCompactCount = Boolean(
    stats && Math.max(stats.unprocessed, stats.read, stats.trash) >= 1000,
  );
  const syncLabel = syncStatus && syncStatus.captured > 0
    ? fmt(t.syncingCountBtn, { n: syncStatus.captured })
    : t.syncingBtn;

  return (
    <div className="flex w-[340px] select-none flex-col gap-4 bg-white p-5 text-[#202020]">
      <header className="flex items-center justify-between gap-3">
        <h1 className="shrink-0 text-[16px] font-bold leading-[18px] tracking-[-0.02em] text-[#202020]">
          MarkSweep
        </h1>
        {!liveSyncing && stats !== null && (
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={`size-1.5 shrink-0 rounded-full ${
                hasSynced ? 'bg-[#2B9A66]' : 'bg-[#CECECE]'
              }`}
            />
            <span className="truncate text-xs leading-[14px] text-[#646464]">
              {hasSynced
                ? fmt(t.lastSynced, { time: formatRelativeTime(stats.lastSyncAt, locale) })
                : t.notSynced}
            </span>
          </div>
        )}
      </header>

      {liveSyncing ? (
        <button
          type="button"
          onClick={() => sendAndClose('start-sync')}
          className="flex w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg py-2 text-[#0D74CE] transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D74CE]/30"
        >
          <SyncArrowIcon size={32} className="animate-spin" />
          <span className="text-[16px] font-normal leading-[18px] tabular-nums">
            {syncLabel}
          </span>
        </button>
      ) : (
        <>
          <section className="grid h-[88px] grid-cols-3 gap-2">
            {STAT_CARDS.map((c) => (
              <div
                key={c.key}
                className={`flex flex-col items-center justify-center gap-1 overflow-hidden rounded-lg px-2 py-2 ${c.box}`}
              >
                <span className="text-xs font-medium leading-4 text-[#646464]">
                  {t[c.label]}
                </span>
                <span
                  className={`text-center font-normal tabular-nums ${
                    useCompactCount ? 'text-[24px] leading-8' : 'text-[30px] leading-9'
                  } ${c.num}`}
                >
                  {stats ? stats[c.key] : '–'}
                </span>
              </div>
            ))}
          </section>

          {stats !== null && (
            <div className="flex flex-col gap-2">
              {hasSynced && (
                <button
                  type="button"
                  onClick={() => sendAndClose('open-triage')}
                  className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#202020] px-4 text-sm font-medium leading-5 tracking-[-0.01em] text-[#FAFAFA] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020]/30 focus-visible:ring-offset-2"
                >
                  <BroomIcon />
                  <span>{t.startTriaging}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => sendAndClose('start-sync')}
                className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#CECECE] bg-white px-4 text-sm font-normal leading-[18px] text-[#202020] transition-colors hover:border-[#B5B5B5] hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020]/20 focus-visible:ring-offset-2"
              >
                <SyncArrowIcon size={16} />
                <span>{t.syncBookmarks}</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
