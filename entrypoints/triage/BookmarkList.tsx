import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Dexie from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../src/db/db';
import type { BookmarkItem } from '../../src/core/types';
import { useI18n } from '../../src/i18n/react';
import { Icon } from './components/Icons';
import { Avatar, CompactRowAttachments, hasVisibleText, RichText, safeHttpUrl } from './components/TweetParts';
import type { UnbookmarkQueueState } from './useUnbookmarkQueue';

type Mode = 'read' | 'trash';
const PAGE_SIZE = 50;

const BookmarkRow = memo(function BookmarkRow({
  b, disabled, onRestore,
}: { b: BookmarkItem; disabled?: boolean; onRestore: (tweetId: string) => void }) {
  const { t, formatTime } = useI18n();
  return (
    <article
      className="group flex gap-3.5 rounded-[16px] border border-[#D9D9D9] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:border-[#CECECE]"
      style={{ contentVisibility: 'auto', containIntrinsicSize: '112px' }}
    >
      <Avatar src={b.authorAvatar} name={b.authorName} size="md" lazy />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-sm">
          <span className="truncate font-semibold text-[#202020]">{b.authorName}</span>
          <span className="truncate text-xs text-[#646464]">@{b.authorHandle} · {formatTime(b.createdAt)}</span>
        </div>
        {hasVisibleText(b.text, b.mediaLinks) && (
          <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#202020]">
            <RichText text={b.text} links={b.links} mediaLinks={b.mediaLinks} />
          </p>
        )}
        <CompactRowAttachments item={b} />
      </div>
      <div className="flex shrink-0 flex-col gap-1.5">
        <button type="button" disabled={disabled} onClick={() => onRestore(b.tweetId)}
          className="inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-full border border-[#D9D9D9] bg-white px-3 text-xs font-normal text-[#646464] transition-colors hover:bg-[#E0E0E0] hover:text-[#202020] disabled:cursor-not-allowed disabled:opacity-45">
          <Icon name="restore" className="h-3.5 w-3.5" />
          <span>{t.restore}</span>
        </button>
        {safeHttpUrl(b.tweetUrl) && (
          <a href={safeHttpUrl(b.tweetUrl)!} target="_blank" rel="noreferrer"
            className="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-[#D9D9D9] bg-[#F9F9F9] px-3 text-xs font-normal text-[#646464] transition-colors hover:bg-[#F0F0F0] hover:text-[#202020]">
            <span>{t.original}</span>
            <Icon name="externalLink" className="h-3 w-3" />
          </a>
        )}
      </div>
    </article>
  );
});

