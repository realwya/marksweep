import { memo, useCallback, useEffect, useRef, useState } from 'react';
import Dexie from 'dexie';
import { db } from '../../src/db/db';
import type { ActionRecord, BookmarkItem, BookmarkStatus } from '../../src/core/types';
import { useI18n } from '../../src/i18n/react';
import { Icon, type IconName } from './components/Icons';
import { Avatar, hasVisibleText, ImageLightbox, LinkCard, MediaGrid, QuotedTweet, RichText, safeHttpUrl, safeImageUrl } from './components/TweetParts';

interface StackEntry {
  actionId?: number;
  actionPromise?: Promise<number | undefined>;
  tweetId: string;
  action: 'skip' | 'read' | 'trash';
  prevStatus: BookmarkStatus;
  pos?: number;
}
type SwipeHint = '' | 'read' | 'trash' | 'skip' | 'undo';

const MAX_UNDO_HISTORY = 100;

const SWIPE_UI: Record<Exclude<SwipeHint, ''>, { ring: string; badge: string; icon: IconName; label: 'actionTrash' | 'actionRead' | 'actionSkip' | 'actionUndo' }> = {
  trash: { ring: 'ring-2 ring-rose-500/70', badge: 'bottom-5 left-1/2 -translate-x-1/2 border-rose-500 text-rose-600', icon: 'trash', label: 'actionTrash' },
  read: { ring: 'ring-2 ring-emerald-500/70', badge: 'top-5 left-1/2 -translate-x-1/2 border-emerald-500 text-emerald-600', icon: 'check', label: 'actionRead' },
  skip: { ring: 'ring-2 ring-sky-500/70', badge: 'top-5 left-5 -rotate-12 border-sky-500 text-sky-600', icon: 'skip', label: 'actionSkip' },
  undo: { ring: 'ring-2 ring-zinc-400/80', badge: 'top-5 right-5 rotate-12 border-zinc-500 text-zinc-700', icon: 'undo', label: 'actionUndo' },
};

const ROUND_STATS = [
  { key: 'read', label: 'statRead', color: 'text-emerald-600' },
  { key: 'trash', label: 'statTrash', color: 'text-rose-600' },
  { key: 'skip', label: 'statSkip', color: 'text-sky-600' },
] as const;

const orderDeckRows = (rows: BookmarkItem[]): BookmarkItem[] => {
  const fresh: BookmarkItem[] = [];
  const skipped: BookmarkItem[] = [];
  for (const r of rows) {
    if (r.skippedAt) skipped.push(r);
    else fresh.push(r);
  }
  skipped.sort((a, b) => (a.skippedAt || 0) - (b.skippedAt || 0));
  return [...fresh, ...skipped];
};

const trimActionsHistory = async () => {
  const total = await db.actions.count();
  if (total > MAX_UNDO_HISTORY) {
    const oldKeys = await db.actions.orderBy('id').limit(total - MAX_UNDO_HISTORY).primaryKeys();
    if (oldKeys.length) await db.actions.bulkDelete(oldKeys);
  }
};

const fetchUnprocessedDeck = async (): Promise<BookmarkItem[]> => {
  const rows = await db.bookmarks
    .where('[status+bookmarkOrder]')
    .between(['unprocessed', Dexie.minKey], ['unprocessed', Dexie.maxKey])
    .reverse()
    .toArray();
  return orderDeckRows(rows);
};

