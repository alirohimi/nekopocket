// ============================================================================
// OmniFlow — zero-dependency compact-markdown parser.
//
// LLM tiers emit compact markdown (lists, bold, headings, quotes, code).
// This module turns that text into a block/inline AST so a React component
// can render it as NATIVE elements — no dangerouslySetInnerHTML anywhere.
//
// Deliberately small: paragraphs, **bold**, *italic*, `code`, ``` fences,
// - / * / + bullets, 1. ordered lists, #..### headings, > quotes. Tables are parsed into native elements;
// vetted public-source links are supported; images are NOT supported; anything
// unrecognized degrades to plain text, never raw-asterisk soup.
// ============================================================================

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'strong'; v: Inline[] }
  | { t: 'em'; v: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; v: string; href: string };

export type Block =
  | { t: 'p'; inls: Inline[] }
  | { t: 'h'; level: number; inls: Inline[] }
  | { t: 'list'; ordered: boolean; start?: number; items: { ind: number; inls: Inline[] }[] }
  | { t: 'code'; lang: string; lines: string[] }
  | { t: 'quote'; inls: Inline[] }
  | { t: 'table'; headers: Inline[][]; rows: Inline[][][]; align: ('left'|'center'|'right')[] };

// ---------------------------------------------------------------------------
// Block level.
// ---------------------------------------------------------------------------

function tableCells(line: string): string[] | null {
  if(line.length > 12000) return null;
  const text=line.trim();
  if(!text.includes('|')) return null;
  let cell='', code=false, delimiters=0;
  const cells:string[]=[];
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='\\' && text[i+1]==='|'){cell+='|';i++;continue;}
    if(c===String.fromCharCode(96)){code=!code;cell+=c;continue;}
    if(c==='|'&&!code){cells.push(cell.trim());cell='';delimiters++;continue;}
    cell+=c;
  }
  cells.push(cell.trim());
  if(!delimiters)return null;
  if(text.startsWith('|')&&cells[0]==='')cells.shift();
  if(text.endsWith('|')&&!text.endsWith('\\|')&&cells[cells.length-1]==='')cells.pop();
  return cells.length>=2&&cells.length<=12?cells:null;
}
function tableStart(lines:string[],i:number):{headers:Inline[][];align:('left'|'center'|'right')[]}|null{
  if(i+1>=lines.length)return null;
  const headers=tableCells(lines[i]),separator=tableCells(lines[i+1]);
  if(!headers||!separator||headers.length!==separator.length||!headers.every(Boolean)||!separator.every(v=>/^:?-{3,}:?$/.test(v)))return null;
  const align=separator.map(v=>v.endsWith(':')?(v.startsWith(':')?'center':'right'):'left');
  return {headers:headers.map(parseInline),align};
}

