// ============================================================================
// OmniFlow — Markdown: renders the compact-markdown AST from lib/markdown.ts
// as native React elements. Zero dependencies, zero innerHTML — LLM output
// becomes <strong>/<em>/<ul>/<pre>/... without any raw syntax surviving.
// ============================================================================

import type { ReactNode, ElementType } from 'react';
import { parseBlocks, type Block, type Inline } from '../lib/markdown';

let k = 0;
const nextKey = () => `md-${k++}`;

function inls(nodes: Inline[]): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case 'text':
        return n.v;
      case 'link':
        return <a key={i} className="md-source-link" href={n.href} target="_blank" rel="noopener noreferrer">{n.v}</a>;
      case 'code':
        return <code key={i}>{n.v}</code>;
      case 'strong':
        return <strong key={i}>{inls(n.v)}</strong>;
      case 'em':
        return <em key={i}>{inls(n.v)}</em>;
    }
  });
}

type ListItem = { ind: number; inls: Inline[] };

/** Render the direct items of a list run. An item's children are the
 *  IMMEDIATELY following items that are indented deeper than it — the
 *  standard markdown rule, so "- a / - b /   - b's child" never attaches
 *  b's child to a. */
function renderItems(run: ListItem[]): ReactNode[] {
  const minInd = run.reduce((m, x) => Math.min(m, x.ind), run[0].ind);
  const lis: ReactNode[] = [];
  let i = 0;
  while (i < run.length) {
    const it = run[i];
    if (it.ind !== minInd) { i++; continue; } // can't happen for a well-formed run
    let j = i + 1;
    while (j < run.length && run[j].ind > minInd) j++;
    const sub = run.slice(i + 1, j);
    lis.push(
      <li key={`i${i}`}>
        {inls(it.inls)}
        {sub.length > 0 ? <ul>{renderItems(sub)}</ul> : null}
      </li>,
    );
    i = j;
  }
  return lis;
}

function renderList(items: ListItem[], ordered: boolean, start: number): ReactNode {
  return ordered ? <ol start={start === 1 ? undefined : start}>{renderItems(items)}</ol> : <ul>{renderItems(items)}</ul>;
}

function renderBlock(b: Block, key: string, start = 1): ReactNode {
  switch (b.t) {
    case 'p':
      return <p key={key}>{inls(b.inls)}</p>;
    case 'h':
      // Heading inside a chat reply: steps up from body text (see .md-h in
      // theme.css) so long answers scan like GPT's formatted responses.
      return (
        <p key={key} className="md-h">
          {inls(b.inls)}
        </p>
      );
    case 'table':
      return <div key={key} className="md-table-wrap" role="region" aria-label="Scrollable table" tabIndex={0}>
        <table className="md-table">
          <thead><tr>{b.headers.map((cell,i)=><th key={i} scope="col" style={{textAlign:b.align[i]}}>{inls(cell)}</th>)}</tr></thead>
          <tbody>{b.rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j} style={{textAlign:b.align[j]}}>{inls(cell)}</td>)}</tr>)}</tbody>
        </table>
      </div>;
    case 'quote':
      return <blockquote key={key}>{inls(b.inls)}</blockquote>;
    case 'code':
      return <pre key={key}><code>{b.lines.join('\n')}</code></pre>;
    case 'list':
      return <div key={key} className="md-list">{renderList(b.items, b.ordered, start)}</div>;
  }
}

/** Public entry: parse + render. `as` lets the caller pick the wrapper
 *  element so the markdown sits inside a chat bubble (div) or a card (p). */
export function Markdown({
  text,
  as: Comp = 'div',
  className = '',
  continueOrderedLists = false,
}: {
  text: string;
  as?: 'div' | 'p' | 'span';
  className?: string;
  continueOrderedLists?: boolean;
}) {
  if (!text || !text.trim()) return null;
  const blocks = parseBlocks(text);
  let next = 1;
  const body = blocks.map((b) => {
    if (b.t === 'list' && b.ordered) {
      const explicit = b.start ?? 1;
      const start = continueOrderedLists && explicit === 1 ? next : explicit;
      const depth = b.items.reduce((min, item) => Math.min(min, item.ind), Infinity);
      const topLevelCount = b.items.filter((item) => item.ind === depth).length;
      next = Math.min(2_147_483_647, start + topLevelCount);
      return renderBlock(b, nextKey(), start);
    }
    // In a chat answer, a paragraph may explain the previous step. Clear
    // numbering at structural boundaries such as headings or bullet lists.
    if (b.t !== 'p') next = 1;
    return renderBlock(b, nextKey());
  });
  const C = Comp as React.ElementType;
  return <C className={className}>{body}</C>;
}

export default Markdown;
