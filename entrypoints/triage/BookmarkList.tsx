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
      className="group flex gap-3.5 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-zinc-950/[0.06] transition-all hover:shadow-sm hover:ring-zinc-950/10"
      style={{ contentVisibility: 'auto', containIntrinsicSize: '112px' }}
    >
      <Avatar src={b.authorAvatar} name={b.authorName} size="md" lazy />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-sm">
          <span className="truncate font-semibold text-zinc-950">{b.authorName}</span>
          <span className="truncate text-xs text-zinc-500">@{b.authorHandle} · {formatTime(b.createdAt)}</span>
        </div>
        {hasVisibleText(b.text, b.mediaLinks) && (
          <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-700">
            <RichText text={b.text} links={b.links} mediaLinks={b.mediaLinks} />
          </p>
        )}
        <CompactRowAttachments item={b} />
      </div>
      <div className="flex shrink-0 flex-col gap-1.5">
        <button disabled={disabled} onClick={() => onRestore(b.tweetId)}
          className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40">
          <Icon name="restore" className="h-3.5 w-3.5 text-zinc-500" />
          <span>{t.restore}</span>
        </button>
        {safeHttpUrl(b.tweetUrl) && (
          <a href={safeHttpUrl(b.tweetUrl)!} target="_blank" rel="noreferrer"
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50/70 px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900">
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
          <div key={i} className="animate-pulse rounded-2xl bg-white p-4 shadow-xs ring-1 ring-zinc-950/5">
            <div className="flex gap-3">
              <div className="h-10 w-10 rounded-full bg-zinc-200" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-40 rounded bg-zinc-200" />
                <div className="h-3 w-full rounded bg-zinc-100" />
                <div className="h-3 w-3/4 rounded bg-zinc-100" />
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
          <p className="text-sm font-medium text-zinc-700">
            {countPrefix ? `${countPrefix} ` : ''}
            <span className="font-bold tabular-nums text-zinc-950">{rows.length}</span>{' '}
            {isTrash ? t.trashCountSuffix : t.readCountSuffix}
          </p>
          <p className="text-xs text-zinc-400">{isTrash ? t.trashSubtitle : t.readSubtitle}</p>
        </div>
        {isTrash ? (
          <button onClick={() => setConfirming(true)} disabled={running || !rows.length}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:bg-rose-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40">
            <Icon name="trash" className="h-3.5 w-3.5" />
            <span>{t.emptyTrash}</span>
          </button>
        ) : (
          <button onClick={exportJson} disabled={!rows.length}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 shadow-xs transition-colors hover:border-zinc-300 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40">
            <Icon name="download" className="h-3.5 w-3.5" />
            <span>{t.exportJson}</span>
          </button>
        )}
      </div>

      {isTrash && rows.length > 100 && phase === 'idle' && (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-amber-200/80 bg-amber-50/80 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>{t.largeTrashNotice}</span>
        </div>
      )}

      {isTrash && interrupted > 0 && rows.length > 0 && phase === 'idle' && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-sky-200/80 bg-sky-50/80 px-4 py-3 text-sm text-sky-900">
          <span>{t.interruptedPrefix} <strong className="tabular-nums">{interrupted}</strong> {t.interruptedSuffix}</span>
          <button onClick={() => queue?.resumeInterrupted()}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-700">
            <Icon name="play" className="h-3 w-3" />
            <span>{t.resumeClean}</span>
          </button>
        </div>
      )}

      {isTrash && phase !== 'idle' && (
        <div className="mb-5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-950/[0.07]">
          <div className="flex items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2 font-semibold text-zinc-950">
              <span className={`h-2 w-2 rounded-full ${running ? 'animate-pulse bg-rose-500' : phase === 'paused' ? 'bg-amber-500' : 'bg-emerald-500'}`} />
              <span>
                {running ? (cooldown > 0 ? fmt(t.statusCooldown, { s: cooldown }) : t.statusEmptying) : phase === 'paused' ? t.statusPaused : t.statusEmptied}
              </span>
            </div>
            <span className="text-xs font-semibold tabular-nums text-zinc-500">{done} / {total} ({progressPct}%)</span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-zinc-100">
            <div className={`h-full rounded-full transition-all duration-300 ${phase === 'done' ? 'bg-emerald-500' : phase === 'paused' ? 'bg-amber-500' : 'bg-rose-500'}`}
              style={{ width: `${progressPct}%` }} />
          </div>
          {reason && <p className="mt-2.5 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">{reason}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {running && (
              <button onClick={() => queue?.pause()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50">
                <Icon name="pause" className="h-3.5 w-3.5" />
                <span>{t.pauseClean}</span>
              </button>
            )}
            {phase === 'paused' && (
              <>
                <button onClick={() => queue?.resume()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700">
                  <Icon name="play" className="h-3.5 w-3.5" />
                  <span>{t.resumeClean}</span>
                </button>
                <button onClick={() => chrome.runtime.sendMessage({ kind: 'open-x' }).catch(() => {})}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50">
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
          <Icon name="search" className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.searchPlaceholder}
            className="w-full rounded-xl border border-zinc-200/90 bg-white py-2.5 pr-9 pl-10 text-sm text-zinc-900 placeholder:text-zinc-400 shadow-xs transition-colors focus:border-zinc-400 focus:outline-none" />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label={t.clearSearch}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700">
              <Icon name="close" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {rows.length === 0 && (!isTrash || phase !== 'done') ? (
        <div className="rounded-3xl bg-white p-10 text-center shadow-xs ring-1 ring-zinc-950/5">
          <div className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl ring-1 ${isTrash ? 'bg-rose-50 text-rose-500 ring-rose-500/15' : 'bg-emerald-50 text-emerald-600 ring-emerald-500/15'}`}>
            <Icon name={isTrash ? 'trash' : 'check'} className="h-6 w-6" />
          </div>
          <h3 className="mt-3.5 text-base font-bold text-zinc-900">{isTrash ? t.trashEmptyTitle : t.readEmptyTitle}</h3>
          <p className="mt-1.5 text-sm text-zinc-500">{isTrash ? t.trashEmptyDesc : t.readEmptyDesc}</p>
        </div>
      ) : rows.length > 0 && filteredRows.length === 0 ? (
        <div className="rounded-2xl bg-white p-8 text-center text-sm text-zinc-500 shadow-xs ring-1 ring-zinc-950/5">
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
          <button onClick={() => setVisibleCount((c) => Math.min(c + PAGE_SIZE, filteredRows.length))}
            className="rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-600 shadow-xs transition-colors hover:bg-zinc-50">
            {fmt(t.loadMore, { shown: visibleCount, total: filteredRows.length })}
          </button>
        </div>
      )}

      {isTrash && confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4 backdrop-blur-xs" onClick={() => setConfirming(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="empty-trash-title"
            className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-zinc-950/10" onClick={(e) => e.stopPropagation()}>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-500/15">
              <Icon name="alert" className="h-5 w-5" />
            </div>
            <h3 id="empty-trash-title" className="mt-4 text-lg font-bold tracking-tight text-zinc-950">{t.confirmEmptyTitle}</h3>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600">
              {t.confirmEmptyLead}{' '}
              <span className="font-bold tabular-nums text-rose-600">{rows.length}</span>{' '}
              {t.confirmEmptyMid}
              <strong className="text-zinc-900">{t.confirmEmptyStrong}</strong>
              {t.confirmEmptyTail}
            </p>
            <div className="mt-6 flex justify-end gap-2.5">
              <button onClick={() => setConfirming(false)}
                className="rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-semibold text-zinc-700 transition-colors hover:bg-zinc-50">
                {t.cancel}
              </button>
              <button onClick={() => { setConfirming(false); queue?.startFresh(); }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-rose-700">
                {t.confirmEmptyBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
