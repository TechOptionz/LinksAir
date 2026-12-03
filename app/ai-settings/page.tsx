import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { sx } from '@/lib/sx';
import { AiSettingsEditor } from '@/components/AiSettingsEditor';

// Private page for the business owner: the knowledge base (prices, services, terms) and the reply rules
// the AI email assistant follows. Reached only through a link that carries the access key (?key=...).
export const metadata: Metadata = {
  title: 'AI reply assistant',
  robots: { index: false, follow: false },
};

export default function AiSettingsPage() {
  return (
    <div>
      <section style={sx('background:#1279BF;color:#fff')}>
        <div style={sx('max-width:1220px;margin:0 auto;padding:18px 20px')}>
          <nav aria-label="Breadcrumb" style={sx('font-size:13px;color:#fff;margin-bottom:4px')}>
            <Link href="/" style={sx('color:#fff')}>Home</Link> / <span style={sx('color:#fff')}>Owner tools</span>
          </nav>
          <h1 style={sx('font-size:clamp(24px,2.6vw,32px);font-weight:800')}>AI reply assistant</h1>
          <p style={sx('font-size:15px;color:#fff;max-width:760px')}>
            An enquiry email arrives, the assistant saves a draft reply from what is written here, and you check it and send it. Nothing is sent on its own.
          </p>
        </div>
      </section>
      <div style={sx('max-width:1220px;margin:0 auto;padding:20px 20px clamp(32px,5vw,64px)')}>
        <Suspense fallback={<p style={sx('color:#5F7187')}>Loading…</p>}>
          <AiSettingsEditor />
        </Suspense>
      </div>
    </div>
  );
}
