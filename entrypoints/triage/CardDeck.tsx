import { memo, useCallback, useEffect, useRef, useState } from 'react';
import Dexie from 'dexie';
import { db } from '../../src/db/db';
import type { ActionRecord, BookmarkItem, BookmarkStatus } from '../../src/core/types';
import { useI18n } from '../../src/i18n/react';
import { mergeIncomingDeckItems, orderDeckRows } from '../../src/core/deck-order';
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
  trash: { ring: 'ring-2 ring-[#FDBDBE] border-[#FDBDBE]', badge: 'bottom-5 left-1/2 -translate-x-1/2 border-[#FDBDBE] bg-[#FFF7F7]/95 text-[#CE2C31]', icon: 'trash', label: 'actionTrash' },
  read: { ring: 'ring-2 ring-[#ADDDC0] border-[#ADDDC0]', badge: 'top-5 left-1/2 -translate-x-1/2 border-[#ADDDC0] bg-[#F4FBF6]/95 text-[#218358]', icon: 'check', label: 'actionRead' },
  skip: { ring: 'ring-2 ring-[#ACD8FC] border-[#ACD8FC]', badge: 'top-5 left-5 -rotate-12 border-[#ACD8FC] bg-[#E6F4FE]/95 text-[#0D74CE]', icon: 'skip', label: 'actionSkip' },
  undo: { ring: 'ring-2 ring-[#D9D9D9]', badge: 'top-5 right-5 rotate-12 border-[#D9D9D9] bg-white/95 text-[#646464]', icon: 'undo', label: 'actionUndo' },
};

