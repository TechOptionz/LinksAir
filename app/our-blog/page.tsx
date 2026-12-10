import type { Metadata } from 'next';
import Link from 'next/link';
import { sx } from '@/lib/sx';
import Image from 'next/image';
import { postCards } from '@/lib/content';
import { blur, img } from '@/lib/images';
import { choicesFor } from '@/lib/image-choices';

export const metadata: Metadata = { title: 'Blog' };

export default function BlogIndex() {
  const cards = postCards();
  return (
    <div>
      <section style={sx('background:#1279BF;color:#fff')}>
        <div style={sx('max-width:1220px;margin:0 auto;padding:clamp(32px,5vw,64px) 20px')}>
          <nav aria-label="Breadcrumb" style={sx('font-size:13.5px;color:#fff;margin-bottom:14px')}>
            <Link href="/" style={sx('color:#fff')}>Home</Link> / <span style={sx('color:#fff')}>Blog</span>
          </nav>
          <h1 style={sx('font-size:clamp(30px,4.4vw,52px);font-weight:800;margin-bottom:14px')}>Guides & advice</h1>
          <p style={sx('font-size:clamp(16px,1.5vw,19px);color:#fff;max-width:640px')}>Cost guides, buying advice and safety tips from our air conditioning and electrical team.</p>
        </div>
      </section>
      <div style={sx('max-width:1220px;margin:0 auto;padding:clamp(32px,5vw,64px) 20px;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:18px')}>
        {cards.map((p) => { const photo = img((choicesFor(p.choiceKey) || [p.imgKey])[0]); return (
          <Link key={p.href} href={p.href} className="hv-card" style={sx('background:#fff;border:1px solid #E1E8F0;border-radius:16px;padding:0 0 22px;overflow:hidden;display:flex;flex-direction:column;gap:10px;color:#14263A')}>
            <div style={sx('aspect-ratio:16/9;position:relative;background:#DCE6EF;margin-bottom:6px')}>
              {/* While the client is choosing, the card shows the post's photo 1 */}
              <Image src={photo.src} alt="" fill {...blur(photo)} sizes="(max-width: 699px) 100vw, 390px" style={sx('object-fit:cover')} />
            </div>
            <span style={sx('font-size:13px;color:#5F7187;font-weight:600;padding:0 22px')}>{p.date} · {p.tag}</span>
            <h2 style={sx('font-size:20px;font-weight:700;line-height:1.25;padding:0 22px')}>{p.title}</h2>
            <p style={sx('color:#5B6E82;font-size:15px;flex:1;padding:0 22px')}>{p.excerpt}</p>
            <span style={sx('color:#1279BF;font-weight:700;font-size:15px;padding:0 22px')}>Read article →</span>
          </Link>
        ); })}
      </div>
    </div>
  );
}
