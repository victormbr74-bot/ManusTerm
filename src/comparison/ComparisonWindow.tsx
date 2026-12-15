import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown, ChevronUp, Columns2 } from 'lucide-react';
import { highlightPatterns, resolveHighlights } from '../components/terminal-highlights';
import { messages } from '../locales/messages';
import { desktop } from '../services/desktop';
import { compareLines, type DiffRow, type NumberedLine } from './diff';
import type { Comparison, StyledRange } from './snapshot';
import './comparison.css';

type Patterns = ReturnType<typeof highlightPatterns>;

function styledText(line: NumberedLine, patterns: Patterns) {
  const ranges: StyledRange[] = line.styles.slice();
  for (const { start, end, foreground, background } of resolveHighlights(line.text, patterns)) {
    ranges.push({
      start, end,
      style: background ? { color: foreground, backgroundColor: background } : { color: foreground },
    });
  }
  for (const change of line.changes ?? []) {
    ranges.push({ ...change, style: { boxShadow: 'inset 0 -2px var(--diff-edge)' } });
  }
  if (!ranges.length) return line.text;

  const events = ranges.flatMap(({ start, end }, id) => [{ at: start, id, enter: true }, { at: end, id, enter: false }]);
  events.sort((a, b) => a.at - b.at);
  const active = new Set<number>();
  const pieces = [];
  let start = 0;
  for (const { at, id, enter } of events) {
    if (start < at) {
      const style = Object.assign({}, ...[...active].sort((a, b) => a - b).map(index => ranges[index].style));
      pieces.push(<span key={start} style={style}>{line.text.slice(start, at)}</span>);
      start = at;
    }
    if (enter) active.add(id);
    else active.delete(id);
  }
  if (start < line.text.length) pieces.push(<span key={start}>{line.text.slice(start)}</span>);
  return pieces;
}

function DiffCell({ line, mark, patterns }: { line?: NumberedLine; mark?: '+' | '−'; patterns: Patterns }) {
  return <td data-mark={mark} className={line ? '' : 'diff-gap'}>
    <div className="diff-cell">
      <span className="diff-gutter" aria-hidden="true">{line && <>{line.number}<b>{mark}</b></>}</span>
      <code>{line && styledText(line, patterns)}</code>
    </div>
  </td>;
}

function DiffTable({ rows, patterns, left, right }: { rows: DiffRow[]; patterns: Patterns; left: string; right: string }) {
  return <table className="diff-table">
    <thead><tr><th scope="col" title={left}>{left}</th><th scope="col" title={right}>{right}</th></tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index} data-diff-row={index} data-kind={row.kind}>
      <DiffCell line={row.left} patterns={patterns} mark={row.left && row.kind !== 'same' ? '−' : undefined} />
      <DiffCell line={row.right} patterns={patterns} mark={row.right && row.kind !== 'same' ? '+' : undefined} />
    </tr>)}</tbody>
  </table>;
}

function ComparisonResult({ value }: { value: Comparison }) {
  const m = messages[value.language];
  const usedHistory = value.left.scope === 'history' || value.right.scope === 'history';
  const promptTruncated = (value.left.scope === 'prompt' && value.left.truncated) ||
    (value.right.scope === 'prompt' && value.right.truncated);
  const { rows, simplified } = useMemo(() => compareLines(value.left.lines, value.right.lines), [value]);
  const patterns = useMemo(() => highlightPatterns(value.highlights), [value.highlights]);
  const { blocks, removed, added } = useMemo(() => {
    const blocks: number[] = [];
    let removed = 0;
    let added = 0;
    rows.forEach((row, index) => {
      if (row.kind === 'same') return;
      if (row.kind === 'changed' || row.kind === 'removed') removed++;
      if (row.kind === 'changed' || row.kind === 'added') added++;
      if (index === 0 || rows[index - 1].kind === 'same') blocks.push(index);
    });
    return { blocks, removed, added };
  }, [rows]);
  const [current, setCurrent] = useState(-1);
  const scroller = useRef<HTMLDivElement>(null);
  const table = useMemo(() => <DiffTable rows={rows} patterns={patterns} left={value.left.title} right={value.right.title} />,
    [rows, patterns, value.left.title, value.right.title]);

  function jump(direction: number) {
    const next = (current + direction + blocks.length) % blocks.length;
    const target = scroller.current?.querySelector<HTMLTableRowElement>('[data-diff-row="' + blocks[next] + '"]');
    if (!target) return;
    const previous = scroller.current?.querySelector('.diff-current');
    previous?.classList.remove('diff-current');
    target.classList.add('diff-current');
    target.scrollIntoView({ block: 'start' });
    setCurrent(next);
  }

  return <main className="app comparison" data-theme={value.light ? 'light' : 'dark'} style={{
    '--terminal-background': value.background, '--terminal-foreground': value.foreground,
  } as CSSProperties}>
    <header className="comparison-header">
      <h1><Columns2 size={18} />{m.compareText}</h1>
      <div className="comparison-controls">
        {blocks.length > 0 ? <>
          <span className="diff-stat" data-mark="−" title={m.compareRemoved} aria-label={removed + ' ' + m.compareRemoved}>−{removed}</span>
          <span className="diff-stat" data-mark="+" title={m.compareAdded} aria-label={added + ' ' + m.compareAdded}>+{added}</span>
          <span className="diff-position" aria-live="polite">{current < 0 ? blocks.length + ' ' + m.compareBlocks : (current + 1) + ' / ' + blocks.length}</span>
          <button className="icon-button" aria-label={m.comparePrevious} title={m.comparePrevious}
            onClick={() => jump(current < 0 ? 0 : -1)}><ChevronUp size={17} /></button>
          <button className="icon-button" aria-label={m.compareNext} title={m.compareNext} onClick={() => jump(1)}><ChevronDown size={17} /></button>
        </> : <span className="diff-position">{rows.length ? m.compareEqual : m.compareEmpty}</span>}
      </div>
    </header>
    {(usedHistory || promptTruncated || simplified) && <p className="diff-info">
      {[usedHistory && m.comparePromptFallback, promptTruncated && m.compareTruncated, simplified && m.compareSimplified].filter(Boolean).join(' ')}
    </p>}
    <div className="diff-scroll" ref={scroller} tabIndex={0} aria-label={m.compareText}>{table}</div>
  </main>;
}

export default function ComparisonWindow() {
  const [value, setValue] = useState<Comparison>();
  const [error, setError] = useState(false);
  const m = messages[navigator.language.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en'];
  useEffect(() => { void desktop.readComparison().then(setValue, () => setError(true)); }, []);
  return value ? <ComparisonResult value={value} /> : <main className="app comparison">
    <p className="diff-info" role={error ? 'alert' : 'status'}>{error ? m.compareUnavailable : m.connecting}</p>
  </main>;
}
