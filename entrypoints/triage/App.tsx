import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../src/db/db';
import { useSyncStatus } from '../../src/core/useSyncStatus';
import { useI18n } from '../../src/i18n/react';
import BookmarkList from './BookmarkList';
import CardDeck from './CardDeck';
import { Icon, type IconName } from './components/Icons';
import { useUnbookmarkQueue } from './useUnbookmarkQueue';

type Tab = 'unprocessed' | 'read' | 'trash';

const TABS: {
  key: Tab;
  label: 'tabUnprocessed' | 'tabRead' | 'tabTrash';
  icon: IconName;
  iconColor: string;
}[] = [
  { key: 'unprocessed', label: 'tabUnprocessed', icon: 'inbox', iconColor: 'text-[#0D74CE]' },
  { key: 'read', label: 'tabRead', icon: 'read', iconColor: 'text-[#218358]' },
  { key: 'trash', label: 'tabTrash', icon: 'trash', iconColor: 'text-[#CE2C31]' },
];

export default function App() {
  const { t, fmt, toggleLocale } = useI18n();
  const [tab, setTab] = useState<Tab>('unprocessed');
  const [syncLaunching, setSyncLaunching] = useState(false);
  const { syncStatus, liveSyncing } = useSyncStatus();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [deckResetKey, setDeckResetKey] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const queue = useUnbookmarkQueue();

  useEffect(() => { document.title = t.triagePageTitle; }, [t.triagePageTitle]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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
    <div className="min-h-screen bg-[#F9F9F9] text-[#202020]">
      <header
        className={`sticky top-0 z-20 border-b bg-[#F9F9F9]/90 backdrop-blur-md transition-colors ${
          scrolled ? 'border-[#E8E8E8]' : 'border-transparent'
        }`}
      >
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-8 lg:grid lg:h-24 lg:grid-cols-[1fr_auto_1fr] lg:gap-4 lg:py-0 lg:px-10">
          <div className="flex items-center gap-1 lg:justify-self-start">
            <img src="/icon.svg" alt="MarkSweep" className="h-8 w-8 shrink-0" />
            <h1 className="text-[18px] font-bold leading-[22px] tracking-tight text-black">MarkSweep</h1>
          </div>

          <nav aria-label={t.navAriaLabel}
            className="order-3 flex w-full items-center justify-center gap-2 sm:gap-4 lg:order-2 lg:w-auto lg:justify-self-center">
            {TABS.map((item) => {
              const active = tab === item.key;
              const pulsing = item.key === 'trash' && queue.phase === 'running';
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  aria-current={active ? 'page' : undefined}
                  aria-busy={pulsing || undefined}
                  className={`relative flex w-[88px] shrink-0 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[12px] px-1.5 py-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020]/20 ${
                    active
                      ? 'bg-white shadow-[0_0_3px_rgba(0,0,0,0.05)] ring-[0.5px] ring-[#D9D9D9]'
                      : pulsing
                        ? 'bg-[#FFF7F7] ring-[0.5px] ring-[#FDBDBE] hover:bg-[#FFCDCE]/40'
                        : 'bg-transparent hover:bg-[#F0F0F0]'
                  }`}
                >
                  {pulsing && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-[#CE2C31]"
                    />
                  )}
                  <span className={`flex flex-col items-center justify-center gap-2 transition-opacity ${active || pulsing ? 'opacity-100' : 'opacity-60'}`}>
                    <span className="flex items-center gap-1 whitespace-nowrap">
                      <Icon name={item.icon} className={`h-4 w-4 shrink-0 ${item.iconColor}`} />
                      <span className="text-[14px] leading-4 text-[#202020]">{t[item.label]}</span>
                    </span>
                    <span className={`text-[20px] leading-6 tabular-nums text-[#202020] ${active ? 'font-bold' : 'font-normal'}`}>
                      {counts ? counts[item.key] : '–'}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="order-2 flex items-center gap-2 sm:gap-3 lg:order-3 lg:gap-4 lg:justify-self-end">
            <button
              type="button"
              onClick={handleSync}
              className="inline-flex h-8 cursor-pointer items-center justify-center whitespace-nowrap rounded-full bg-[#202020] px-3 text-[14px] font-normal leading-[18px] text-white tabular-nums transition-colors hover:bg-[#646464] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020]/30 focus-visible:ring-offset-2"
            >
              {syncLabel}
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              disabled={queue.phase === 'running'}
              title={t.clearLocalData}
              className="inline-flex h-8 cursor-pointer items-center justify-center whitespace-nowrap rounded-full border border-[#D9D9D9] bg-transparent px-3 text-[14px] font-normal leading-[18px] text-[#646464] transition-colors hover:bg-[#E0E0E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020]/20 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45"
            >
              {t.clearLocalData}
            </button>
            <button
              type="button"
              onClick={toggleLocale}
              title={t.switchLangTitle}
              aria-label={t.switchLangTitle}
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#D9D9D9] bg-transparent text-[#646464] transition-colors hover:bg-[#E0E0E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020]/20 focus-visible:ring-offset-2"
            >
              <Icon name="language" className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-5 pb-8 sm:pt-9 sm:pb-10">
        <div className={tab === 'unprocessed' ? '' : 'hidden'}>
          <CardDeck key={deckResetKey} active={tab === 'unprocessed'} unprocessedCount={counts?.unprocessed} />
        </div>
        {tab !== 'unprocessed' && <BookmarkList key={tab} mode={tab} queue={tab === 'trash' ? queue : undefined} />}
      </main>

      {confirmClearOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202020]/45 p-4 backdrop-blur-xs"
          onClick={() => !clearing && setConfirmClearOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="clear-data-title"
            className="w-full max-w-sm rounded-[24px] border border-[#D9D9D9] bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}>
            <h2 id="clear-data-title" className="text-base font-bold text-[#202020]">{t.confirmClearTitle}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#646464]">{t.confirmClearDesc}</p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setConfirmClearOpen(false)} disabled={clearing}
                className="inline-flex h-9 cursor-pointer items-center justify-center rounded-full border border-[#D9D9D9] bg-white px-4 text-sm font-normal text-[#646464] transition-colors hover:bg-[#E0E0E0] disabled:opacity-45">
                {t.cancel}
              </button>
              <button type="button" onClick={handleClearAllData} disabled={clearing}
                className="inline-flex h-9 cursor-pointer items-center justify-center rounded-full bg-[#CE2C31] px-4 text-sm font-medium text-white transition-colors hover:bg-[#B8252A] disabled:opacity-45">
                {t.confirmClearBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