const ROUND_STATS = [
  { key: 'read', label: 'statRead', color: 'text-[#218358]' },
  { key: 'trash', label: 'statTrash', color: 'text-[#CE2C31]' },
  { key: 'skip', label: 'statSkip', color: 'text-[#0D74CE]' },
] as const;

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
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);

  const itemsRef = useRef<BookmarkItem[] | null>(null);
  const posRef = useRef(0);
  itemsRef.current = items;
  posRef.current = pos;

  const stack = useRef<StackEntry[]>([]);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const undoingRef = useRef(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    setExpanded(false);
    setIsOverflowing(false);
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
    el.classList.remove('is-scrolling');
    if (scrollTimerRef.current !== null) { clearTimeout(scrollTimerRef.current); scrollTimerRef.current = null; }
  }, [current?.tweetId]);

  const checkOverflow = useCallback(() => {
    if (expanded) return;
    const el = scrollRef.current;
    if (!el) return;
    const overflowing = el.scrollHeight > el.clientHeight + 4;
    setIsOverflowing((prev) => (prev === overflowing ? prev : overflowing));
  }, [expanded]);

  useEffect(() => {
    if (!active || expanded || !current) return;
    const el = scrollRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(checkOverflow);
    const ro = new ResizeObserver(() => checkOverflow());
    ro.observe(el);
    if (contentRef.current) ro.observe(contentRef.current);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [active, expanded, current?.tweetId, checkOverflow]);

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
    const countIncreased = prevCount !== undefined
      ? unprocessedCount > prevCount
      : (itemsRef.current?.length ?? 0) === 0;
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
          return mergeIncomingDeckItems(prev, posRef.current, rows, added);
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
      <div className="mx-auto w-full max-w-[592px] animate-pulse rounded-[24px] border border-[#D9D9D9] bg-white p-6 shadow-[0_2px_4px_rgba(0,0,0,0.06)]">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-full bg-[#E8E8E8]" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-32 rounded bg-[#E8E8E8]" />
            <div className="h-3 w-48 rounded bg-[#F0F0F0]" />
          </div>
        </div>
        <div className="mt-5 space-y-2.5">
          <div className="h-3.5 w-full rounded bg-[#F0F0F0]" />
          <div className="h-3.5 w-5/6 rounded bg-[#F0F0F0]" />
          <div className="h-3.5 w-2/3 rounded bg-[#F0F0F0]" />
        </div>
        <div className="mt-5 h-44 w-full rounded-xl bg-[#F0F0F0]" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-lg rounded-[24px] border border-[#D9D9D9] bg-white p-10 text-center shadow-[0_2px_4px_rgba(0,0,0,0.06)]">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#ACD8FC] bg-[#E6F4FE] text-[#0D74CE]">
          <Icon name="inbox" className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-lg font-bold tracking-tight text-[#202020]">{t.emptyDeckTitle}</h2>
        <p className="mt-2 text-sm leading-relaxed text-[#646464]">{t.emptyDeckDesc}</p>
        <div className="mt-6 flex items-center justify-center gap-3">
          {stackSize > 0 && (
            <button type="button" onClick={undo}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-[#D9D9D9] bg-white px-4 text-sm font-normal text-[#646464] transition-colors hover:bg-[#E0E0E0]">
              <Icon name="undo" className="h-4 w-4" />
              <span>{t.undoLast}</span>
            </button>
          )}
          <button type="button" onClick={() => chrome.runtime.sendMessage({ kind: 'start-sync' })}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-[#202020] px-5 text-sm font-normal text-white transition-colors hover:bg-[#646464] active:scale-[0.98]">
            <span>{t.syncBookmarks}</span>
          </button>
        </div>
      </div>
    );
  }

  if (!current) {
    return (
      <div className="mx-auto max-w-lg rounded-[24px] border border-[#D9D9D9] bg-white p-10 text-center shadow-[0_2px_4px_rgba(0,0,0,0.06)]">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#ADDDC0] bg-[#F4FBF6] text-[#218358]">
          <Icon name="sparkles" className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-lg font-bold tracking-tight text-[#202020]">{t.roundDoneTitle}</h2>
        <p className="mt-2 text-sm leading-relaxed text-[#646464]">{t.roundDoneDesc}</p>
        {(sessionStats.read > 0 || sessionStats.trash > 0 || sessionStats.skip > 0) && (
          <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl border border-[#E8E8E8] bg-[#F9F9F9] p-3">
            {ROUND_STATS.map((s) => (
              <div key={s.key}>
                <div className={`text-lg font-bold tabular-nums ${s.color}`}>{sessionStats[s.key]}</div>
                <div className="text-[11px] text-[#646464]">{t[s.label]}</div>
              </div>
            ))}
          </div>
        )}
        <div className="mt-6 flex items-center justify-center gap-3">
          {stackSize > 0 && (
            <button type="button" onClick={undo}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-[#D9D9D9] bg-white px-4 text-sm font-normal text-[#646464] transition-colors hover:bg-[#E0E0E0]">
              <Icon name="undo" className="h-4 w-4" />
              <span>{t.undoLast}</span>
            </button>
          )}
          <button type="button" onClick={() => load(true)}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-[#202020] px-5 text-sm font-normal text-white transition-colors hover:bg-[#646464] active:scale-[0.98]">
            <span>{t.reloadDeck}</span>
          </button>
        </div>
      </div>
    );
  }

  const hintUi = swipeHint ? SWIPE_UI[swipeHint] : null;
  const prevAction = { label: t.actionUndo, shortcuts: ['←', 'Z'] as [string, string], onClick: undo, disabled: stackSize === 0, color: 'border-[#D9D9D9] bg-white text-[#646464] hover:bg-[#E0E0E0]' };
  const deleteAction = { label: t.actionTrash, shortcuts: ['↑', 'D'] as [string, string], onClick: () => act('trash'), color: 'border-[#FDBDBE] bg-[#FFF7F7] text-[#CE2C31] hover:bg-[#FFCDCE]' };
  const readAction = { label: t.actionRead, shortcuts: ['↓', 'K'] as [string, string], onClick: () => act('read'), color: 'border-[#ADDDC0] bg-[#F4FBF6] text-[#218358] hover:bg-[#C4E8D1]' };
  const nextAction = { label: t.actionSkip, shortcuts: ['→', 'J'] as [string, string], onClick: () => act('skip'), color: 'border-[#ACD8FC] bg-[#E6F4FE] text-[#0D74CE] hover:bg-[#C2E5FF]' };

  return (
    <div className="select-none">
      <div className="mx-auto mb-4 flex w-full max-w-[600px] items-center gap-4 sm:mb-[18px] sm:gap-6">
        <div className="h-[6px] flex-1 overflow-hidden rounded-full bg-[#E8E8E8]">
          <div className="h-full rounded-full bg-[#202020] transition-all duration-300" style={{ width: `${Math.round(((pos + 1) / items.length) * 100)}%` }} />
        </div>
        <span className="shrink-0 whitespace-nowrap text-[14px] leading-[18px] tabular-nums text-[#646464]">
          {pos + 1} / {items.length}
        </span>
      </div>

      <div className="relative mx-auto w-full max-w-[592px] pb-[9px]">
        {next && (
          <div key={next.tweetId} aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 bottom-[9px] origin-bottom overflow-hidden rounded-[24px] border border-[#D9D9D9] bg-white p-5 sm:p-6 transition-[transform,opacity] duration-200 ease-out ${
              fly ? 'translate-y-0 scale-100 opacity-100 shadow-[0_2px_4px_rgba(0,0,0,0.15)]' : 'translate-y-[9px] scale-x-[0.9189] scale-y-[0.9423] opacity-70'
            }`}>
            <div className={`flex items-start gap-3 transition-opacity duration-200 ${fly ? 'opacity-100' : 'opacity-0'}`}>
              <Avatar src={next.authorAvatar} name={next.authorName} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-bold text-[#202020]">{next.authorName}</div>
                <div className="truncate text-xs text-[#646464]">@{next.authorHandle}</div>
              </div>
            </div>
          </div>
        )}

        <div
          key={current.tweetId}
          ref={cardRef}
          className={`relative cursor-grab overflow-hidden rounded-[24px] border border-[#D9D9D9] bg-white shadow-[0_2px_4px_rgba(0,0,0,0.15)] will-change-transform transition-[transform,opacity] duration-200 active:cursor-grabbing ${hintUi?.ring || ''} ${fly ? `card-fly-${fly}` : ''}`}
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
          <div
            ref={scrollRef}
            onScroll={handleCardScroll}
            onLoadCapture={checkOverflow}
            className={`min-h-[220px] pt-5 pl-5 sm:pt-6 sm:pl-6 ${
              expanded
                ? 'pr-5 pb-5 sm:pr-6 sm:pb-6'
                : `card-scroll max-h-[min(416px,calc(100vh-340px))] overflow-y-scroll pr-[10px] sm:pr-[14px] ${isOverflowing ? 'pb-14' : 'pb-5 sm:pb-6'}`
            }`}
          >
            <div ref={contentRef}>
              <div className="flex items-start gap-3">
                <Avatar src={current.authorAvatar} name={current.authorName} size="lg" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-bold text-[#202020]">{current.authorName}</div>
                  <div className="truncate text-xs text-[#646464]">@{current.authorHandle} · {formatTime(current.createdAt)}</div>
                </div>
                {safeHttpUrl(current.tweetUrl) && (
                  <a href={safeHttpUrl(current.tweetUrl)!} target="_blank" rel="noreferrer" onPointerDown={(e) => e.stopPropagation()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#D9D9D9] bg-[#F9F9F9] px-2.5 py-1 text-xs font-medium text-[#646464] transition-colors hover:bg-[#F0F0F0] hover:text-[#202020]">
                    <span>{t.original}</span>
                    <Icon name="externalLink" className="h-3 w-3" />
                  </a>
                )}
              </div>

              {hasVisibleText(current.text, current.mediaLinks) && (
                <p className="mt-3.5 whitespace-pre-wrap break-words text-[15px] leading-[1.65] text-[#202020] select-text">
                  <RichText text={current.text} links={current.links} mediaLinks={current.mediaLinks} />
                </p>
              )}
              <MediaGrid urls={current.mediaUrls} onPreview={setPreviewUrl} />
              {current.quoted && <QuotedTweet quoted={current.quoted} onPreview={setPreviewUrl} />}
              {current.card && <LinkCard card={current.card} fallbackUrl={current.tweetUrl} />}
            </div>

            {expanded && isOverflowing && (
              <div className="mt-4 flex justify-center border-t border-[#E8E8E8] pt-3">
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    setExpanded(false);
                    scrollRef.current?.scrollTo({ top: 0 });
                  }}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-[#D9D9D9] bg-white px-3 text-xs font-medium text-[#646464] transition-colors hover:bg-[#F0F0F0] hover:text-[#202020]"
                >
                  <span>{t.collapseCard}</span>
                  <Icon name="chevronUp" className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {!expanded && isOverflowing && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-center bg-gradient-to-t from-white via-white/95 to-transparent pt-8 pb-3">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setExpanded(true)}
                className="pointer-events-auto inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-[#D9D9D9] bg-white px-3 text-xs font-medium text-[#646464] shadow-xs transition-colors hover:bg-[#F0F0F0] hover:text-[#202020]"
              >
                <span>{t.expandCard}</span>
                <Icon name="chevronDown" className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {hintUi && (
            <div className={`pointer-events-none absolute flex items-center gap-1.5 rounded-full border-2 px-4 py-1.5 text-sm font-bold tracking-wide shadow-md backdrop-blur-xs ${hintUi.badge}`}>
              <Icon name={hintUi.icon} className="h-4 w-4" />
              <span>{t[hintUi.label]}</span>
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto mt-7 flex w-full max-w-[592px] items-center justify-center sm:mt-[39px]">
        <div className="flex items-center justify-center gap-2 sm:gap-4">
          <ActionButton {...prevAction} />
          <div className="flex flex-col items-center gap-7 sm:gap-12">
            <ActionButton {...deleteAction} />
            <ActionButton {...readAction} />
          </div>
          <ActionButton {...nextAction} />
        </div>
      </div>

      <ImageLightbox url={previewUrl} onClose={() => setPreviewUrl(null)} />
    </div>
  );
}

const ActionButton = memo(function ActionButton({
  label, shortcuts: [k1, k2], onClick, color, disabled,
}: {
  label: string; shortcuts: [string, string]; onClick: () => void; color: string; disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={`${label} (${k1} / ${k2})`}
      aria-label={`${label} (${k1} / ${k2})`}
      className={`flex h-10 w-[104px] shrink-0 cursor-pointer items-center justify-between rounded-full border px-2.5 text-[14px] font-normal leading-[18px] transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#202020]/20 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45 sm:w-[120px] sm:px-4 ${color}`}
    >
      <span className="whitespace-nowrap">{label}</span>
      <span className="font-keycap inline-flex h-5 min-w-[32px] shrink-0 items-center justify-center gap-[1px] whitespace-nowrap rounded-[2px] border border-[#D9D9D9] bg-white px-1 text-[12px] leading-4 text-[#646464] shadow-[inset_0_-2px_0_#D9D9D9]">
        <span>{k1}</span>
        <span aria-hidden="true" className="text-[8px] leading-[10px] text-black/30">/</span>
        <span>{k2}</span>
      </span>
    </button>
  );
});
