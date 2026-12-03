/* How the /ai-settings page cuts the two documents into sections and puts them back together.
   Pure functions, no React. The matching reader on the n8n side picks the knowledge base sections
   whose "<!-- ai:on -->" line is set (see links-air-automation/shared_js.py). */

export type DocKey = 'kb' | 'rules';
export type Part = { id: string; prefix: string; title: string; heading: string; body: string; ai: boolean };
export type Split = { preamble: string; parts: Part[] };

// sections read by the assistant when a document was saved before the on/off switch existed
const READ_BY_DEFAULT = ['1', '2', '3', '5', '6'];
// older server (no switches yet): what it reads, and how it finds sections
const OLD_READ = ['1', '2', '3', '5'];
const OLD_KB_SPLIT = /^(?=## \d+\.)/m;
// reply rules written before sections had "## " headings: a line in capitals, optionally with a note after it
const OLD_RULES_SPLIT = /^(?=[A-Z][A-Z0-9 &'/,.-]{5,}(?:\([^)\n]*\))?(?: - .*)?$)/m;
const AI_LINE = /^\s*<!-- ai:(on|off) -->[ \t]*\n?/;

export const numberOf = (p: Part) => p.prefix.match(/^\d+/)?.[0] ?? '';

let counter = 0;
export const newId = (doc: DocKey) => `${doc}-new-${Date.now().toString(36)}-${counter++}`;

/** `full` = the server supports switches, signature and adding/removing sections. */
export function splitDoc(text: string, doc: DocKey, full: boolean): Split {
  const hashed = /^## /m.test(text);
  const re = doc === 'kb' ? (full ? /^(?=## )/m : OLD_KB_SPLIT) : hashed ? /^(?=## )/m : OLD_RULES_SPLIT;
  const isHeading = (chunk: string) => {
    const at = chunk.search(re);
    return at === 0;
  };
  const chunks = text.split(re);
  const preamble = chunks.length && !isHeading(chunks[0]) ? chunks[0] : '';
  const parts = (preamble ? chunks.slice(1) : chunks)
    .filter((c) => c.trim())
    .map((chunk, i): Part => {
      const nl = chunk.indexOf('\n');
      const heading = nl < 0 ? chunk : chunk.slice(0, nl);
      let body = nl < 0 ? '' : chunk.slice(nl + 1);
      const named = heading.replace(/^#+\s*/, '').trim();
      const prefix = named.match(/^\d+\.\s*/)?.[0] ?? '';
      const flag = doc === 'kb' ? body.match(AI_LINE) : null;
      if (flag) body = body.slice(flag[0].length);
      const number = prefix.match(/^\d+/)?.[0] ?? '';
      const ai = doc === 'rules' || (flag ? flag[1] === 'on' : (full ? READ_BY_DEFAULT : OLD_READ).includes(number));
      return { id: `${doc}-${i}`, prefix, title: named.slice(prefix.length), heading, body: body.replace(/^\n+/, '').replace(/\s+$/, ''), ai };
    });
  return { preamble, parts };
}

export function joinDoc(split: Split, doc: DocKey, full: boolean): string {
  const blocks = split.parts.map((p) => {
    if (!full) return (p.heading + '\n\n' + p.body).replace(/\s+$/, '');
    // a "## " line inside a section would start a new section, so it becomes a sub-heading
    const body = p.body.replace(/^## /gm, '### ');
    const flag = doc === 'kb' ? `<!-- ai:${p.ai ? 'on' : 'off'} -->\n\n` : '';
    return `## ${p.prefix}${p.title.trim()}\n\n${flag}${body}`.replace(/\s+$/, '');
  });
  return [split.preamble.replace(/\s+$/, ''), ...blocks].filter(Boolean).join('\n\n') + '\n';
}

/** Empty or repeated names would make sections impossible to tell apart in the history. */
export function titleProblem(split: Split): string | null {
  const seen = new Set<string>();
  for (const p of split.parts) {
    const t = p.title.trim().toLowerCase();
    if (!t) return 'Every section needs a name.';
    if (seen.has(t)) return `Two sections are called "${p.title.trim()}". Give each its own name.`;
    seen.add(t);
  }
  return null;
}

export type Options = { signature: string; remove_apostrophes: boolean };
export function readOptions(content: string): Options {
  try {
    const s = JSON.parse(content || '{}') as Partial<Options>;
    return { signature: typeof s.signature === 'string' ? s.signature : '', remove_apostrophes: s.remove_apostrophes !== false };
  } catch {
    return { signature: '', remove_apostrophes: true };
  }
}
