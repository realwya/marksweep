import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../src/db/db';
import { useSyncStatus } from '../../src/core/useSyncStatus';
import { useI18n } from '../../src/i18n/react';
import BookmarkList from './BookmarkList';
import CardDeck from './CardDeck';
import { Icon } from './components/Icons';
import { useUnbookmarkQueue } from './useUnbookmarkQueue';

type Tab = 'unprocessed' | 'read' | 'trash';

const TABS = [
  { key: 'unprocessed', label: 'tabUnprocessed', badge: 'bg-sky-100 text-sky-700', dot: 'bg-sky-500' },
  { key: 'read', label: 'tabRead', badge: 'bg-emerald-100 text-emerald-700', dot: 'bg-emerald-500' },
  { key: 'trash', label: 'tabTrash', badge: 'bg-rose-100 text-rose-700', dot: 'bg-rose-500' },
] as const;

export default function App() {
  const { t, fmt, toggleLocale } = useI18n();
  const [tab, setTab] = useState<Tab>('unprocessed');
  const [syncLaunching, setSyncLaunching] = useState(false);
  const { syncStatus, liveSyncing } = useSyncStatus();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [deckResetKey, setDeckResetKey] = useState(0);
  const queue = useUnbookmarkQueue();

  useEffect(() => { document.title = t.triagePageTitle; }, [t.triagePageTitle]);

  useEffect(() => {
    if (!confirmClearOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !clearing) setConfirmClearOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmClearOpen, clearing]);

  const counts = useLiveQuery(async () => {
    const [unprocessed, read, trash] = await Promise.all([
      db.bookmarks.where('status').equals('unprocessed').count(),
      db.bookmarks.where('status').equals('read').count(),
      db.bookmarks.where('status').equals('trash').count(),
    ]);
    return { unprocessed, read, trash };
  }, []);

  const handleSync = () => {
    if (syncLaunching && !liveSyncing) return;
    setSyncLaunching(true);
    chrome.runtime.sendMessage({ kind: 'start-sync' }).catch(() => {});
    setTimeout(() => setSyncLaunching(false), 1800);
  };

  const handleClearAllData = async () => {
    if (clearing || queue.phase === 'running') return;
    setClearing(true);
    try {
      queue.reset();
      await chrome.runtime.sendMessage({ kind: 'clear-all-data' });
      setDeckResetKey((k) => k + 1);
      setConfirmClearOpen(false);
    } finally {
      setClearing(false);
    }
  };

  const syncLabel = liveSyncing
    ? (syncStatus && syncStatus.captured > 0 ? fmt(t.syncingCountBtn, { n: syncStatus.captured }) : t.syncingBtn)
    : (syncLaunching ? t.openingX : t.syncBookmarks);

  return (
    <div className="min-h-screen bg-[#f7f8fa] text-zinc-900">
      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:grid sm:grid-cols-[1fr_auto_1fr]">
          <div className="flex items-center gap-2 sm:justify-self-start">
            <img src="/icon.svg" alt="MarkSweep" className="h-8 w-8 shrink-0" />
            <h1 className="text-[15px] font-bold tracking-tight text-zinc-950">MarkSweep</h1>
          </div>

          <nav aria-label={t.navAriaLabel}
            className="order-3 flex w-full items-center justify-center rounded-xl bg-zinc-100/90 p-1 sm:order-2 sm:w-auto sm:justify-self-center">
            {TABS.map((item) => {
              const active = tab === item.key;
              const pulsing = item.key === 'trash' && queue.phase === 'running';
              return (
                <button key={item.key} onClick={() => setTab(item.key)}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-all sm:flex-initial ${
                    active ? 'bg-white text-zinc-950 shadow-xs ring-1 ring-zinc-950/5' : 'text-zinc-500 hover:text-zinc-800'
                  }`}>
                  <span className={`h-1.5 w-1.5 rounded-full transition-opacity ${item.dot} ${pulsing ? 'animate-pulse opacity-100' : active ? 'opacity-100' : 'opacity-40'}`} />
                  <span>{t[item.label]}</span>
                  <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums transition-colors ${
                    active ? item.badge : 'bg-zinc-200/70 text-zinc-500'
                  }`}>
                    {counts ? counts[item.key] : '–'}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="order-2 flex items-center gap-2 sm:order-3 sm:justify-self-end">
            <button type="button" onClick={() => setConfirmClearOpen(true)} disabled={queue.phase === 'running'}
              title={t.clearLocalData} aria-label={t.clearLocalData}
              className="rounded-xl border border-zinc-200 bg-white p-2 text-zinc-500 shadow-xs transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:pointer-events-none disabled:opacity-40">
              <Icon name="clearData" className="h-4 w-4" />
            </button>
            <button type="button" onClick={toggleLocale} title={t.switchLangTitle}
              className="rounded-xl border border-zinc-200 bg-white px-2.5 py-2 text-xs font-semibold text-zinc-600 shadow-xs transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900">
              {t.switchLangLabel}
            </button>
            <button onClick={handleSync}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-all active:scale-[0.98] ${
                liveSyncing ? 'bg-sky-600 hover:bg-sky-700' : 'bg-zinc-950 hover:bg-zinc-800'
              }`}>
              <Icon name="sync" className={`h-3.5 w-3.5 ${syncLaunching || liveSyncing ? 'animate-spin' : ''}`} />
              <span className="tabular-nums">{syncLabel}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
        <div className={tab === 'unprocessed' ? '' : 'hidden'}>
          <CardDeck key={deckResetKey} active={tab === 'unprocessed'} unprocessedCount={counts?.unprocessed} />
        </div>
        {tab !== 'unprocessed' && <BookmarkList key={tab} mode={tab} queue={tab === 'trash' ? queue : undefined} />}
      </main>

      {confirmClearOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4 backdrop-blur-xs"
          onClick={() => !clearing && setConfirmClearOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="clear-data-title"
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl ring-1 ring-zinc-950/10"
            onClick={(e) => e.stopPropagation()}>
            <h2 id="clear-data-title" className="text-base font-bold text-zinc-950">{t.confirmClearTitle}</h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600">{t.confirmClearDesc}</p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearOpen(false)} disabled={clearing}
                className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50">
                {t.cancel}
              </button>
              <button type="button" onClick={handleClearAllData} disabled={clearing}
                className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-rose-700 disabled:opacity-50">
                {t.confirmClearBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
