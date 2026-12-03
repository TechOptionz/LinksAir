'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { sx } from '@/lib/sx';
import { AI_SETTINGS_API } from '@/lib/site';
import { DocKey, Options, Part, Split, joinDoc, newId, numberOf, readOptions, splitDoc, titleProblem } from '@/lib/aiDocs';
import { MarkdownEditor } from './MarkdownEditor';

type Doc = { content: string; updated_at: string; updated_by: string };
// `settings` is only sent by a server that supports switches, signature and adding/removing sections
type Docs = Record<DocKey, Doc> & { settings?: Doc };
type AnyDoc = DocKey | 'settings';
type Version = { content: string; updated_at: string; updated_by: string; replaced_at: string };
type LogRow = { at: string; mailbox: string; from: string; subject: string; status: string; reply: string };
type TestResult = { status: string; why?: string; service?: string; missing_info?: string; reply_subject?: string; reply_body?: string };

// The knowledge base and reply rules are one markdown document each, cut into sections by lib/aiDocs.ts.
// Each section is edited on its own, then the whole document is put back together and saved, so the
// assistant's workflow keeps reading one document per kind.
const NEEDS_ANSWER = /\b(CONFIRM|TBC)\b/g;

const KB_HINTS: Record<string, string> = {
  '1': 'Phone numbers, licences, service areas and hours the assistant may mention.',
  '2': 'What you offer and what you do not. The assistant only quotes for work listed here.',
  '3': 'The only prices the assistant will ever give. Keep this current.',
  '4': 'Past jobs, as a reference for your team.',
  '5': 'What the assistant asks a customer for before it can price a job.',
  '6': 'Quote terms, deposit, payment and warranty.',
  '7': 'Notes for your team. Reply style is set under "How replies are written".',
  '8': 'Systems your team uses.',
  '9': 'Questions still to settle. When a price is decided, write it into the price list and delete the question.',
};
const TITLES: Record<AnyDoc, string> = { kb: 'Business facts & prices', rules: 'How replies are written', settings: 'Signature & reply options' };
// above this the free AI plan starts refusing requests
const LONG_FOR_AI = 20000;
const INTROS: Record<DocKey, string> = {
  kb: 'Facts about the business. Sections marked "read by the assistant" are what it quotes from.',
  rules: 'The instructions the assistant follows for every reply: what counts as an enquiry, the writing style, price rules and example replies.',
};

const CARD = sx('background:#fff;border:1px solid #E1E8F0;border-radius:16px;padding:22px;box-shadow:0 8px 24px rgba(8,30,55,.06)');
const INPUT = sx('padding:11px 13px;border:1px solid #D4DEE8;border-radius:10px;width:100%;background:#fff;color:#14263A');
const TA = sx('padding:13px 14px;border:1px solid #D4DEE8;border-radius:10px;width:100%;background:#fff;color:#14263A;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13.5px;line-height:1.55;resize:vertical;min-height:160px');
const BTN = sx('background:#E32027;color:#fff;border:0;border-radius:12px;padding:12px 20px;font-family:var(--font-heading);font-weight:700;font-size:15px;cursor:pointer');
const BTN_BLUE = sx('background:#1279BF;color:#fff;border:0;border-radius:12px;padding:12px 20px;font-family:var(--font-heading);font-weight:700;font-size:15px;cursor:pointer');
const BTN_OFF = sx('background:#E1E8F0;color:#5F7187;border:0;border-radius:12px;padding:12px 20px;font-family:var(--font-heading);font-weight:700;font-size:15px;cursor:default');
const LINK_BTN = sx('background:none;border:0;padding:0;color:#5F7187;font-size:13px;cursor:pointer;text-decoration:underline');
const LABEL = sx('font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#5F7187');

const needsAnswer = (text: string) => (text.match(NEEDS_ANSWER) || []).length;
// price list check: a table cell in a column headed "price" or "$" should contain a number
function emptyPriceCells(body: string): number {
  let count = 0;
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i]) || !/^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '')) continue;
    const cols = lines[i].split('|').map((c) => c.trim());
    const priceCols = cols.map((c, k) => (/price|\$|cost|install/i.test(c) ? k : -1)).filter((k) => k >= 0);
    if (!priceCols.length) continue;
    for (let r = i + 2; r < lines.length && /^\s*\|/.test(lines[r]); r++) {
      const cells = lines[r].split('|').map((c) => c.trim());
      for (const k of priceCols) if (cells[k] !== undefined && !/\d|n\/a|tbc|confirm|from|ask|quote|poa/i.test(cells[k])) count++;
    }
  }
  return count;
}

type Drafts = Partial<Record<DocKey, { base: string; split: Split; touched: string[]; reshaped: boolean }>> & { settings?: { base: string; value: Options } };

type Tab = 'kb' | 'rules' | 'settings' | 'test' | 'log';
const TAB_NAMES: Record<Tab, string> = { kb: 'Prices & facts', rules: 'Reply rules', settings: 'Signature', test: 'Try it', log: 'Recent drafts' };

