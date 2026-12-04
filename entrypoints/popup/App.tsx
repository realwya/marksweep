import { useEffect, useState } from 'react';
import { useI18n } from '../../src/i18n/react';
import { Icon } from '../triage/components/Icons';

interface Stats { unprocessed: number; read: number; trash: number; lastSyncAt: number; }

const STAT_CARDS = [
  { key: 'unprocessed', label: 'tabUnprocessed', box: 'bg-sky-50/80 ring-sky-500/10', num: 'text-sky-700', sub: 'text-sky-700/75' },
  { key: 'read', label: 'tabRead', box: 'bg-emerald-50/80 ring-emerald-500/10', num: 'text-emerald-700', sub: 'text-emerald-700/75' },
  { key: 'trash', label: 'tabTrash', box: 'bg-rose-50/80 ring-rose-500/10', num: 'text-rose-700', sub: 'text-rose-700/75' },
] as const;

export default function App() {
  const { t, fmt, formatTime, toggleLocale } = useI18n();
  const [stats, setStats] = useState<Stats | null>(null);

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

  return (
    <div className="w-80 bg-white p-4 text-zinc-900">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <img src="/icon.svg" alt="MarkSweep" className="h-8 w-8 shrink-0" />
          <div>
            <h1 className="text-sm font-bold tracking-tight text-zinc-950">MarkSweep</h1>
            <p className="text-[11px] text-zinc-400">
              {stats?.lastSyncAt ? fmt(t.lastSynced, { time: formatTime(stats.lastSyncAt) }) : t.notSynced}
            </p>
          </div>
        </div>
        <button type="button" onClick={toggleLocale} title={t.switchLangTitle}
          className="rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-semibold text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900">
          {t.switchLangLabel}
        </button>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        {STAT_CARDS.map((c) => (
          <div key={c.key} className={`rounded-xl px-2 py-2.5 ring-1 ${c.box}`}>
            <div className={`text-lg font-bold tabular-nums ${c.num}`}>{stats ? stats[c.key] : '–'}</div>
            <div className={`mt-0.5 text-[11px] font-medium ${c.sub}`}>{t[c.label]}</div>
          </div>
        ))}
      </div>

      <div className="mt-4 space-y-2">
        <button onClick={() => sendAndClose('start-sync')}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 py-2.5 text-xs font-semibold text-white shadow-xs transition-all hover:bg-zinc-800 active:scale-[0.98]">
          <Icon name="sync" className="h-3.5 w-3.5" />
          <span>{t.syncBookmarks}</span>
        </button>
        <button onClick={() => sendAndClose('open-triage')}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white py-2.5 text-xs font-semibold text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50">
          <span>{t.startTriaging}</span>
          <Icon name="externalLink" className="h-3.5 w-3.5 text-zinc-400" />
        </button>
      </div>

      <p className="mt-3 rounded-xl bg-zinc-50 px-3 py-2 text-[11px] leading-relaxed text-zinc-500">{t.popupHint}</p>
    </div>
  );
}