export default function CardDeck({ active = true, unprocessedCount }: { active?: boolean; unprocessedCount?: number }) {
  const { t, formatTime } = useI18n();
  const [items, setItems] = useState<BookmarkItem[] | null>(null);
  const [pos, setPos] = useState(0);
  const [fly, setFly] = useState<'' | 'right' | 'up' | 'down'>('');
  const [swipeHint, setSwipeHint] = useState<SwipeHint>('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [stackSize, setStackSize] = useState(0);
  const [sessionStats, setSessionStats] = useState({ read: 0, trash: 0, skip: 0 });

  const itemsRef = useRef<BookmarkItem[] | null>(null);
  const posRef = useRef(0);
  itemsRef.current = items;
  posRef.current = pos;

  const stack = useRef<StackEntry[]>([]);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const undoingRef = useRef(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const flyTimerRef = useRef<number | null>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef(false);
  const dragPos = useRef({ x: 0, y: 0 });
  const rafId = useRef(0);

  const resetCardTransform = useCallback((animate: boolean) => {
    if (rafId.current) { cancelAnimationFrame(rafId.current); rafId.current = 0; }
    dragPos.current = { x: 0, y: 0 };
    if (cardRef.current) {
      cardRef.current.style.transition = animate ? 'transform .22s cubic-bezier(.2,.8,.2,1)' : 'none';
      cardRef.current.style.transform = '';
    }
    setSwipeHint('');
  }, []);

  const load = useCallback(async (clearSkipped = false) => {
    if (flyTimerRef.current !== null) { clearTimeout(flyTimerRef.current); flyTimerRef.current = null; }
    setFly('');
    resetCardTransform(false);
    if (clearSkipped) {
      await db.bookmarks
        .where('status').equals('unprocessed')
        .modify((b) => { delete b.skippedAt; });
    }
    const [rows, recentActions] = await Promise.all([
      fetchUnprocessedDeck(),
      db.actions.orderBy('id').reverse().limit(MAX_UNDO_HISTORY).toArray(),
    ]);
    trimActionsHistory().catch(() => {});
    knownIdsRef.current = new Set(rows.map((r) => r.tweetId));
    setItems(rows);
    setPos(0);
    stack.current = recentActions.reverse().map((a: ActionRecord) => ({
      actionId: a.id,
      tweetId: a.tweetId,
      action: a.action,
      prevStatus: a.prevStatus,
    }));
    setStackSize(stack.current.length);
    setSessionStats({ read: 0, trash: 0, skip: 0 });
  }, [resetCardTransform]);

  useEffect(() => { load(false); }, [load]);

  useEffect(() => () => {
    if (rafId.current) cancelAnimationFrame(rafId.current);
    if (scrollTimerRef.current !== null) clearTimeout(scrollTimerRef.current);
    if (flyTimerRef.current !== null) clearTimeout(flyTimerRef.current);
  }, []);

  const handleCardScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.classList.add('is-scrolling');
    if (scrollTimerRef.current !== null) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => { el.classList.remove('is-scrolling'); scrollTimerRef.current = null; }, 900);
  }, []);

  const current = items && pos < items.length ? items[pos] : null;
  const next = items && pos + 1 < items.length ? items[pos + 1] : null;
  const hasThird = Boolean(items && pos + 2 < items.length);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
    el.classList.remove('is-scrolling');
    if (scrollTimerRef.current !== null) { clearTimeout(scrollTimerRef.current); scrollTimerRef.current = null; }
  }, [current?.tweetId]);

  useEffect(() => {
    if (!next) return;
    [next.authorAvatar, next.mediaUrls[0], next.card?.thumbnail, next.quoted?.authorAvatar, next.quoted?.mediaUrls[0], next.quoted?.card?.thumbnail]
      .map((u) => safeImageUrl(u))
      .filter((u): u is string => Boolean(u))
      .forEach((u) => { const img = new Image(); img.referrerPolicy = 'no-referrer'; img.src = u; });
  }, [next]);

  const act = useCallback((action: 'skip' | 'read' | 'trash') => {
    if (!current || fly) return;
    const now = Date.now();
    const entry: StackEntry = { tweetId: current.tweetId, action, prevStatus: 'unprocessed', pos };
    stack.current.push(entry);
    if (stack.current.length > MAX_UNDO_HISTORY) stack.current.shift();
    setStackSize(stack.current.length);
    setSessionStats((s) => ({ ...s, [action]: s[action] + 1 }));

    const record: ActionRecord = { tweetId: current.tweetId, action, prevStatus: 'unprocessed', createdAt: now };
    entry.actionPromise = db.actions.add(record).then((id) => {
      entry.actionId = id;
      if (stack.current.length >= MAX_UNDO_HISTORY) trimActionsHistory().catch(() => {});
      return id;
    }).catch(() => undefined);

    if (action === 'skip') {
      db.bookmarks.update(current.tweetId, { skippedAt: now }).catch(() => {});
    } else {
      db.bookmarks.update(current.tweetId, { status: action, skippedAt: undefined, updatedAt: now }).catch(() => {});
    }

    setSwipeHint('');
    if (cardRef.current) { cardRef.current.style.transition = ''; cardRef.current.style.transform = ''; }
    setFly(action === 'trash' ? 'up' : action === 'read' ? 'down' : 'right');
    if (flyTimerRef.current !== null) clearTimeout(flyTimerRef.current);
    flyTimerRef.current = window.setTimeout(() => {
      flyTimerRef.current = null;
      setFly('');
      dragPos.current = { x: 0, y: 0 };
      setPos((p) => p + 1);
    }, 220);
  }, [current, fly, pos]);

  const undo = useCallback(async () => {
    if (undoingRef.current) return;
    undoingRef.current = true;
    try {
      if (flyTimerRef.current !== null) { clearTimeout(flyTimerRef.current); flyTimerRef.current = null; }
      while (stack.current.length > 0) {
        const entry = stack.current.pop()!;
        setStackSize(stack.current.length);
        setSessionStats((s) => ({ ...s, [entry.action]: Math.max(0, s[entry.action] - 1) }));
        if (entry.actionId != null) {
          db.actions.delete(entry.actionId).catch(() => {});
        } else if (entry.actionPromise) {
          entry.actionPromise.then((id) => {
            if (id != null) db.actions.delete(id).catch(() => {});
          });
        }
        const row = await db.bookmarks.get(entry.tweetId);
        if (!row || row.status === 'deleted_remote') continue;

        if (entry.action === 'skip') {
          await db.bookmarks.update(entry.tweetId, { skippedAt: undefined });
        } else {
          await db.bookmarks.update(entry.tweetId, { status: entry.prevStatus, skippedAt: undefined, updatedAt: Date.now() });
        }

        const restoredRow: BookmarkItem = { ...row, status: entry.prevStatus, skippedAt: undefined };
        setFly('');
        resetCardTransform(false);

        const curItems = itemsRef.current || [];
        const existingIdx = curItems.findIndex((it) => it.tweetId === entry.tweetId);
        if (existingIdx !== -1) {
          setPos(entry.pos != null && entry.pos < curItems.length && curItems[entry.pos]?.tweetId === entry.tweetId ? entry.pos : existingIdx);
        } else {
          knownIdsRef.current.add(entry.tweetId);
          const insertAt = Math.min(posRef.current, curItems.length);
          setItems((prev) => {
            const list = prev ? [...prev] : [];
            list.splice(insertAt, 0, restoredRow);
            return list;
          });
          setPos(insertAt);
        }
        return;
      }
    } finally {
      undoingRef.current = false;
    }
  }, [resetCardTransform]);

  // Only query IndexedDB for newly synced/restored bookmarks when unprocessedCount increases or tab becomes active
  const deckLoaded = items !== null;
  const prevUnprocessedRef = useRef<number | undefined>(undefined);
  const wasActiveRef = useRef(active);
  useEffect(() => {
    const prevCount = prevUnprocessedRef.current;
    const prevActive = wasActiveRef.current;
    prevUnprocessedRef.current = unprocessedCount;
    wasActiveRef.current = active;
    if (!active || !deckLoaded || !unprocessedCount) return;
    const becameActive = !prevActive && active;
    const countIncreased = prevCount !== undefined && unprocessedCount > prevCount;
    if (!becameActive && !countIncreased) return;
    let cancelled = false;
    fetchUnprocessedDeck()
      .then((rows) => {
        if (cancelled) return;
        const added = rows.filter((r) => !knownIdsRef.current.has(r.tweetId));
        if (!added.length) return;
        for (const r of added) knownIdsRef.current.add(r.tweetId);
        setItems((prev) => {
          if (!prev) return rows;
          const insertAt = posRef.current < prev.length ? posRef.current + 1 : prev.length;
          return [...prev.slice(0, insertAt), ...added, ...prev.slice(insertAt)];
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [active, deckLoaded, unprocessedCount]);

  useEffect(() => { if (!active && previewUrl) setPreviewUrl(null); }, [active, previewUrl]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (previewUrl || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (e.key === 'ArrowRight' || k === 'j') { e.preventDefault(); act('skip'); }
      else if (e.key === 'ArrowUp' || k === 'd') { e.preventDefault(); act('trash'); }
      else if (e.key === 'ArrowDown' || k === 'k') { e.preventDefault(); act('read'); }
      else if (e.key === 'ArrowLeft' || k === 'z') { e.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, act, undo, previewUrl]);

  if (!items) {
    return (
      <div className="mx-auto max-w-xl animate-pulse rounded-3xl bg-white p-6 shadow-sm ring-1 ring-zinc-950/5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-full bg-zinc-200" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-32 rounded bg-zinc-200" />
            <div className="h-3 w-48 rounded bg-zinc-100" />
          </div>
        </div>
        <div className="mt-5 space-y-2.5">
          <div className="h-3.5 w-full rounded bg-zinc-100" />
          <div className="h-3.5 w-5/6 rounded bg-zinc-100" />
          <div className="h-3.5 w-2/3 rounded bg-zinc-100" />
        </div>
        <div className="mt-5 h-44 w-full rounded-xl bg-zinc-100" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl bg-white p-10 text-center shadow-sm ring-1 ring-zinc-950/5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-50 text-sky-600 ring-1 ring-sky-500/15">
          <Icon name="inbox" className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-lg font-bold tracking-tight text-zinc-950">{t.emptyDeckTitle}</h2>
        <p className="mt-2 text-sm leading-relaxed text-zinc-500">{t.emptyDeckDesc}</p>
        <div className="mt-6 flex items-center justify-center gap-3">
          {stackSize > 0 && (
            <button onClick={undo}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 transition-colors hover:bg-zinc-50">
              <Icon name="undo" className="h-4 w-4" />
              <span>{t.undoLast}</span>
            </button>
          )}
          <button onClick={() => chrome.runtime.sendMessage({ kind: 'start-sync' })}
            className="inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-zinc-800 active:scale-[0.98]">
            <Icon name="sync" className="h-4 w-4" />
            <span>{t.syncBookmarks}</span>
          </button>
        </div>
      </div>
    );
  }

  if (!current) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl bg-white p-10 text-center shadow-sm ring-1 ring-zinc-950/5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/15">
          <Icon name="sparkles" className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-lg font-bold tracking-tight text-zinc-950">{t.roundDoneTitle}</h2>
        <p className="mt-2 text-sm leading-relaxed text-zinc-500">{t.roundDoneDesc}</p>
        {(sessionStats.read > 0 || sessionStats.trash > 0 || sessionStats.skip > 0) && (
          <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl bg-zinc-50 p-3 ring-1 ring-zinc-950/5">
            {ROUND_STATS.map((s) => (
              <div key={s.key}>
                <div className={`text-lg font-bold tabular-nums ${s.color}`}>{sessionStats[s.key]}</div>
                <div className="text-[11px] text-zinc-500">{t[s.label]}</div>
              </div>
            ))}
          </div>
        )}
        <div className="mt-6 flex items-center justify-center gap-3">
          {stackSize > 0 && (
            <button onClick={undo}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 transition-colors hover:bg-zinc-50">
              <Icon name="undo" className="h-4 w-4" />
              <span>{t.undoLast}</span>
            </button>
          )}
          <button onClick={() => load(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-zinc-800 active:scale-[0.98]">
            <span>{t.reloadDeck}</span>
          </button>
        </div>
      </div>
    );
  }

  const hintUi = swipeHint ? SWIPE_UI[swipeHint] : null;
  const dockActions: { label: string; shortcuts: [string, string]; size: 'sm' | 'lg'; icon: IconName; onClick: () => void; color: string; disabled?: boolean }[] = [
    { label: t.actionUndo, shortcuts: ['←', 'Z'], size: 'sm', icon: 'undo', onClick: undo, disabled: stackSize === 0, color: 'border-zinc-200 text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900' },
    { label: t.actionTrash, shortcuts: ['↑', 'D'], size: 'lg', icon: 'trash', onClick: () => act('trash'), color: 'border-rose-200 text-rose-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700' },
    { label: t.actionRead, shortcuts: ['↓', 'K'], size: 'lg', icon: 'check', onClick: () => act('read'), color: 'border-emerald-200 text-emerald-600 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700' },
    { label: t.actionSkip, shortcuts: ['→', 'J'], size: 'sm', icon: 'skip', onClick: () => act('skip'), color: 'border-sky-200 text-sky-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700' },
  ];

  return (
    <div className="select-none">
      <div className="mx-auto mb-4 flex max-w-xl items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-200/80">
          <div className="h-full rounded-full bg-zinc-900 transition-all duration-300" style={{ width: `${Math.round(((pos + 1) / items.length) * 100)}%` }} />
        </div>
        <span className="shrink-0 text-xs font-semibold tabular-nums text-zinc-500">
          {pos + 1} <span className="font-normal text-zinc-400">/ {items.length}</span>
        </span>
      </div>

      <div className="relative mx-auto max-w-xl pb-4">
        {hasThird && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-6 top-5 bottom-0 rounded-3xl bg-white/60 shadow-xs ring-1 ring-zinc-950/[0.04]" />
        )}

        {next && (
          <div key={next.tweetId} aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 bottom-4 overflow-hidden rounded-3xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-zinc-950/[0.05] transition-[transform,opacity] duration-200 ease-out ${
              fly ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-2.5 scale-[0.96] opacity-75'
            }`}>
            <div className={`flex items-start gap-3 transition-opacity duration-200 ${fly ? 'opacity-100' : 'opacity-60'}`}>
              <Avatar src={next.authorAvatar} name={next.authorName} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-bold text-zinc-950">{next.authorName}</div>
                <div className="truncate text-xs text-zinc-500">@{next.authorHandle}</div>
              </div>
            </div>
          </div>
        )}

        <div
          key={current.tweetId}
          ref={cardRef}
          className={`relative cursor-grab overflow-hidden rounded-3xl bg-white shadow-[0_12px_36px_-12px_rgba(15,20,25,0.12),0_2px_8px_-2px_rgba(15,20,25,0.06)] ring-1 ring-zinc-950/[0.07] will-change-transform transition-[transform,opacity] duration-200 active:cursor-grabbing ${hintUi?.ring || ''} ${fly ? `card-fly-${fly}` : ''}`}
          onPointerDown={(e) => {
            if (fly || e.button !== 0) return;
            if ((e.target as HTMLElement | null)?.closest('a, button')) return;
            const sc = scrollRef.current;
            if (sc && sc.scrollHeight > sc.clientHeight) {
              const rect = sc.getBoundingClientRect();
              if (e.clientX >= rect.left + sc.clientWidth && e.clientX <= rect.right) return;
            }
            dragStart.current = { x: e.clientX, y: e.clientY };
            draggingRef.current = false;
            dragPos.current = { x: 0, y: 0 };
          }}
          onPointerMove={(e) => {
            if (!dragStart.current) return;
            const dx = e.clientX - dragStart.current.x;
            const dy = e.clientY - dragStart.current.y;
            if (!draggingRef.current) {
              if (window.getSelection()?.toString()) {
                dragStart.current = null;
                return;
              }
              if (Math.hypot(dx, dy) < 8) return;
              draggingRef.current = true;
              if (cardRef.current) cardRef.current.style.transition = 'none';
              try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
            }
            dragPos.current = { x: dx, y: dy };
            if (!rafId.current) {
              rafId.current = requestAnimationFrame(() => {
                rafId.current = 0;
                if (cardRef.current && dragStart.current && draggingRef.current) {
                  const { x, y } = dragPos.current;
                  cardRef.current.style.transform = `translate3d(${x}px,${y}px,0) rotate(${x / 24}deg)`;
                }
              });
            }
            const nextHint: SwipeHint = Math.abs(dy) >= Math.abs(dx)
              ? (dy < -60 ? 'trash' : dy > 60 ? 'read' : '')
              : (dx > 60 ? 'skip' : dx < -60 && stackSize > 0 ? 'undo' : '');
            setSwipeHint((prev) => (prev === nextHint ? prev : nextHint));
          }}
          onPointerUp={() => {
            const wasDragging = draggingRef.current;
            draggingRef.current = false;
            if (!dragStart.current) return;
            const { x: dx, y: dy } = dragPos.current;
            dragStart.current = null;
            if (!wasDragging) return;
            if (Math.abs(dy) >= Math.abs(dx)) {
              if (dy < -100) act('trash');
              else if (dy > 100) act('read');
              else resetCardTransform(true);
            } else {
              if (dx > 110) act('skip');
              else if (dx < -110 && stackSize > 0) undo();
              else resetCardTransform(true);
            }
          }}
          onPointerCancel={() => {
            const wasDragging = draggingRef.current;
            draggingRef.current = false;
            if (dragStart.current) {
              dragStart.current = null;
              if (wasDragging) resetCardTransform(true);
            }
          }}
        >
          <div ref={scrollRef} onScroll={handleCardScroll} className="card-scroll max-h-[calc(100vh-300px)] min-h-[220px] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <Avatar src={current.authorAvatar} name={current.authorName} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-bold text-zinc-950">{current.authorName}</div>
                <div className="truncate text-xs text-zinc-500">@{current.authorHandle} · {formatTime(current.createdAt)}</div>
              </div>
              {safeHttpUrl(current.tweetUrl) && (
                <a href={safeHttpUrl(current.tweetUrl)!} target="_blank" rel="noreferrer" onPointerDown={(e) => e.stopPropagation()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50/70 px-2.5 py-1 text-xs font-medium text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900">
                  <span>{t.original}</span>
                  <Icon name="externalLink" className="h-3 w-3" />
                </a>
              )}
            </div>

            {hasVisibleText(current.text, current.mediaLinks) && (
              <p className="mt-3.5 whitespace-pre-wrap break-words text-[15px] leading-[1.65] text-zinc-900 select-text">
                <RichText text={current.text} links={current.links} mediaLinks={current.mediaLinks} />
              </p>
            )}
            <MediaGrid urls={current.mediaUrls} onPreview={setPreviewUrl} />
            {current.quoted && <QuotedTweet quoted={current.quoted} onPreview={setPreviewUrl} />}
            {current.card && <LinkCard card={current.card} fallbackUrl={current.tweetUrl} />}
          </div>

          {hintUi && (
            <div className={`pointer-events-none absolute flex items-center gap-1.5 rounded-xl border-[2.5px] bg-white/90 px-3.5 py-1.5 text-base font-extrabold tracking-wide shadow-md backdrop-blur-xs ${hintUi.badge}`}>
              <Icon name={hintUi.icon} className="h-5 w-5" />
              <span>{t[hintUi.label]}</span>
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto mt-5 flex max-w-xl flex-col items-center gap-3.5">
        <div className="flex items-start justify-center gap-3 sm:gap-6">
          {dockActions.map((a) => <ActionButton key={a.icon} {...a} />)}
        </div>
        <p className="text-xs text-zinc-500">{t.dragHint}</p>
      </div>

      <ImageLightbox url={previewUrl} onClose={() => setPreviewUrl(null)} />
    </div>
  );
}

const ActionButton = memo(function ActionButton({
  label, shortcuts: [k1, k2], size, icon, onClick, color, disabled,
}: {
  label: string; shortcuts: [string, string]; size: 'sm' | 'lg'; icon: IconName;
  onClick: () => void; color: string; disabled?: boolean;
}) {
  return (
    <div className={`flex min-w-[72px] flex-col items-center ${disabled ? 'opacity-45' : ''}`}>
      <div className="flex h-16 items-center justify-center">
        <button type="button" onClick={onClick} disabled={disabled} title={`${label} (${k1} / ${k2})`} aria-label={`${label} (${k1} / ${k2})`}
          className={`flex items-center justify-center rounded-full border bg-white shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md active:scale-95 disabled:pointer-events-none ${size === 'lg' ? 'h-16 w-16' : 'h-13 w-13'} ${color}`}>
          <Icon name={icon} className={size === 'lg' ? 'h-6 w-6' : 'h-5 w-5'} />
        </button>
      </div>
      <span className="mt-2 text-sm font-semibold leading-tight text-zinc-800">{label}</span>
      <div className="mt-1 flex items-center gap-1">
        <kbd className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-md border border-zinc-300/90 bg-white px-1.5 font-sans text-xs font-semibold leading-none text-zinc-700 shadow-[0_1px_0_rgba(0,0,0,0.08)]">{k1}</kbd>
        <span aria-hidden="true" className="text-[11px] text-zinc-400">/</span>
        <kbd className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-md border border-zinc-300/90 bg-white px-1.5 font-sans text-xs font-semibold leading-none text-zinc-700 shadow-[0_1px_0_rgba(0,0,0,0.08)]">{k2}</kbd>
      </div>
    </div>
  );
});