export function AiSettingsEditor() {
  const key = useSearchParams().get('key') ?? '';
  const url = key ? `${AI_SETTINGS_API.replace(/\/$/, '')}/linksair-ai-${key}` : '';
  const draftsKey = `linksair-ai-drafts2-${key.slice(0, 8)}`;
  const [docs, setDocs] = useState<Docs | null>(null);
  const [kb, setKb] = useState<Split>({ preamble: '', parts: [] });
  const [rules, setRules] = useState<Split>({ preamble: '', parts: [] });
  const [name, setName] = useState('');
  const [status, setStatus] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [asText, setAsText] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<{ doc: DocKey; part: Part; versions: Version[] } | null>(null);
  const [docHistory, setDocHistory] = useState<{ doc: AnyDoc; versions: Version[] } | null>(null);
  // sections added, deleted or moved but not yet saved
  const [reshaped, setReshaped] = useState<Set<DocKey>>(new Set());
  const [options, setOptions] = useState<Options>({ signature: '', remove_apostrophes: true });
  const [optionsDirty, setOptionsDirty] = useState(false);
  const full = !!docs?.settings;
  const [tab, setTab] = useState<Tab>('kb');
  // the last deleted section, so it can be put straight back
  const [deleted, setDeleted] = useState<{ doc: DocKey; part: Part; index: number; wasTouched: boolean } | null>(null);
  const [test, setTest] = useState<{ text: string; result: TestResult | null; busy: boolean }>({ text: '', result: null, busy: false });
  const [log, setLog] = useState<LogRow[] | null>(null);
  const [restoredDrafts, setRestoredDrafts] = useState(0);

  const fetchDocs = useCallback(async (): Promise<Docs> => {
    const r = await fetch(`${url}?format=json`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${r.status}`);
    return (await r.json()) as Docs;
  }, [url]);

  // server text, then any unsaved edits kept in this browser from a previous visit
  const show = useCallback((d: Docs, drafts: Drafts) => {
    const v2 = !!d.settings;
    const ids = new Set<string>();
    const moved = new Set<DocKey>();
    let dropped = false;
    const load = (doc: DocKey): Split => {
      const server = splitDoc(d[doc].content, doc, v2);
      const draft = drafts[doc];
      if (!draft) return server;
      if (draft.base !== d[doc].updated_at) {
        // saved by someone since: keep their layout and bring back only the text typed here
        const parts = server.parts.map((p) => {
          const mine = draft.split.parts.find((m) => draft.touched.includes(m.id) && m.title === p.title);
          if (!mine) return p;
          ids.add(p.id);
          return { ...p, body: mine.body };
        });
        if (ids.size < draft.touched.length) dropped = true;
        return { ...server, parts };
      }
      for (const id of draft.touched) ids.add(id);
      if (draft.reshaped) moved.add(doc);
      return draft.split;
    };
    setDocs(d);
    setKb(load('kb'));
    setRules(load('rules'));
    const mine = v2 && drafts.settings && drafts.settings.base === d.settings!.updated_at ? drafts.settings.value : null;
    setOptions(mine ?? readOptions(d.settings?.content ?? ''));
    setOptionsDirty(!!mine);
    setTouched(ids);
    setReshaped(moved);
    setRestoredDrafts(ids.size + moved.size + (mine ? 1 : 0));
    if (ids.size) setOpen((o) => new Set([...o, ...ids]));
    if (dropped) setStatus({ text: 'Someone saved since your last visit, so some of your unsaved changes could not be brought back.', ok: false });
  }, []);

  useEffect(() => {
    if (!url) return;
    let active = true;
    fetchDocs()
      .then((d) => {
        if (!active) return;
        let drafts: Drafts = {};
        try {
          drafts = JSON.parse(localStorage.getItem(draftsKey) || '{}') as Drafts;
        } catch {}
        show(d, drafts);
        setName(localStorage.getItem('linksair-ai-name') || '');
        const wanted = window.location.hash.slice(1);
        if (wanted in TAB_NAMES) setTab(wanted as Tab);
      })
      .catch(() => {
        if (active) setStatus({ text: 'Could not load the settings. Check the link is the one you were given.', ok: false });
      });
    fetch(`${url}?format=log`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: LogRow[]) => {
        if (active) setLog(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (active) setLog([]);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, fetchDocs, show, draftsKey]);

  const isDirty = (part: Part) => touched.has(part.id);
  const docDirty = (doc: DocKey) => reshaped.has(doc) || (doc === 'kb' ? kb : rules).parts.some((p) => touched.has(p.id));
  const pending = touched.size + reshaped.size + (optionsDirty ? 1 : 0);

  // unsaved edits survive a refresh or a dropped connection; leaving the page warns
  useEffect(() => {
    if (!docs) return;
    try {
      const drafts: Drafts = {};
      for (const [doc, split] of [['kb', kb], ['rules', rules]] as const) {
        const mine = split.parts.filter((p) => touched.has(p.id)).map((p) => p.id);
        if (mine.length || reshaped.has(doc)) drafts[doc] = { base: docs[doc].updated_at, split, touched: mine, reshaped: reshaped.has(doc) };
      }
      if (optionsDirty && docs.settings) drafts.settings = { base: docs.settings.updated_at, value: options };
      if (Object.keys(drafts).length) localStorage.setItem(draftsKey, JSON.stringify(drafts));
      else localStorage.removeItem(draftsKey);
    } catch {}
  }, [docs, kb, rules, touched, reshaped, options, optionsDirty, draftsKey]);
  useEffect(() => {
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);
  useEffect(() => {
    try {
      localStorage.setItem('linksair-ai-name', name);
    } catch {}
  }, [name]);

  const partsOf = (doc: DocKey) => (doc === 'kb' ? kb : rules);
  const setterOf = (doc: DocKey) => (doc === 'kb' ? setKb : setRules);

  const post = async (doc: AnyDoc, content: string) => {
    const base = docs?.[doc];
    if (!url || !base) throw new Error('The page has not loaded.');
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, doc, content, updated_by: name.trim() || 'owner', expected_updated_at: base.updated_at }),
    });
    const d = (await r.json()) as { ok?: boolean; error?: string; updated_at?: string; updated_by?: string };
    if (!r.ok || !d.ok) {
      if (d.error === 'changed') {
        throw new Error(`${d.updated_by || 'Someone'} saved "${TITLES[doc]}" at ${d.updated_at} after you opened this page. Reload to see their version, then make your change again.`);
      }
      throw new Error(d.error ?? `${r.status}`);
    }
    const fresh = await fetchDocs();
    setDocs(fresh);
    return fresh;
  };
  const clearMarks = (doc: DocKey, split: Split) => {
    setTouched((t) => {
      const n = new Set(t);
      for (const id of [...n]) if (id.startsWith(`${doc}-`) || split.parts.some((p) => p.id === id)) n.delete(id);
      return n;
    });
    setDeleted((d) => (d?.doc === doc ? null : d));
    setReshaped((r) => {
      const n = new Set(r);
      n.delete(doc);
      return n;
    });
  };
  const savedNote = (label: string) => setStatus({ text: `${label} saved. The next email the assistant answers will use it.`, ok: true });

  const saveDoc = async (doc: DocKey, label: string) => {
    const split = partsOf(doc);
    const problem = full ? titleProblem(split) : null;
    if (problem) throw new Error(problem);
    await post(doc, joinDoc(split, doc, full));
    clearMarks(doc, split);
    savedNote(label);
  };
  const saveOptions = async () => {
    await post('settings', JSON.stringify(options));
    setOptionsDirty(false);
    savedNote('Signature and reply options');
  };

  const attempt = async (id: string, work: () => Promise<void>) => {
    setBusy(id);
    setStatus(null);
    try {
      await work();
    } catch (e) {
      setStatus({ text: `Not saved: ${e instanceof Error ? e.message : 'unknown error'}`, ok: false });
    } finally {
      setBusy(null);
    }
  };
  const save = async (doc: DocKey, part: Part) => {
    if (doc === 'kb' && (numberOf(part) === '3' || /price/i.test(part.title))) {
      const n = emptyPriceCells(part.body);
      if (n && !window.confirm(`${n} price cell${n > 1 ? 's look' : ' looks'} empty or has no number. Save anyway?`)) return;
    }
    await attempt(part.id, () => saveDoc(doc, `"${part.title}"`));
  };
  const saveAll = () =>
    attempt('all', async () => {
      for (const doc of ['kb', 'rules'] as DocKey[]) if (docDirty(doc)) await saveDoc(doc, TITLES[doc]);
      if (optionsDirty) await saveOptions();
    });
  const discard = () => {
    if (!docs || !window.confirm('Throw away all unsaved changes and go back to what is saved?')) return;
    void attempt('all', async () => {
      show(await fetchDocs(), {});
      setDeleted(null);
    });
  };

  const update = (doc: DocKey, id: string, change: Partial<Part>) => {
    setterOf(doc)((s) => ({ ...s, parts: s.parts.map((p) => (p.id === id ? { ...p, ...change } : p)) }));
    setTouched((t) => (t.has(id) ? t : new Set(t).add(id)));
  };
  const reshape = (doc: DocKey, parts: Part[]) => {
    setterOf(doc)((s) => ({ ...s, parts }));
    setReshaped((r) => new Set(r).add(doc));
  };
  const addSection = (doc: DocKey) => {
    const parts = partsOf(doc).parts;
    let title = 'New section';
    for (let n = 2; parts.some((p) => p.title === title); n++) title = `New section ${n}`;
    const part: Part = { id: newId(doc), prefix: '', title, heading: `## ${title}`, body: '', ai: true };
    reshape(doc, [...parts, part]);
    setOpen((o) => new Set(o).add(part.id));
    setQuery('');
    window.setTimeout(() => {
      const el = document.getElementById(part.id);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el?.querySelector('input')?.select();
    }, 50);
  };
  const move = (doc: DocKey, index: number, by: number) => {
    const parts = [...partsOf(doc).parts];
    const [part] = parts.splice(index, 1);
    parts.splice(index + by, 0, part);
    reshape(doc, parts);
  };
  const remove = (doc: DocKey, part: Part) => {
    setDeleted({ doc, part, index: partsOf(doc).parts.findIndex((p) => p.id === part.id), wasTouched: touched.has(part.id) });
    reshape(doc, partsOf(doc).parts.filter((p) => p.id !== part.id));
    setTouched((t) => {
      const n = new Set(t);
      n.delete(part.id);
      return n;
    });
  };
  const undoRemove = () => {
    if (!deleted) return;
    const parts = [...partsOf(deleted.doc).parts];
    parts.splice(deleted.index, 0, deleted.part);
    reshape(deleted.doc, parts);
    if (deleted.wasTouched) setTouched((t) => new Set(t).add(deleted.part.id));
    setDeleted(null);
  };
  const toggleIn = (set: Set<string>, id: string) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  };

  const loadVersions = async (doc: AnyDoc) => {
    const r = await fetch(`${url}?format=history&doc=${doc}`, { cache: 'no-store' });
    const versions = (await r.json()) as Version[];
    // the first ever save of a document keeps an empty "previous version": nothing to go back to
    return Array.isArray(versions) ? versions.filter((v) => v.content.trim()) : [];
  };
  const openHistory = async (doc: DocKey, part: Part) => {
    try {
      setHistory({ doc, part, versions: await loadVersions(doc) });
    } catch {
      setStatus({ text: 'Could not load the history.', ok: false });
    }
  };
  const openDocHistory = async (doc: AnyDoc) => {
    try {
      setDocHistory({ doc, versions: await loadVersions(doc) });
    } catch {
      setStatus({ text: 'Could not load the history.', ok: false });
    }
  };
  const sectionIn = (v: Version, doc: DocKey, title: string) => splitDoc(v.content, doc, full).parts.find((p) => p.title === title);
  const restore = async (v: Version) => {
    if (!history) return;
    const { doc, part } = history;
    const old = sectionIn(v, doc, part.title);
    if (!old) return;
    if (!window.confirm(`Put back "${part.title}" as it was before ${v.replaced_at} (saved by ${v.updated_by || 'unknown'})?`)) return;
    const s = partsOf(doc);
    const next = { ...s, parts: s.parts.map((p) => (p.id === part.id ? { ...p, body: old.body, ai: old.ai } : p)) };
    setHistory(null);
    await attempt(part.id, async () => {
      await post(doc, joinDoc(next, doc, full));
      setterOf(doc)(next);
      clearMarks(doc, next);
      savedNote(`"${part.title}" restored and`);
    });
  };
  // the whole document exactly as it was, including deleted, renamed and moved sections
  const restoreAll = async (v: Version) => {
    if (!docHistory) return;
    const { doc } = docHistory;
    const unsavedHere = doc === 'settings' ? optionsDirty : docDirty(doc);
    if (!window.confirm(`Go back to "${TITLES[doc]}" as it was before ${v.replaced_at}?${unsavedHere ? ' Your unsaved changes here will be lost.' : ''} The current version is kept in the history.`)) return;
    setDocHistory(null);
    await attempt('all', async () => {
      const fresh = await post(doc, v.content);
      if (doc === 'settings') {
        setOptions(readOptions(v.content));
        setOptionsDirty(false);
      } else {
        const split = splitDoc(fresh[doc].content, doc, full);
        setterOf(doc)(split);
        clearMarks(doc, partsOf(doc));
      }
      savedNote(`Earlier version of "${TITLES[doc]}" restored and`);
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (pending && busy === null) void saveAll();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    if (!status?.ok) return;
    const t = window.setTimeout(() => setStatus(null), 6000);
    return () => window.clearTimeout(t);
  }, [status]);

  const tabBar = useRef<HTMLDivElement>(null);
  const goTo = (next: Tab) => {
    setTab(next);
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${next}`);
    const top = (tabBar.current?.offsetTop ?? 0) - 72;
    if (window.scrollY > top) window.scrollTo({ top });
  };
  const jumpTo = (next: Tab, id: string) => {
    setTab(next);
    setOpen((o) => new Set(o).add(id));
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const runTest = async () => {
    if (!test.text.trim()) return;
    setTest((t) => ({ ...t, busy: true, result: null }));
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, action: 'test', email_text: test.text, subject: 'Enquiry' }) });
      const d = (await r.json()) as TestResult & { error?: string };
      setTest((t) => ({ ...t, busy: false, result: d.error ? { status: 'failed', why: d.error } : d }));
    } catch (e) {
      setTest((t) => ({ ...t, busy: false, result: { status: 'failed', why: e instanceof Error ? e.message : 'unknown error' } }));
    }
  };

  const q = query.trim().toLowerCase();
  const matches = (p: Part) => !q || p.title.toLowerCase().includes(q) || p.body.toLowerCase().includes(q);
  const countIn = (p: Part) => (q ? (p.body.toLowerCase().split(q).length - 1) + (p.title.toLowerCase().includes(q) ? 1 : 0) : 0);

  if (!url) return <p style={sx('color:#C4161C')}>This page needs the private link you were given (it ends with ?key=…).</p>;
  if (!docs) return <p style={sx(status && !status.ok ? 'color:#C4161C' : 'color:#5F7187')}>{status?.text ?? 'Loading…'}</p>;

  const groups = (['kb', 'rules'] as DocKey[]).map((doc) => ({ doc, title: TITLES[doc], intro: INTROS[doc], parts: partsOf(doc).parts, meta: docs[doc] }));
  const aiLength = [...kb.parts, ...rules.parts].reduce((n, p) => n + (p.ai ? p.body.length : 0), 0);
  const questionAt = kb.parts.find((p) => needsAnswer(p.body))?.id;
  const openQuestions = kb.parts.reduce((n, p) => n + needsAnswer(p.body), 0);

  const card = (doc: DocKey, part: Part, index: number, total: number) => {
    const num = numberOf(part);
    const usedByAi = part.ai;
    const hint = doc === 'kb' ? KB_HINTS[num] : undefined;
    const dirty = isDirty(part);
    const text = asText.has(part.id);
    const isOpen = open.has(part.id) || !!q;
    const answers = needsAnswer(part.body);
    const rows = Math.min(40, Math.max(8, part.body.split('\n').length + 1));
    return (
      <article id={part.id} key={part.id} style={{ ...CARD, scrollMarginTop: 140, display: matches(part) ? undefined : 'none' }}>
        <div role="button" tabIndex={0} aria-expanded={isOpen} onClick={() => setOpen((o) => toggleIn(o, part.id))} onKeyDown={(e) => e.key === 'Enter' && setOpen((o) => toggleIn(o, part.id))}
          style={sx('display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap;cursor:pointer')}>
          <span style={sx(`width:34px;height:34px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;font-family:var(--font-heading);font-weight:700;font-size:14px;flex-shrink:0;background:${usedByAi ? '#1279BF' : '#EEF3F8'};color:${usedByAi ? '#fff' : '#5F7187'}`)}>
            {index + 1}
          </span>
          <div style={sx('flex:1;min-width:200px')}>
            <h3 style={sx('font-size:19px;font-weight:700;color:#14263A')}>{part.title || '(no name)'}</h3>
            {hint ? <p style={sx('font-size:14px;color:#5B6E82;margin-top:3px')}>{hint}</p> : null}
          </div>
          <div style={sx('display:flex;gap:6px;flex-wrap:wrap;align-items:center')}>
            {answers ? <span style={sx('font-size:11px;letter-spacing:.06em;text-transform:uppercase;padding:6px 10px;border-radius:999px;background:#FFF1D6;color:#8A5A00;font-weight:700')}>{answers} need{answers === 1 ? 's' : ''} your answer</span> : null}
            {q && countIn(part) ? <span style={sx('font-size:11px;padding:6px 10px;border-radius:999px;background:#EAF7DC;color:#386A0A;font-weight:700')}>{countIn(part)} match{countIn(part) === 1 ? '' : 'es'}</span> : null}
            {dirty ? <span style={sx('font-size:11px;letter-spacing:.06em;text-transform:uppercase;padding:6px 10px;border-radius:999px;background:#FDE8E8;color:#C4161C;font-weight:700')}>Unsaved</span> : null}
            <span style={sx(`font-size:11px;letter-spacing:.08em;text-transform:uppercase;padding:6px 10px;border-radius:999px;white-space:nowrap;background:${usedByAi ? '#EAF7DC' : '#EEF3F8'};color:${usedByAi ? '#386A0A' : '#5F7187'}`)}>
              {usedByAi ? 'Read by the assistant' : 'For your team'}
            </span>
            <span aria-hidden style={sx(`color:#5F7187;font-size:18px;transition:transform .2s;transform:rotate(${isOpen ? 90 : 0}deg)`)}>›</span>
          </div>
        </div>
        {isOpen ? (
          <div style={sx('margin-top:14px')}>
            {full ? (
              <div style={sx('display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:12px')}>
                <label style={sx('display:flex;gap:8px;align-items:center;flex:1;min-width:240px;font-size:13px;color:#5F7187')}>
                  Name
                  <input style={INPUT} value={part.title} maxLength={120} onChange={(e) => update(doc, part.id, { title: e.target.value.replace(/\n/g, ' ') })} />
                </label>
                {doc === 'kb' ? (
                  <label style={sx('display:flex;gap:8px;align-items:center;font-size:14px;color:#14263A;cursor:pointer')}>
                    <input type="checkbox" checked={part.ai} onChange={(e) => update(doc, part.id, { ai: e.target.checked })} />
                    Assistant reads this section
                  </label>
                ) : null}
              </div>
            ) : null}
            {text ? (
              <textarea style={TA} rows={rows} spellCheck={false} value={part.body} onChange={(e) => update(doc, part.id, { body: e.target.value })} aria-label={part.title} />
            ) : (
              <MarkdownEditor value={part.body} onChange={(md) => update(doc, part.id, { body: md })} label={part.title} />
            )}
            <div style={sx('display:flex;align-items:center;gap:14px;margin-top:12px;flex-wrap:wrap')}>
              <button type="button" className={dirty ? 'hv-redd' : undefined} style={(dirty || reshaped.has(doc)) && busy === null ? BTN : BTN_OFF} disabled={busy !== null || !(dirty || reshaped.has(doc))} onClick={() => void save(doc, part)}>
                {busy === part.id ? 'Saving…' : dirty || reshaped.has(doc) ? 'Save changes' : 'Saved'}
              </button>
              <button type="button" onClick={() => void openHistory(doc, part)} style={LINK_BTN}>History</button>
              {full ? (
                <>
                  <button type="button" disabled={index === 0} onClick={() => move(doc, index, -1)} style={{ ...LINK_BTN, opacity: index === 0 ? 0.4 : 1 }}>Move up</button>
                  <button type="button" disabled={index === total - 1} onClick={() => move(doc, index, 1)} style={{ ...LINK_BTN, opacity: index === total - 1 ? 0.4 : 1 }}>Move down</button>
                  {total > 1 ? <button type="button" onClick={() => remove(doc, part)} style={{ ...LINK_BTN, color: '#C4161C' }}>Delete</button> : null}
                </>
              ) : null}
              <button type="button" onClick={() => setAsText((t) => toggleIn(t, part.id))} style={{ ...LINK_BTN, marginLeft: 'auto' }}>
                {text ? 'Back to the editor' : 'Edit as text'}
              </button>
            </div>
          </div>
        ) : null}
      </article>
    );
  };

  return (
    <div>
      {/* tabs stay at the top of the screen */}
      <div ref={tabBar} />
      <div role="tablist" aria-label="Settings" className="lae-ai-tabs">
        {(Object.keys(TAB_NAMES) as Tab[]).filter((t) => full || t !== 'settings').map((t) => {
          const dirty = t === 'kb' || t === 'rules' ? docDirty(t) : t === 'settings' && optionsDirty;
          const found = q && (t === 'kb' || t === 'rules') ? partsOf(t).parts.filter(matches).length : null;
          return (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => goTo(t)} className="lae-ai-tab">
              {TAB_NAMES[t]}
              {found !== null ? <span className="lae-ai-count">{found}</span> : null}
              {dirty ? <i title="Unsaved changes" style={sx('width:8px;height:8px;border-radius:50%;background:#E32027;display:inline-block')} /> : null}
            </button>
          );
        })}
      </div>

      <div className="lae-ai-grid">
        <aside className="lae-ai-aside" hidden={tab === 'test' || tab === 'log'}>
          <label style={{ ...CARD, display: 'grid', gap: 6 }}>
            <span style={LABEL}>Your name</span>
            <input style={INPUT} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Zam" />
            <small style={sx('font-size:12.5px;color:#5F7187')}>Shown as who last changed a section</small>
          </label>
          <label style={{ ...CARD, display: tab === 'settings' ? 'none' : 'grid', gap: 6 }}>
            <span style={LABEL}>Find</span>
            <input style={INPUT} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. 2.5kW, bracket, Logan" />
            {q ? <small style={sx('font-size:12.5px;color:#5F7187')}>{[...kb.parts, ...rules.parts].filter(matches).length} section(s) mention it. The tabs show where.</small> : null}
          </label>
          {openQuestions ? (
            <a href={`#${questionAt}`} onClick={(e) => { e.preventDefault(); if (questionAt) jumpTo('kb', questionAt); }} style={{ ...CARD, padding: '14px 16px', background: '#FFF8EA', borderColor: '#F3D9A4', color: '#8A5A00', fontWeight: 700, fontSize: 14 }}>
              {openQuestions} item{openQuestions === 1 ? '' : 's'} marked CONFIRM / TBC need your answer →
            </a>
          ) : null}
          {groups.filter((g) => g.doc === tab).map((g) => (
            <nav key={g.doc} aria-label={g.title} style={{ ...CARD, padding: '16px 14px 12px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 }}>
              <span style={{ ...LABEL, marginBottom: 6 }}>{g.title}</span>
              {g.parts.map((p) => (
                <a key={p.id} href={`#${p.id}`} className="hv-bb" onClick={(e) => { e.preventDefault(); jumpTo(g.doc, p.id); }} style={sx('display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;font-size:14px;color:#14263A')}>
                  <span style={sx('flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap')}>{p.title || '(no name)'}</span>
                  {needsAnswer(p.body) ? <i style={sx('width:7px;height:7px;border-radius:50%;background:#FFB020;flex-shrink:0')} title="Needs your answer" /> : null}
                  {isDirty(p) ? <i style={sx('width:7px;height:7px;border-radius:50%;background:#E32027;flex-shrink:0')} title="Unsaved" /> : null}
                </a>
              ))}
              <small style={sx('font-size:12.5px;color:#5F7187;margin-top:8px')}>
                Last changed {g.meta.updated_at || '—'}
                {g.meta.updated_by ? ` by ${g.meta.updated_by}` : ''}
              </small>
            </nav>
          ))}
        </aside>

        <div style={sx('display:flex;flex-direction:column;gap:36px;min-width:0')}>
          {restoredDrafts && pending ? (
            <p style={sx('padding:12px 16px;border-radius:12px;background:#FFF8EA;border:1px solid #F3D9A4;color:#8A5A00;font-size:14.5px')}>
              Unsaved changes from your last visit were brought back. Save or discard them below.
            </p>
          ) : null}
          {/* try it */}
          <section hidden={tab !== 'test'} style={{ ...CARD, borderColor: '#BFE0F5', background: '#F7FBFE' }}>
            <h2 style={sx('font-size:clamp(20px,2.6vw,26px);font-weight:800;color:#14263A')}>Try it</h2>
            <p style={sx('color:#5B6E82;margin:6px 0 12px;max-width:720px')}>Paste a customer email and see the reply the assistant would draft with the facts and rules as they are right now. Nothing is sent or saved.</p>
            <textarea style={{ ...TA, fontFamily: 'inherit', minHeight: 110 }} rows={4} value={test.text} onChange={(e) => setTest((t) => ({ ...t, text: e.target.value }))} placeholder="e.g. Hi, how much to supply and install a 2.5kW split system in a low set house in Logan? Thanks, Sam" aria-label="Sample enquiry" />
            <div style={sx('display:flex;gap:12px;align-items:center;margin-top:10px;flex-wrap:wrap')}>
              <button type="button" className="hv-navy" style={test.busy || !test.text.trim() ? BTN_OFF : BTN_BLUE} disabled={test.busy || !test.text.trim()} onClick={() => void runTest()}>
                {test.busy ? 'Writing the reply… (about 20 seconds)' : 'See the reply'}
              </button>
              {pending ? <small style={sx('color:#8A5A00;font-size:13px')}>Uses saved text only: save your changes first to test them.</small> : null}
            </div>
            {test.result ? (
              <div style={sx('margin-top:14px;background:#fff;border:1px solid #D4DEE8;border-radius:12px;padding:16px')}>
                {test.result.status === 'enquiry' ? (
                  <>
                    <div style={sx('font-size:13px;color:#5F7187;margin-bottom:8px')}>
                      Subject: <b style={sx('color:#14263A')}>{test.result.reply_subject}</b>
                      {test.result.service ? ` · ${test.result.service}` : ''}
                      {test.result.missing_info ? ` · would ask for: ${test.result.missing_info}` : ''}
                    </div>
                    <pre style={sx('white-space:pre-wrap;font-family:inherit;font-size:15px;line-height:1.55;margin:0;color:#14263A')}>{test.result.reply_body}</pre>
                  </>
                ) : test.result.status === 'not_enquiry' ? (
                  <p style={sx('color:#14263A')}>The assistant would <b>not</b> reply to this: it does not look like a customer enquiry ({test.result.why}).</p>
                ) : (
                  <p style={sx('color:#C4161C')}>The test did not work: {test.result.why}</p>
                )}
              </div>
            ) : null}
          </section>

          {aiLength > LONG_FOR_AI && (tab === 'kb' || tab === 'rules') ? (
            <p style={sx('padding:12px 16px;border-radius:12px;background:#FFF8EA;border:1px solid #F3D9A4;color:#8A5A00;font-size:14.5px')}>
              The assistant is being given a lot of text ({aiLength.toLocaleString()} characters). Drafts may start failing. Shorten it, or switch off sections it does not need.
            </p>
          ) : null}

          {groups.map((g) => (
            <section key={g.doc} hidden={g.doc !== tab} style={{ ...sx('flex-direction:column;gap:16px'), display: g.doc === tab ? 'flex' : 'none' }}>
              <div style={sx('display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap')}>
                <div style={sx('flex:1;min-width:240px')}>
                  <h2 style={sx('font-size:clamp(22px,3vw,30px);font-weight:800;color:#14263A')}>{g.title}</h2>
                  <p style={sx('color:#5B6E82;margin-top:6px;max-width:720px')}>{g.intro}</p>
                </div>
                <button type="button" style={LINK_BTN} onClick={() => void openDocHistory(g.doc)}>Version history</button>
                <button type="button" style={LINK_BTN} onClick={() => setOpen((o) => { const n = new Set(o); const all = g.parts.every((p) => n.has(p.id)); for (const p of g.parts) all ? n.delete(p.id) : n.add(p.id); return n; })}>
                  {g.parts.every((p) => open.has(p.id)) ? 'Collapse all' : 'Expand all'}
                </button>
              </div>
              {g.parts.map((p, i) => card(g.doc, p, i, g.parts.length))}
              {full ? (
                <button type="button" className="hv-navy" style={{ ...BTN_BLUE, alignSelf: 'flex-start' }} onClick={() => addSection(g.doc)}>+ Add section</button>
              ) : null}
            </section>
          ))}

          {full ? (
            <section id="reply-options" style={{ ...CARD, display: tab === 'settings' ? 'grid' : 'none', gap: 12, scrollMarginTop: 140 }}>
              <div style={sx('display:flex;gap:14px;align-items:baseline;flex-wrap:wrap')}>
                <h2 style={{ ...sx('font-size:clamp(20px,2.6vw,26px);font-weight:800;color:#14263A'), flex: 1 }}>{TITLES.settings}</h2>
                <button type="button" style={LINK_BTN} onClick={() => void openDocHistory('settings')}>Version history</button>
              </div>
              <label style={sx('display:grid;gap:6px;font-size:14px;color:#5B6E82')}>
                Signature added under every draft. Leave it empty for no signature.
                <textarea style={TA} rows={Math.min(24, options.signature.split('\n').length + 1)} value={options.signature} onChange={(e) => { setOptions((o) => ({ ...o, signature: e.target.value })); setOptionsDirty(true); }} />
              </label>
              <label style={sx('display:flex;gap:8px;align-items:center;font-size:14px;color:#14263A;cursor:pointer')}>
                <input type="checkbox" checked={options.remove_apostrophes} onChange={(e) => { setOptions((o) => ({ ...o, remove_apostrophes: e.target.checked })); setOptionsDirty(true); }} />
                Remove apostrophes from replies (&quot;do not&quot; style). If you turn this off, also change the apostrophe line in the reply rules.
              </label>
              <button type="button" className={optionsDirty ? 'hv-redd' : undefined} style={{ ...(optionsDirty && busy === null ? BTN : BTN_OFF), justifySelf: 'start' }} disabled={busy !== null || !optionsDirty} onClick={() => void attempt('settings', saveOptions)}>
                {busy === 'settings' ? 'Saving…' : optionsDirty ? 'Save changes' : 'Saved'}
              </button>
            </section>
          ) : null}

          {/* recent replies */}
          <section style={{ ...sx('flex-direction:column;gap:12px'), display: tab === 'log' ? 'flex' : 'none' }}>
            <div>
              <h2 style={sx('font-size:clamp(22px,3vw,30px);font-weight:800;color:#14263A')}>Recent replies the assistant drafted</h2>
              <p style={sx('color:#5B6E82;margin-top:6px;max-width:720px')}>The last drafts it wrote, newest first. Each one was saved to the mailbox&apos;s Drafts folder for a person to check.</p>
            </div>
            {log === null ? (
              <p style={sx('color:#5F7187')}>Loading…</p>
            ) : log.length === 0 ? (
              <p style={{ ...CARD, color: '#5F7187' }}>No drafts yet. They appear here from the next enquiry email on.</p>
            ) : (
              log.map((r, i) => (
                <details key={i} style={CARD}>
                  <summary style={sx('display:flex;gap:12px;align-items:center;flex-wrap:wrap;font-size:14.5px')}>
                    <span style={sx(`font-size:11px;letter-spacing:.06em;text-transform:uppercase;padding:5px 9px;border-radius:999px;font-weight:700;background:${r.status === 'draft' ? '#EAF7DC' : '#FDE8E8'};color:${r.status === 'draft' ? '#386A0A' : '#C4161C'}`)}>{r.status === 'draft' ? 'Draft written' : 'Needs a person'}</span>
                    <b style={sx('color:#14263A')}>{r.subject || '(no subject)'}</b>
                    <span style={sx('color:#5F7187')}>{r.from}</span>
                    <span style={sx('color:#5F7187;margin-left:auto')}>{r.at}</span>
                  </summary>
                  <pre style={sx('white-space:pre-wrap;font-family:inherit;font-size:14.5px;line-height:1.55;margin:12px 0 0;color:#14263A')}>{r.reply}</pre>
                </details>
              ))
            )}
          </section>
        </div>
      </div>

      {/* messages stay in view wherever the owner is on the page */}
      {status || deleted ? (
        <div style={sx('position:fixed;top:14px;left:50%;transform:translateX(-50%);width:min(620px,calc(100vw - 24px));display:grid;gap:8px;z-index:110')}>
          {status ? (
            <div role="status" style={sx(`display:flex;gap:12px;align-items:flex-start;padding:12px 16px;border-radius:12px;background:#fff;border:2px solid ${status.ok ? '#78B72A' : '#E32027'};color:${status.ok ? '#386A0A' : '#C4161C'};font-size:14.5px;box-shadow:0 14px 34px rgba(8,30,55,.22)`)}>
              <span style={sx('flex:1')}>{status.text}</span>
              <button type="button" onClick={() => setStatus(null)} style={LINK_BTN}>Close</button>
            </div>
          ) : null}
          {deleted ? (
            <div role="status" style={sx('display:flex;gap:12px;align-items:center;padding:12px 16px;border-radius:12px;background:#14263A;color:#fff;font-size:14.5px;box-shadow:0 14px 34px rgba(8,30,55,.3)')}>
              <span style={sx('flex:1')}>&quot;{deleted.part.title}&quot; deleted. Save to keep this change.</span>
              <button type="button" onClick={undoRemove} style={{ ...LINK_BTN, color: '#fff', fontWeight: 700, fontSize: 14 }}>Undo</button>
              <button type="button" onClick={() => setDeleted(null)} style={{ ...LINK_BTN, color: '#A8B5C3' }}>Close</button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* mobile / global save bar */}
      {pending ? (
        <div className="lae-ai-savebar">
          <div style={sx('pointer-events:auto;background:#14263A;color:#fff;border-radius:14px;padding:10px 12px 10px 16px;display:flex;gap:12px;align-items:center;box-shadow:0 16px 40px rgba(8,30,55,.3);font-size:14px')}>
            Unsaved changes
            <button type="button" style={{ ...LINK_BTN, color: '#fff' }} disabled={busy !== null} onClick={discard}>Discard</button>
            <button type="button" className="hv-redd" style={{ ...BTN, padding: '9px 16px', fontSize: 14 }} disabled={busy !== null} onClick={() => void saveAll()}>
              {busy === 'all' ? 'Saving…' : 'Save all'}
            </button>
          </div>
        </div>
      ) : null}

      {/* whole-document history */}
      {docHistory ? (
        <div role="dialog" aria-modal="true" aria-label="Version history" onClick={() => setDocHistory(null)} style={sx('position:fixed;inset:0;background:rgba(8,30,55,.55);z-index:100;display:flex;align-items:center;justify-content:center;padding:16px')}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...CARD, width: '100%', maxWidth: 680, maxHeight: '85vh', overflow: 'auto' }}>
            <div style={sx('display:flex;align-items:center;gap:12px;margin-bottom:12px')}>
              <h3 style={sx('font-size:18px;font-weight:700;flex:1')}>Version history: {TITLES[docHistory.doc]}</h3>
              <button type="button" onClick={() => setDocHistory(null)} style={LINK_BTN}>Close</button>
            </div>
            {docHistory.versions.length === 0 ? (
              <p style={sx('color:#5F7187')}>No earlier versions yet. A version is kept every time a save happens.</p>
            ) : (
              docHistory.versions.map((v, i) => {
                const doc = docHistory.doc;
                const same = v.content.trim() === (docs[doc]?.content ?? '').trim();
                let note = '';
                if (doc !== 'settings') {
                  const then = splitDoc(v.content, doc, full).parts.map((p) => p.title);
                  const now = splitDoc(docs[doc].content, doc, full).parts.map((p) => p.title);
                  const back = then.filter((t) => !now.includes(t));
                  const gone = now.filter((t) => !then.includes(t));
                  note = [back.length ? `Brings back: ${back.join(', ')}` : '', gone.length ? `Does not have: ${gone.join(', ')}` : ''].filter(Boolean).join(' · ');
                }
                return (
                  <div key={i} style={sx('border:1px solid #E1E8F0;border-radius:12px;padding:12px 14px;margin-bottom:10px')}>
                    <div style={sx('display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:13.5px;color:#5F7187')}>
                      <span>Replaced {v.replaced_at}</span>
                      <span>· was saved by {v.updated_by || 'unknown'} on {v.updated_at || '—'}</span>
                      {same ? <span style={sx('margin-left:auto')}>Same as now</span> : <button type="button" className="hv-navy" style={{ ...BTN_BLUE, padding: '7px 12px', fontSize: 13, marginLeft: 'auto' }} onClick={() => void restoreAll(v)}>Restore this version</button>}
                    </div>
                    {note ? <p style={sx('font-size:13px;color:#8A5A00;margin-top:8px')}>{note}</p> : null}
                    <details style={sx('margin-top:8px')}>
                      <summary style={sx('font-size:13px;color:#5F7187;cursor:pointer')}>Show the text</summary>
                      <pre style={sx('white-space:pre-wrap;font-family:ui-monospace,Menlo,monospace;font-size:12.5px;line-height:1.5;margin:8px 0 0;max-height:260px;overflow:auto;color:#14263A;background:#F8FAFC;padding:10px;border-radius:8px')}>{doc === 'settings' ? `${readOptions(v.content).signature}\n\nRemove apostrophes: ${readOptions(v.content).remove_apostrophes ? 'yes' : 'no'}` : v.content}</pre>
                    </details>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}

      {/* history */}
      {history ? (
        <div role="dialog" aria-modal="true" aria-label="Section history" onClick={() => setHistory(null)} style={sx('position:fixed;inset:0;background:rgba(8,30,55,.55);z-index:100;display:flex;align-items:center;justify-content:center;padding:16px')}>
          <div onClick={(e) => e.stopPropagation()} style={{ ...CARD, width: '100%', maxWidth: 680, maxHeight: '85vh', overflow: 'auto' }}>
            <div style={sx('display:flex;align-items:center;gap:12px;margin-bottom:12px')}>
              <h3 style={sx('font-size:18px;font-weight:700;flex:1')}>History of &quot;{history.part.title}&quot;</h3>
              <button type="button" onClick={() => setHistory(null)} style={LINK_BTN}>Close</button>
            </div>
            {history.versions.length === 0 ? (
              <p style={sx('color:#5F7187')}>No earlier versions yet. A version is kept every time a save happens.</p>
            ) : (
              history.versions.map((v, i) => {
                const old = sectionIn(v, history.doc, history.part.title);
                const same = old?.body.trim() === history.part.body.trim() && old?.ai === history.part.ai;
                return (
                  <div key={i} style={sx('border:1px solid #E1E8F0;border-radius:12px;padding:12px 14px;margin-bottom:10px')}>
                    <div style={sx('display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:13.5px;color:#5F7187')}>
                      <span>Replaced {v.replaced_at}</span>
                      <span>· was saved by {v.updated_by || 'unknown'} on {v.updated_at || '—'}</span>
                      <span style={sx('margin-left:auto')}>{same ? 'Same as now' : old ? `${old.body.length.toLocaleString()} characters` : 'No section with this name (use Version history)'}</span>
                      {old && !same ? <button type="button" className="hv-navy" style={{ ...BTN_BLUE, padding: '7px 12px', fontSize: 13 }} onClick={() => void restore(v)}>Restore this section</button> : null}
                    </div>
                    {old && !same ? <pre style={sx('white-space:pre-wrap;font-family:ui-monospace,Menlo,monospace;font-size:12.5px;line-height:1.5;margin:10px 0 0;max-height:180px;overflow:auto;color:#14263A;background:#F8FAFC;padding:10px;border-radius:8px')}>{old.body.slice(0, 3000)}</pre> : null}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
