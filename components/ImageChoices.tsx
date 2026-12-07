'use client';

import Image from 'next/image';
import { useRef, useState, type MouseEvent } from 'react';
import type { Img } from '@/lib/images';
import { sx } from '@/lib/sx';

/**
 * TEMPORARY client-review carousel (see lib/image-choices.ts): fills its
 * positioned parent with a scroll-snap strip of candidate photos, numbered so
 * the client can say which one they want. Swipe on touch, arrows on desktop.
 */
export default function ImageChoices({
  images, alt, sizes, label, compact = false, priority = false,
}: { images: Img[]; alt: string; sizes: string; label: string; compact?: boolean; priority?: boolean }) {
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);

  const go = (e: MouseEvent, step: number) => {
    // The carousel can sit inside a card link: arrows must not navigate.
    e.preventDefault();
    e.stopPropagation();
    const el = strip.current;
    if (!el) return;
    const next = (at + step + images.length) % images.length;
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
  };

  const btn = (side: 'left' | 'right') =>
    sx(`position:absolute;top:50%;${side}:${compact ? 4 : 10}px;transform:translateY(-50%);z-index:2;` +
      `width:${compact ? 26 : 38}px;height:${compact ? 26 : 38}px;border-radius:50%;border:0;cursor:pointer;` +
      `background:rgba(255,255,255,.92);color:#14263A;font-size:${compact ? 15 : 20}px;line-height:1;` +
      'box-shadow:0 2px 8px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center');

  return (
    <div style={sx('position:absolute;inset:0')}>
      <div
        ref={strip}
        className="lae-choices"
        onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        style={sx('position:absolute;inset:0;display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none')}
      >
        {images.map((im, i) => (
          <div key={im.src} style={sx('flex:0 0 100%;position:relative;scroll-snap-align:start')}>
            <Image
              src={im.src}
              alt={`${alt} (option ${i + 1})`}
              fill
              priority={priority && i === 0}
              sizes={sizes}
              {...(im.blurDataURL ? { placeholder: 'blur' as const, blurDataURL: im.blurDataURL } : {})}
              style={sx('object-fit:cover')}
            />
          </div>
        ))}
      </div>
      <button type="button" aria-label="Previous photo" onClick={(e) => go(e, -1)} style={btn('left')}>‹</button>
      <button type="button" aria-label="Next photo" onClick={(e) => go(e, 1)} style={btn('right')}>›</button>
      <div style={sx(`position:absolute;top:${compact ? 5 : 10}px;left:${compact ? 5 : 10}px;z-index:2;` +
        `background:#D41920;color:#fff;font-weight:700;border-radius:999px;` +
        `font-size:${compact ? 10 : 12}px;padding:${compact ? '2px 7px' : '4px 10px'}`)}>
        {compact ? `${at + 1}/${images.length}` : `${label}: photo ${at + 1} of ${images.length}`}
      </div>
    </div>
  );
}
