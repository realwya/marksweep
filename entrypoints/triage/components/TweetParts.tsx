import { memo, useEffect, useMemo, useState } from 'react';
import type { BookmarkItem, CardPreview, LinkEntity, TweetContent } from '../../../src/core/types';
import { useI18n } from '../../../src/i18n/react';
import { Icon } from './Icons';

export const safeImageUrl = (url?: string | null): string | null => {
  const trimmed = url?.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' && u.hostname.toLowerCase().endsWith('.twimg.com') ? trimmed : null;
  } catch {
    return null;
  }
};

export const safeHttpUrl = (url?: string | null, fallback?: string | null): string | null => {
  for (const candidate of [url, fallback]) {
    const trimmed = candidate?.trim();
    if (trimmed && /^https?:\/\//i.test(trimmed)) return trimmed;
  }
  return null;
};

const hideOnError = (e: React.SyntheticEvent<HTMLImageElement>) => {
  e.currentTarget.style.display = 'none';
};

export function hasVisibleText(text: string, mediaLinks?: string[]): boolean {
  let rest = text;
  for (const m of mediaLinks || []) if (m) rest = rest.split(m).join('');
  return rest.trim().length > 0;
}

export const RichText = memo(function RichText({
  text, links, mediaLinks,
}: { text: string; links?: LinkEntity[]; mediaLinks?: string[] }) {
  const parsed = useMemo(() => {
    const lks = (links || []).filter((l) => Boolean(l?.url));
    const mls = (mediaLinks || []).filter(Boolean);
    const all = [...new Set([...mls, ...lks.map((l) => l.url)])].sort((a, b) => b.length - a.length);
    if (!all.length) return null;
    const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${all.map(escapeRe).join('|')})`, 'g');
    return { parts: text.split(re), byUrl: new Map(lks.map((l) => [l.url, l])), mediaSet: new Set(mls) };
  }, [text, links, mediaLinks]);

  if (!parsed) return <>{text}</>;
  const { parts, byUrl, mediaSet } = parsed;
  return (
    <>
      {parts.map((p, i) => {
        if (mediaSet.has(p)) return null;
        const l = byUrl.get(p);
        const href = l ? safeHttpUrl(l.expanded) : null;
        return l && href ? (
          <a key={i} href={href} target="_blank" rel="noreferrer" onPointerDown={(e) => e.stopPropagation()}
            className="break-all font-normal text-[#0D74CE] underline-offset-2 hover:text-[#0D74CE]/80 hover:underline">
            {l.display}
          </a>
        ) : <span key={i}>{p}</span>;
      })}
    </>
  );
});

const AVATAR_SIZES = { sm: 'h-5 w-5 text-[10px]', md: 'h-10 w-10 text-xs', lg: 'h-11 w-11 text-sm' };

export const Avatar = memo(function Avatar({
  src, name, size = 'md', lazy = false,
}: { src: string; name: string; size?: 'sm' | 'md' | 'lg'; lazy?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);

  const safeSrc = safeImageUrl(src);
  const cls = AVATAR_SIZES[size];
  if (!safeSrc || failed) {
    return (
      <div className={`flex shrink-0 items-center justify-center rounded-full bg-[#E8E8E8] font-semibold text-[#646464] ring-1 ring-[#D9D9D9]/60 ${cls}`} aria-hidden="true">
        {(name || '?').trim().slice(0, 1).toUpperCase()}
      </div>
    );
  }
  return (
    <img src={safeSrc} referrerPolicy="no-referrer" loading={lazy ? 'lazy' : undefined} decoding="async"
      draggable={false} onError={() => setFailed(true)}
      className={`shrink-0 rounded-full bg-[#F0F0F0] object-cover ring-1 ring-[#D9D9D9]/60 ${cls}`} alt="" />
  );
});

export const MediaGrid = memo(function MediaGrid({
  urls, onPreview,
}: { urls: string[]; onPreview?: (url: string) => void }) {
  const shown = urls.map((u) => safeImageUrl(u)).filter((u): u is string => Boolean(u)).slice(0, 4);
  if (!shown.length) return null;

  const n = shown.length;
  const wrapCls = n === 1
    ? 'mt-3 overflow-hidden rounded-xl border border-[#D9D9D9] bg-[#F0F0F0]'
    : `mt-3 grid grid-cols-2 gap-1 overflow-hidden rounded-xl border border-[#D9D9D9] bg-[#F0F0F0] ${n === 3 ? 'h-64 grid-rows-2' : ''}`;

  return (
    <div className={wrapCls}>
      {shown.map((u, i) => {
        const imgCls = n === 1
          ? 'max-h-80 w-full cursor-zoom-in object-cover transition-transform duration-200 hover:scale-[1.01]'
          : n === 3
            ? `${i === 0 ? 'row-span-2 ' : ''}h-full w-full cursor-zoom-in object-cover`
            : `w-full cursor-zoom-in bg-[#F0F0F0] object-cover ${n === 2 ? 'h-52' : 'h-36'}`;
        return (
          <img key={i} src={u} referrerPolicy="no-referrer" decoding="async" draggable={false}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { if (onPreview) { e.stopPropagation(); onPreview(u); } }}
            className={imgCls} alt="" onError={hideOnError} />
        );
      })}
    </div>
  );
});

