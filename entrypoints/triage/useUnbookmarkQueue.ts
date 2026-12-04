import { useCallback, useEffect, useRef, useState } from 'react';
import Dexie from 'dexie';
import { db } from '../../src/db/db';
import { useI18n } from '../../src/i18n/react';
import {
  COOLDOWN_EVERY, cooldownSeconds, getCredentials, jitter,
  QueueError, queueErrorMessage, sleepAbortable, unbookmarkOne,
} from '../../src/core/unbookmark';

export type QueuePhase = 'idle' | 'running' | 'paused' | 'done';

export interface UnbookmarkQueueState {
  phase: QueuePhase;
  done: number;
  total: number;
  reason: string;
  cooldown: number;
  interrupted: number;
  deletedIds: ReadonlySet<string>;
  startFresh: () => void;
  resume: () => void;
  resumeInterrupted: () => void;
  pause: () => void;
  clearInterrupted: () => void;
  reset: () => void;
}

const EMPTY_SET: ReadonlySet<string> = new Set();

export function useUnbookmarkQueue(): UnbookmarkQueueState {
  const { locale, t, fmt } = useI18n();
  const [phase, setPhase] = useState<QueuePhase>('idle');
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [reason, setReason] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [interrupted, setInterrupted] = useState(0);
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(EMPTY_SET);

  const abortRef = useRef<AbortController | null>(null);
  const stopRef = useRef(false);
  const doneRef = useRef(0);
  const runningLockRef = useRef(false);

  useEffect(() => {
    chrome.storage.local.get('queueProgress').then((s) => {
      const p = s.queueProgress as { active?: boolean; done?: number } | undefined;
      if (p?.active && p.done) setInterrupted(p.done);
    }).catch(() => {});

    return () => {
      stopRef.current = true;
      abortRef.current?.abort();
      if (runningLockRef.current) {
        chrome.storage.local.set({ queueProgress: { active: true, done: doneRef.current } }).catch(() => {});
      }
    };
  }, []);

  const runQueue = useCallback(async () => {
    if (runningLockRef.current) return;
    runningLockRef.current = true;

    try {
      setInterrupted(0);
      setReason('');
      let cred = await getCredentials();
      if (!cred.ct0 || !cred.deleteQueryId) {
        await chrome.runtime.sendMessage({ kind: 'ensure-qid' }).catch(() => {});
        cred = await getCredentials();
      }
      if (!cred.ct0 || !cred.deleteQueryId) {
        setReason(t.errNoCredentials);
        setPhase('paused');
        return;
      }

      const ac = new AbortController();
      abortRef.current = ac;
      stopRef.current = false;
      const runDeleted = new Set<string>();
      setDeletedIds(EMPTY_SET);
      setPhase('running');

      const remaining = await db.bookmarks
        .where('[status+updatedAt]').between(['trash', Dexie.minKey], ['trash', Dexie.maxKey]).toArray();
      let processed = doneRef.current;
      let streak = 0;
      let qidRefreshed = false;
      setTotal(processed + remaining.length);

      for (let i = 0; i < remaining.length; i++) {
        if (ac.signal.aborted || stopRef.current) break;
        const isLast = i === remaining.length - 1;
        const tweetId = remaining[i].tweetId;
        try {
          const res = await unbookmarkOne(tweetId, cred, ac.signal);
          await db.bookmarks.update(tweetId, {
            status: 'deleted_remote',
            updatedAt: Date.now(),
            authorName: '',
            authorHandle: '',
            authorAvatar: '',
            text: '',
            mediaUrls: [],
            tweetUrl: '',
            quoted: null,
            card: null,
            links: [],
            mediaLinks: [],
            skippedAt: undefined,
          });
          runDeleted.add(tweetId);
          setDeletedIds(new Set(runDeleted));
          doneRef.current = ++processed;
          streak++;
          setDone(processed);
          if (processed % 5 === 0 || isLast) {
            chrome.storage.local.set({ queueProgress: { active: true, done: processed } }).catch(() => {});
          }
          if (isLast || ac.signal.aborted || stopRef.current) break;

          if (streak % COOLDOWN_EVERY === 0) {
            const endAt = Date.now() + cooldownSeconds() * 1000;
            while (!ac.signal.aborted && !stopRef.current) {
              const leftMs = endAt - Date.now();
              if (leftMs <= 0) break;
              setCooldown(Math.ceil(leftMs / 1000));
              await sleepAbortable(Math.min(1000, leftMs), ac.signal);
            }
            setCooldown(0);
          } else {
            await sleepAbortable(jitter(res.rateLimitRemaining), ac.signal);
          }
        } catch (e) {
          if (ac.signal.aborted || stopRef.current) break;
          if (e instanceof QueueError && e.code === 'stale-qid' && !qidRefreshed) {
            qidRefreshed = true;
            await chrome.runtime.sendMessage({ kind: 'ensure-qid', force: true }).catch(() => {});
            const nextCred = await getCredentials();
            if (nextCred.ct0 && nextCred.deleteQueryId) {
              cred = nextCred;
              i--;
              continue;
            }
          }
          ac.abort();
          await chrome.storage.local.set({ queueProgress: { active: true, done: processed } }).catch(() => {});
          setReason(e instanceof QueueError ? queueErrorMessage(e.code, locale) : fmt(t.errNetwork, { err: String(e) }));
          setPhase('paused');
          break;
        }
      }

      if (!ac.signal.aborted && !stopRef.current) {
        setPhase('done');
        await chrome.storage.local.set({ queueProgress: { active: false, done: processed } }).catch(() => {});
      }
    } finally {
      runningLockRef.current = false;
    }
  }, [fmt, locale, t.errNetwork, t.errNoCredentials]);

  const startFresh = useCallback(() => {
    if (runningLockRef.current) return;
    doneRef.current = 0;
    setDone(0);
    runQueue();
  }, [runQueue]);

  const resumeInterrupted = useCallback(() => {
    if (runningLockRef.current) return;
    doneRef.current = interrupted;
    setDone(interrupted);
    runQueue();
  }, [interrupted, runQueue]);

  const pause = useCallback(() => {
    abortRef.current?.abort();
    setCooldown(0);
    chrome.storage.local.set({ queueProgress: { active: true, done: doneRef.current } }).catch(() => {});
    setReason(t.errPausedManual);
    setPhase('paused');
  }, [t.errPausedManual]);

  const clearInterrupted = useCallback(() => {
    setInterrupted(0);
    chrome.storage.local.set({ queueProgress: { active: false, done: 0 } }).catch(() => {});
  }, []);

  const reset = useCallback(() => {
    if (runningLockRef.current) return;
    doneRef.current = 0;
    setPhase('idle');
    setDone(0);
    setTotal(0);
    setReason('');
    setCooldown(0);
    setInterrupted(0);
    setDeletedIds(EMPTY_SET);
    chrome.storage.local.set({ queueProgress: { active: false, done: 0 } }).catch(() => {});
  }, []);

  return {
    phase,
    done,
    total,
    reason,
    cooldown,
    interrupted,
    deletedIds,
    startFresh,
    resume: runQueue,
    resumeInterrupted,
    pause,
    clearInterrupted,
    reset,
  };
}
