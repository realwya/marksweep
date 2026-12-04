import { useEffect, useState } from 'react';
import { useSyncStatus } from '../../src/core/useSyncStatus';
import { useI18n } from '../../src/i18n/react';
import { Icon } from '../triage/components/Icons';

interface Stats { unprocessed: number; read: number; trash: number; lastSyncAt: number; }

const STAT_CARDS = [
  { key: 'unprocessed', label: 'tabUnprocessed', dot: 'bg-sky-500', box: 'bg-sky-50/70 ring-sky-500/12', num: 'text-sky-700', sub: 'text-sky-700/80' },
  { key: 'read', label: 'tabRead', dot: 'bg-emerald-500', box: 'bg-emerald-50/70 ring-emerald-500/12', num: 'text-emerald-700', sub: 'text-emerald-700/80' },
  { key: 'trash', label: 'tabTrash', dot: 'bg-rose-500', box: 'bg-rose-50/70 ring-rose-500/12', num: 'text-rose-700', sub: 'text-rose-700/80' },
] as const;

export default function App() {
  const { t, fmt, formatTime, toggleLocale } = useI18n();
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

  const syncLabel = liveSyncing
    ? (syncStatus && syncStatus.captured > 0 ? fmt(t.syncingCountBtn, { n: syncStatus.captured }) : t.syncingBtn)
    : t.syncBookmarks;

  return (
    <div className="w-[320px] select-none rounded-xl bg-[#f7f8fa] p-3 text-zinc-900">
      <header className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white shadow-2xs ring-1 ring-zinc-950/[0.08]">
            <img src="/icon.svg" alt="MarkSweep" className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-[14px] font-bold leading-tight tracking-tight text-zinc-950">MarkSweep</h1>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  liveSyncing ? 'bg-sky-500' : stats?.lastSyncAt ? 'bg-emerald-500' : 'bg-zinc-300'
                }`}
              />
              <span className="truncate">
                {stats?.lastSyncAt ? fmt(t.lastSynced, { time: formatTime(stats.lastSyncAt) }) : t.notSynced}
              </span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={toggleLocale}
          title={t.switchLangTitle}
          className="shrink-0 cursor-pointer rounded-lg border border-zinc-200/90 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-600 shadow-2xs transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950/15"
        >
          {t.switchLangLabel}
        </button>
      </header>

      <section className="mt-3 rounded-[10px] bg-white p-1.5 shadow-2xs ring-1 ring-zinc-950/[0.06]">
        <div className="grid grid-cols-3 gap-1.5 text-center">
          {STAT_CARDS.map((c) => (
            <div key={c.key} className={`rounded-md px-2 py-2.5 ring-1 ${c.box}`}>
              <div className={`flex items-center justify-center gap-1.5 text-[11px] font-medium ${c.sub}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />
                <span>{t[c.label]}</span>
              </div>
              <div className={`mt-1.5 text-[21px] font-bold leading-none tracking-tight tabular-nums ${c.num}`}>
                {stats ? stats[c.key] : '–'}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="mt-3 space-y-2">
        <button
          type="button"
          onClick={() => sendAndClose('start-sync')}
          className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] px-4 py-2.5 text-[13px] font-semibold text-white shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
            liveSyncing
              ? 'bg-sky-600 hover:bg-sky-700 focus-visible:ring-sky-500/40'
              : 'bg-zinc-950 hover:bg-zinc-800 focus-visible:ring-zinc-950/30'
          }`}
        >
          <Icon name="sync" className={`h-4 w-4 ${liveSyncing ? 'animate-spin' : ''}`} />
          <span className="tabular-nums">{syncLabel}</span>
        </button>

        <button
          type="button"
          onClick={() => sendAndClose('open-triage')}
          className="flex w-full cursor-pointer items-center justify-between rounded-[10px] border border-zinc-200/90 bg-white px-4 py-2.5 text-[13px] font-semibold text-zinc-800 shadow-2xs transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950/15"
        >
          <span className="flex items-center gap-2">
            <Icon name="inbox" className="h-4 w-4 text-zinc-500" />
            <span>{t.startTriaging}</span>
          </span>
          <span className="flex items-center gap-1.5">
            {stats && stats.unprocessed > 0 && (
              <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-sky-700">
                {stats.unprocessed}
              </span>
            )}
            <Icon name="externalLink" className="h-3.5 w-3.5 text-zinc-400" />
          </span>
        </button>
      </div>
    </div>
  );
}