export const LinkCard = memo(function LinkCard({
  card, fallbackUrl, compact = false,
}: { card: CardPreview; fallbackUrl: string; compact?: boolean }) {
  const safeThumb = safeImageUrl(card.thumbnail);
  if (!card.title && !safeThumb && !card.description) return null;
  const href = safeHttpUrl(card.url, fallbackUrl);
  const inner = (
    <div className="overflow-hidden rounded-xl border border-[#D9D9D9] bg-[#F9F9F9] transition-colors hover:border-[#CECECE] hover:bg-[#F0F0F0]">
      {safeThumb && (
        <img src={safeThumb} referrerPolicy="no-referrer" decoding="async" draggable={false}
          className={`w-full bg-[#F0F0F0] object-cover ${compact ? 'max-h-36' : 'max-h-44'}`} alt="" onError={hideOnError} />
      )}
      <div className={compact ? 'p-2.5' : 'p-3'}>
        {card.domain && (
          <div className="mb-0.5 flex items-center gap-1 text-[11px] font-medium text-[#646464]">
            <Icon name="link" className="h-3 w-3 shrink-0" />
            <span className="truncate">{card.domain}</span>
          </div>
        )}
        {card.title && <div className={`line-clamp-2 font-semibold text-[#202020] ${compact ? 'text-xs' : 'text-sm'}`}>{card.title}</div>}
        {card.description && (
          <p className={`mt-0.5 line-clamp-2 text-xs text-[#646464] ${compact ? '' : 'leading-relaxed'}`}>{card.description}</p>
        )}
      </div>
    </div>
  );
  if (!href) return <div className={compact ? 'mt-2' : 'mt-3'}>{inner}</div>;
  return (
    <a href={href} target="_blank" rel="noreferrer" onPointerDown={(e) => e.stopPropagation()} className={`${compact ? 'mt-2' : 'mt-3'} block`}>
      {inner}
    </a>
  );
});