export default function BookmarkList({ mode, queue }: { mode: Mode; queue?: UnbookmarkQueueState }) {
  const isTrash = mode === 'trash';
  const { t, fmt } = useI18n();

  const phase = queue?.phase ?? 'idle';
  const running = phase === 'running';
  const suspendLive = isTrash && running;

  // Pause Dexie live subscription during active trash emptying to avoid O(N^2) full-table re-queries
  const liveRows = useLiveQuery<BookmarkItem[] | null>(
    async () => (suspendLive
      ? null
      : db.bookmarks.where('[status+updatedAt]').between([mode, Dexie.minKey], [mode, Dexie.maxKey]).reverse().toArray()),
    [mode, suspendLive],
  );

  const [snapshot, setSnapshot] = useState<BookmarkItem[] | null>(null);
  useEffect(() => {
    if (liveRows !== null && liveRows !== undefined) {
      setSnapshot(liveRows);
    }
  }, [liveRows]);

  const deletedIds = queue?.deletedIds;
  const rows = useMemo(() => {
    if (suspendLive && snapshot) {
      if (!deletedIds || deletedIds.size === 0) return snapshot;
      return snapshot.filter((b) => !deletedIds.has(b.tweetId));
    }
    return liveRows ?? snapshot;
  }, [suspendLive, snapshot, deletedIds, liveRows]);

  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [confirming, setConfirming] = useState(false);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const done = queue?.done ?? 0;
  const total = queue?.total ?? 0;
  const reason = queue?.reason ?? '';
  const cooldown = queue?.cooldown ?? 0;
  const interrupted = queue?.interrupted ?? 0;

  useEffect(() => {
    if (isTrash && rows && rows.length === 0 && interrupted > 0 && phase === 'idle') {
      queue?.clearInterrupted();
    }
  }, [isTrash, rows, interrupted, phase, queue]);

  useEffect(() => {
    if (!confirming) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfirming(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirming]);

  const filteredRows = useMemo(() => {
    if (!rows) return null;
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (b) =>
        b.text.toLowerCase().includes(q) ||
        b.authorName.toLowerCase().includes(q) ||
        b.authorHandle.toLowerCase().includes(q) ||
        (b.card?.title?.toLowerCase().includes(q) ?? false) ||
        (b.card?.description?.toLowerCase().includes(q) ?? false) ||
        (b.quoted?.text?.toLowerCase().includes(q) ?? false) ||
        (b.quoted?.authorName?.toLowerCase().includes(q) ?? false) ||
        (b.quoted?.authorHandle?.toLowerCase().includes(q) ?? false) ||
        (b.quoted?.card?.title?.toLowerCase().includes(q) ?? false),
    );
  }, [rows, deferredQuery]);

  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [deferredQuery]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !filteredRows || visibleCount >= filteredRows.length) return;
    const io = new IntersectionObserver(
      (entries) => { if (entries.some((e) => e.isIntersecting)) setVisibleCount((c) => Math.min(c + PAGE_SIZE, filteredRows.length)); },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [filteredRows, visibleCount]);

  const restoreOne = useCallback((tweetId: string) => {
    db.bookmarks.update(tweetId, { status: 'unprocessed', skippedAt: undefined, updatedAt: Date.now() });
  }, []);

  const exportJson = () => {
    if (!rows?.length) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `x-bookmarks-read-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!rows || !filteredRows) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="animate-pulse rounded-[16px] border border-[#D9D9D9] bg-white p-4">
            <div className="flex gap-3">
              <div className="h-10 w-10 rounded-full bg-[#E8E8E8]" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-40 rounded bg-[#E8E8E8]" />
                <div className="h-3 w-full rounded bg-[#F0F0F0]" />
                <div className="h-3 w-3/4 rounded bg-[#F0F0F0]" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  const progressPct = total ? Math.round((done / total) * 100) : 0;
  const countPrefix = isTrash ? t.trashCountPrefix : t.readCountPrefix;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-normal text-[#646464]">
            {countPrefix ? `${countPrefix} ` : ''}
            <span className="font-bold tabular-nums text-[#202020]">{rows.length}</span>{' '}
            {isTrash ? t.trashCountSuffix : t.readCountSuffix}
          </p>
          <p className="text-xs text-[#646464]/80">{isTrash ? t.trashSubtitle : t.readSubtitle}</p>
        </div>
        {isTrash ? (
          <button type="button" onClick={() => setConfirming(true)} disabled={running || !rows.length}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-[#CE2C31] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#B8252A] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45">
            <Icon name="trash" className="h-3.5 w-3.5" />
            <span>{t.emptyTrash}</span>
          </button>
        ) : (
          <button type="button" onClick={exportJson} disabled={!rows.length}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[#D9D9D9] bg-white px-3.5 text-xs font-normal text-[#202020] transition-colors hover:bg-[#E0E0E0] disabled:cursor-not-allowed disabled:opacity-45">
            <Icon name="download" className="h-3.5 w-3.5" />
            <span>{t.exportJson}</span>
          </button>
        )}
      </div>

      {isTrash && rows.length > 100 && phase === 'idle' && (
        <div className="mb-4 flex items-start gap-2.5 rounded-[16px] border border-amber-200/80 bg-amber-50/80 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>{t.largeTrashNotice}</span>
        </div>
      )}

      {isTrash && interrupted > 0 && rows.length > 0 && phase === 'idle' && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-[16px] border border-[#ACD8FC] bg-[#E6F4FE] px-4 py-3 text-sm text-[#0D74CE]">
          <span>{t.interruptedPrefix} <strong className="tabular-nums">{interrupted}</strong> {t.interruptedSuffix}</span>
          <button type="button" onClick={() => queue?.resumeInterrupted()}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[#0D74CE] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#0B64B2]">
            <Icon name="play" className="h-3 w-3" />
            <span>{t.resumeClean}</span>
          </button>
        </div>
      )}

      {isTrash && phase !== 'idle' && (
        <div className="mb-5 rounded-[16px] border border-[#D9D9D9] bg-white p-4 shadow-[0_2px_4px_rgba(0,0,0,0.05)]">
          <div className="flex items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2 font-semibold text-[#202020]">
              <span className={`h-2 w-2 rounded-full ${running ? 'animate-pulse bg-[#CE2C31]' : phase === 'paused' ? 'bg-amber-500' : 'bg-[#218358]'}`} />
              <span>
                {running ? (cooldown > 0 ? fmt(t.statusCooldown, { s: cooldown }) : t.statusEmptying) : phase === 'paused' ? t.statusPaused : t.statusEmptied}
              </span>
            </div>
            <span className="text-xs font-medium tabular-nums text-[#646464]">{done} / {total} ({progressPct}%)</span>
          </div>
          <div className="mt-3 h-[6px] overflow-hidden rounded-full bg-[#E8E8E8]">
            <div className={`h-full rounded-full transition-all duration-300 ${phase === 'done' ? 'bg-[#218358]' : phase === 'paused' ? 'bg-amber-500' : 'bg-[#CE2C31]'}`}
              style={{ width: `${progressPct}%` }} />
          </div>
          {reason && <p className="mt-2.5 rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">{reason}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {running && (
              <button type="button" onClick={() => queue?.pause()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[#D9D9D9] bg-white px-3.5 text-xs font-normal text-[#646464] transition-colors hover:bg-[#E0E0E0]">
                <Icon name="pause" className="h-3.5 w-3.5" />
                <span>{t.pauseClean}</span>
              </button>
            )}
            {phase === 'paused' && (
              <>
                <button type="button" onClick={() => queue?.resume()}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-[#CE2C31] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#B8252A]">
                  <Icon name="play" className="h-3.5 w-3.5" />
                  <span>{t.resumeClean}</span>
                </button>
                <button type="button" onClick={() => chrome.runtime.sendMessage({ kind: 'open-x' }).catch(() => {})}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[#D9D9D9] bg-white px-3.5 text-xs font-normal text-[#646464] transition-colors hover:bg-[#E0E0E0]">
                  <Icon name="externalLink" className="h-3.5 w-3.5" />
                  <span>{t.openX}</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <div className="relative mb-4">
          <Icon name="search" className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#646464]/70" />
          <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.searchPlaceholder}
            className="w-full rounded-full border border-[#D9D9D9] bg-white py-2 pr-9 pl-10 text-sm text-[#202020] placeholder:text-[#646464]/60 transition-colors focus:border-[#202020] focus:outline-none" />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label={t.clearSearch}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[#646464] hover:bg-[#F0F0F0] hover:text-[#202020]">
              <Icon name="close" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {rows.length === 0 && (!isTrash || phase !== 'done') ? (
        <div className="rounded-[24px] border border-[#D9D9D9] bg-white p-10 text-center shadow-[0_2px_4px_rgba(0,0,0,0.06)]">
          <div className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border ${isTrash ? 'border-[#FDBDBE] bg-[#FFF7F7] text-[#CE2C31]' : 'border-[#ADDDC0] bg-[#F4FBF6] text-[#218358]'}`}>
            <Icon name={isTrash ? 'trash' : 'read'} className="h-6 w-6" />
          </div>
          <h3 className="mt-3.5 text-base font-bold text-[#202020]">{isTrash ? t.trashEmptyTitle : t.readEmptyTitle}</h3>
          <p className="mt-1.5 text-sm text-[#646464]">{isTrash ? t.trashEmptyDesc : t.readEmptyDesc}</p>
        </div>
      ) : rows.length > 0 && filteredRows.length === 0 ? (
        <div className="rounded-[16px] border border-[#D9D9D9] bg-white p-8 text-center text-sm text-[#646464]">
          {fmt(t.noSearchMatch, { query: deferredQuery })}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRows.slice(0, visibleCount).map((b) => (
            <BookmarkRow key={b.tweetId} b={b} disabled={running} onRestore={restoreOne} />
          ))}
        </div>
      )}

      {visibleCount < filteredRows.length && (
        <div ref={sentinelRef} className="py-5 text-center">
          <button type="button" onClick={() => setVisibleCount((c) => Math.min(c + PAGE_SIZE, filteredRows.length))}
            className="inline-flex h-8 cursor-pointer items-center justify-center rounded-full border border-[#D9D9D9] bg-white px-4 text-xs font-normal text-[#646464] transition-colors hover:bg-[#E0E0E0]">
            {fmt(t.loadMore, { shown: visibleCount, total: filteredRows.length })}
          </button>
        </div>
      )}

      {isTrash && confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202020]/45 p-4 backdrop-blur-xs" onClick={() => setConfirming(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="empty-trash-title"
            className="w-full max-w-sm rounded-[24px] border border-[#D9D9D9] bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#FDBDBE] bg-[#FFF7F7] text-[#CE2C31]">
              <Icon name="alert" className="h-5 w-5" />
            </div>
            <h3 id="empty-trash-title" className="mt-4 text-lg font-bold tracking-tight text-[#202020]">{t.confirmEmptyTitle}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#646464]">
              {t.confirmEmptyLead}{' '}
              <span className="font-bold tabular-nums text-[#CE2C31]">{rows.length}</span>{' '}
              {t.confirmEmptyMid}
              <strong className="text-[#202020]">{t.confirmEmptyStrong}</strong>
              {t.confirmEmptyTail}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirming(false)}
                className="inline-flex h-9 cursor-pointer items-center justify-center rounded-full border border-[#D9D9D9] bg-white px-4 text-sm font-normal text-[#646464] transition-colors hover:bg-[#E0E0E0]">
                {t.cancel}
              </button>
              <button type="button" onClick={() => { setConfirming(false); queue?.startFresh(); }}
                className="inline-flex h-9 cursor-pointer items-center justify-center rounded-full bg-[#CE2C31] px-4 text-sm font-medium text-white transition-colors hover:bg-[#B8252A]">
                {t.confirmEmptyBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