export function parseBlocks(src: string): Block[] {
  const lines = src.split(/\r?\n/);
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    // Fenced code block.
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++; // skip closing fence (or EOF)
      blocks.push({ t: 'code', lang: fence[1] ?? '', lines: buf });
      continue;
    }

    const table=tableStart(lines,i);
    if(table){
      const rows:Inline[][][]=[];
      i+=2;
      while(i<lines.length&&rows.length<100){
        const cells=tableCells(lines[i]);
        if(!cells||cells.length!==table.headers.length||tableStart(lines,i))break;
        rows.push(cells.map(parseInline));i++;
      }
      blocks.push({t:'table',headers:table.headers,rows,align:table.align});
      continue;
    }

    const trimmed = line.trim();

    // Blockquote.
    if (trimmed.startsWith('>')) {
      blocks.push({ t: 'quote', inls: parseInline(trimmed.replace(/^>\s?/, '')) });
      i++;
      continue;
    }

    // ATX heading (#..### — deeper levels render as the same compact style).
    const h = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      blocks.push({ t: 'h', level: Math.min(3, h[1].length), inls: parseInline(h[2]) });
      i++;
      continue;
    }

    // List start. The ordered marker needs a following space ("3M10Y" or
    // "2021.5" never looks like a list marker).
    const isItem =
      /^[-*+]\s/.test(trimmed) || /^\d+\.\s/.test(trimmed) || /^\d+\)\s/.test(trimmed);
    if (isItem) {
      const marker = /^(\d+)[.)]\s/.exec(trimmed);
      const ordered = marker !== null;
      const number = marker ? Number(marker[1]) : 1;
      const start = Number.isSafeInteger(number) && number <= 2_147_483_647 ? number : 1;
      const items: { ind: number; inls: Inline[] }[] = [];
      while (i < lines.length) {
        const l2 = lines[i];
        const t2 = l2.trim();
        if (!t2) {
          // A blank line ends the list unless the very next line continues it.
          if (i + 1 < lines.length) {
            const nt = lines[i + 1].trim();
            if (nt && (/^[-*+]\s/.test(nt) || /^\d+[.)]\s/.test(nt))) { i++; continue; }
          }
          break;
        }
        const m2 = t2.match(/^([-*+]|\d+[.)])\s+(.*)$/);
        if (!m2) break;
        const ind = (l2.match(/^ */) ?? [''])[0].length;
        items.push({ ind, inls: parseInline(m2[2]) });
        i++;
      }
      blocks.push({ t: 'list', ordered, items, ...(ordered ? { start } : {}) });
      continue;
    }

    // Paragraph: consume until a blank line or the start of another block.
    const buf = [line];
    i++;
    while (i < lines.length) {
      const t3 = lines[i].trim();
      if (
        !t3 || tableStart(lines,i) || /^```/.test(t3) || /^>/.test(t3) || /^#{1,6}\s/.test(t3) ||
        /^[-*+]\s/.test(t3) || /^\d+[.)]\s/.test(t3)
      ) break;
      buf.push(lines[i]);
      i++;
    }
    blocks.push({ t: 'p', inls: parseInline(buf.join('\n')) });
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// Inline level: `code` (verbatim, always first), **strong**, *em*.
// ---------------------------------------------------------------------------

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const flush = () => {
    if (buf) { out.push({ t: 'text', v: buf }); buf = ''; }
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    // Only known source URLs, no arbitrary model-supplied navigation, no
    // credentials, URL parameters, fragments or mismatched display labels.
    if(c==='[' && s[i-1]!=='!'){
      const match=/^\[([^\]\r\n]{1,80})\]\((https:\/\/[^\s()]{1,500})\)/.exec(s.slice(i));
      if(match && isVettedSource(match[1], match[2])){
        flush();out.push({t:'link',v:match[1],href:match[2]});i+=match[0].length;continue;
      }
    }
    if (c === '`') {
      const j = s.indexOf('`', i + 1);
      if (j > i) {
        flush();
        out.push({ t: 'code', v: s.slice(i + 1, j) });
        i = j + 1;
        continue;
      }
    }
    if (c === '*' && s[i + 1] === '*' && s[i + 2] !== '*') {
      const close = findClose(s, i + 2, '**');
      if (close !== -1) {
        flush();
        out.push({ t: 'strong', v: parseInline(s.slice(i + 2, close)) });
        i = close + 2;
        continue;
      }
    }
    if (c === '*' && s[i + 1] !== '*' && s[i - 1] !== '*') {
      const close = findClose(s, i + 1, '*');
      if (close !== -1) {
        flush();
        out.push({ t: 'em', v: parseInline(s.slice(i + 1, close)) });
        i = close + 1;
        continue;
      }
    }
    buf += c;
    i++;
  }
  flush();
  return out;
}

function isVettedSource(label:string,href:string):boolean {
 try {
  const u=new URL(href);
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)return false;
  return (label==='CoinGecko'&&u.hostname==='www.coingecko.com'&&/^\/en\/coins\/[a-z0-9-]+$/.test(u.pathname))
   ||(label==='Yahoo Finance'&&u.hostname==='finance.yahoo.com'&&/^\/quote\/[A-Za-z0-9.%^=-]+\/$/.test(u.pathname))
   ||(label==='ExchangeRate-API'&&u.hostname==='www.exchangerate-api.com'&&u.pathname==='/');
 }catch{return false;}
}

/** Find the closing marker not adjacent to extra stars (avoids *** runs). */
function findClose(s: string, from: number, marker: string): number {
  const m = marker.length;
  let idx = s.indexOf(marker, from);
  while (idx !== -1) {
    const prev = idx > 0 ? s[idx - 1] : '';
    const next = s[idx + m] ?? '';
    if (prev !== '*' && next !== '*') return idx;
    idx = s.indexOf(marker, idx + m);
  }
  return -1;
}

export const __test = { parseBlocks, parseInline };