export const QuotedTweet = memo(function QuotedTweet({
  quoted, onPreview,
}: { quoted: TweetContent; onPreview?: (url: string) => void }) {
  const { t, formatTime } = useI18n();
  const quotedHref = safeHttpUrl(quoted.tweetUrl);
  return (
    <div onPointerDown={(e) => e.stopPropagation()}
      className="mt-3 rounded-xl border border-[#D9D9D9] bg-[#F9F9F9] p-3.5 transition-colors hover:border-[#CECECE]">
      <div className="flex items-center gap-2">
        <Avatar src={quoted.authorAvatar} name={quoted.authorName} size="sm" />
        <div className="min-w-0 flex-1 truncate">
          <span className="text-[13px] font-semibold text-[#202020]">{quoted.authorName}</span>
          <span className="ml-1.5 text-xs text-[#646464]">@{quoted.authorHandle} · {formatTime(quoted.createdAt)}</span>
        </div>
        {quotedHref && (
          <a href={quotedHref} target="_blank" rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#D9D9D9] bg-white px-2 py-0.5 text-[11px] font-medium text-[#646464] transition-colors hover:bg-[#F0F0F0] hover:text-[#202020]">
            <span>{t.original}</span>
            <Icon name="externalLink" className="h-2.5 w-2.5" />
          </a>
        )}
      </div>
      {hasVisibleText(quoted.text, quoted.mediaLinks) && (
        <p className="mt-2 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-[#202020] select-text">
          <RichText text={quoted.text} links={quoted.links} mediaLinks={quoted.mediaLinks} />
        </p>
      )}
      {quoted.mediaUrls.length > 0 && <MediaGrid urls={quoted.mediaUrls} onPreview={onPreview} />}
      {quoted.card && <LinkCard card={quoted.card} fallbackUrl={quoted.tweetUrl} compact />}
    </div>
  );
});

export const CompactRowAttachments = memo(function CompactRowAttachments({ item }: { item: BookmarkItem }) {
  const { t } = useI18n();
  const safeMedia = item.mediaUrls.map((u) => safeImageUrl(u)).filter((u): u is string => Boolean(u));
  if (!safeMedia.length && !item.card?.title && !item.quoted) return null;
  const cardHref = item.card?.title ? safeHttpUrl(item.card.url, item.tweetUrl) : null;
  const cardBadge = item.card?.title ? (
    <>
      <Icon name="link" className="h-3.5 w-3.5 shrink-0 text-[#646464]" />
      <span className="truncate font-medium text-[#202020]">{item.card.title}</span>
      {item.card.domain && <span className="shrink-0 text-[#646464]">· {item.card.domain}</span>}
    </>
  ) : null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {safeMedia.length > 0 && (
        <div className="flex items-center gap-1.5">
          {safeMedia.slice(0, 3).map((u, i) => (
            <img key={i} src={u} referrerPolicy="no-referrer" loading="lazy" decoding="async"
              className="h-12 w-12 rounded-lg border border-[#D9D9D9] bg-[#F0F0F0] object-cover" alt="" onError={hideOnError} />
          ))}
          {safeMedia.length > 3 && (
            <span className="rounded-md bg-[#F0F0F0] px-1.5 py-0.5 text-[11px] font-medium text-[#646464]">+{safeMedia.length - 3}</span>
          )}
        </div>
      )}
      {cardBadge && (cardHref ? (
        <a href={cardHref} target="_blank" rel="noreferrer"
          className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#D9D9D9] bg-[#F9F9F9] px-2.5 py-1 text-xs text-[#646464] transition-colors hover:border-[#CECECE] hover:bg-[#F0F0F0]">
          {cardBadge}
        </a>
      ) : (
        <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#D9D9D9] bg-[#F9F9F9] px-2.5 py-1 text-xs text-[#646464]">
          {cardBadge}
        </span>
      ))}
      {item.quoted && (
        <span className="inline-flex max-w-full items-center gap-1 rounded-lg bg-[#F0F0F0] px-2 py-1 text-xs text-[#646464]">
          <span className="shrink-0 opacity-75">{t.quote}</span>
          <span className="truncate font-medium text-[#202020]">@{item.quoted.authorHandle}</span>
        </span>
      )}
    </div>
  );
});

export function ImageLightbox({ url, onClose }: { url: string | null; onClose: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    if (!url) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [url, onClose]);

  const safeUrl = safeImageUrl(url);
  if (!safeUrl) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label={t.closePreview}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#202020]/80 p-4 backdrop-blur-xs" onClick={onClose}>
      <button type="button" onClick={onClose} aria-label={t.closePreview}
        className="absolute top-4 right-4 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20">
        <Icon name="close" className="h-5 w-5" />
      </button>
      <img src={safeUrl} referrerPolicy="no-referrer" className="max-h-[88vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
        alt="" onClick={(e) => e.stopPropagation()} />
    </div>
  );
}
