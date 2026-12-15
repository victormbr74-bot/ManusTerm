import type { IBufferCell, IBufferLine, IDecoration, IMarker, Terminal } from '@xterm/xterm';
import { createPCRE2, FLAGS, MATCH_FLAGS } from 'pcre2-wasm';
import { RE2JS } from 're2js';
import type { HighlightRule } from '../preferences';
import { hostPromptPattern } from '../terminal-prompt';

const pcre = await createPCRE2().catch(() => undefined);
const matchOptions = { matchLimit: 5000, depthLimit: 100, matchFlags: MATCH_FLAGS.NOTEMPTY };
type Match = { start: number; end: number };
type StyledMatch = Match & { foreground: string; background?: string };
type Mark = { marker: IMarker; decoration: IDecoration };

function disposeMark({ marker, decoration }: Mark) {
  decoration.dispose();
  marker.dispose();
}

function cellRange(line: IBufferLine, start: number, end: number, cell: IBufferCell) {
  let offset = 0;
  let x: number | undefined;
  for (let column = 0; column < line.length; column++) {
    const current = line.getCell(column, cell);
    if (!current?.getWidth()) continue;
    offset += current.getChars().length || 1;
    if (x === undefined && offset > start) x = column;
    if (x !== undefined && offset >= end) return { x, width: column + current.getWidth() - x };
  }
}

function compileRegex(source: string, caseSensitive: boolean): ((text: string) => Iterable<Match>) | undefined {
  try {
    const pattern = RE2JS.compile(source, caseSensitive ? 0 : RE2JS.CASE_INSENSITIVE);
    return function* (text) {
      const matcher = pattern.matcher(text);
      while (matcher.find()) {
        const start = matcher.start();
        const end = matcher.end();
        if (end > start) yield { start, end };
      }
    };
  } catch {
    if (!pcre) return;
    const flags = FLAGS.UTF | (caseSensitive ? 0 : FLAGS.CASELESS);
    try { pcre.compile(source, flags).destroy(); } catch { return; }
    return function* (text) {
      try {
        for (const match of pcre.matchAll(source, text, flags, matchOptions)) {
          if (match.match.length) yield { start: match.index, end: match.index + match.match.length };
        }
      } catch { /* A match that exceeded the engine's work limit does not color this line. */ }
    };
  }
}

export function validHighlightRegex(source: string) {
  return !!compileRegex(source, true);
}

export function highlightNeedsLine(source: string) {
  const readsSpace = (token: string) => /^\s$|^\\[hst]$/.test(token);
  for (const [token] of source.matchAll(/\\.|\[(?:\\.|[^\]\\])*\]|\(\?(?:[=!]|<[=!])|[\s^$]/g)) {
    if (token.startsWith('[')) {
      if (Array.from(token.matchAll(/\\.|[\s]/g), match => match[0]).some(readsSpace)) return true;
    } else if (/^[\^$]$|^\\[AZz]$/.test(token) || token.startsWith('(?') || readsSpace(token)) {
      return true;
    }
  }
  return false;
}

export const promptPatterns = {
  user: '^[ \\t]*(?:User(?:[ \\t]*name)?|Login|Usu[aá]rio)[ \\t]*:',
  password: '^[ \\t]*(?:(?:User[ \\t]+)?Password|Senha|Passcode)(?:[ \\t]+for[ \\t]+[\\w.@-]+)?[ \\t]*:',
  host: hostPromptPattern,
};

export function highlightPatterns(rules: HighlightRule[]) {
  return rules.filter(rule => rule.text.trim()).flatMap(rule => {
    if (rule.regex) {
      const matches = compileRegex(rule.text, rule.caseSensitive);
      if (!matches) return [];
      if (rule.regexLineMode !== false || highlightNeedsLine(rule.text)) return [{ rule, matches }];
      return [{ rule, *matches(text: string) {
        for (const word of text.matchAll(/\S+/gu)) {
          for (const { start, end } of matches(word[0])) yield { start: word.index + start, end: word.index + end };
        }
      } }];
    }
    const literal = rule.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const source = rule.wholeWord ? `(?<![\\p{L}\\p{N}_])${literal}(?![\\p{L}\\p{N}_])` : literal;
    const pattern = new RegExp(source, rule.caseSensitive ? 'gu' : 'giu');
    return [{ rule, *matches(text: string) {
      for (const match of text.matchAll(pattern)) yield { start: match.index, end: match.index + match[0].length };
    } }];
  });
}

export function resolveHighlights(text: string, patterns: ReturnType<typeof highlightPatterns>): StyledMatch[] {
  if (!patterns.length || !text) return [];
  const insideWord = new Uint8Array(text.length + 1);
  for (const word of text.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)) {
    insideWord.fill(1, word.index + 1, word.index + word[0].length);
  }
  const candidates: (Match & { rule: HighlightRule; priority: number })[] = [];
  for (const [priority, { rule, matches }] of patterns.entries()) {
    for (const range of matches(text)) {
      if (rule.regex && !rule.regexSubstrings && (insideWord[range.start] || insideWord[range.end])) continue;
      candidates.push({ ...range, rule, priority });
    }
  }
  candidates.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.priority - b.priority || a.start - b.start);
  const occupied = new Uint8Array(text.length);
  const accepted: StyledMatch[] = [];
  for (const { start, end, rule } of candidates) {
    const conflict = occupied.indexOf(1, start);
    if (conflict >= 0 && conflict < end) continue;
    occupied.fill(1, start, end);
    accepted.push({ start, end, foreground: rule.foreground, background: rule.background });
  }
  return accepted.sort((a, b) => a.start - b.start);
}

export function highlightTerminal(term: Terminal, rules: HighlightRule[]) {
  const patterns = highlightPatterns(rules);
  if (!patterns.length) return () => undefined;
  const cell = term.buffer.active.getNullCell();
  const marks = new Map<string, Mark>();
  const lineStyles = new Map<string, StyledMatch[]>();
  let frame = 0;
  let lastViewport = -1;

  function styles(text: string) {
    const cached = lineStyles.get(text);
    if (cached) return cached;
    const result = resolveHighlights(text, patterns);
    if (lineStyles.size >= 1024) lineStyles.delete(lineStyles.keys().next().value!);
    lineStyles.set(text, result);
    return result;
  }

  function render() {
    frame = 0;
    const buffer = term.buffer.active;
    lastViewport = buffer.viewportY;
    const next = new Map<string, Mark>();
    let changed = false;
    const padding = Math.max(8, Math.ceil(term.rows / 2));
    const displayStart = Math.max(0, buffer.viewportY - padding);
    const displayEnd = Math.min(buffer.length, buffer.viewportY + term.rows + padding);
    let first = displayStart;
    let last = displayEnd;
    while (first > 0 && buffer.getLine(first)?.isWrapped) first--;
    while (last < buffer.length && buffer.getLine(last)?.isWrapped) last++;

    if (buffer.type === 'normal') {
      let pieces: { line: IBufferLine; row: number; start: number; end: number }[] = [];
      let text = '';
      for (let row = first; row < last; row++) {
        const line = buffer.getLine(row);
        if (!line) break;
        const wrapped = row + 1 < last && buffer.getLine(row + 1)?.isWrapped;
        const chars = line.translateToString(!wrapped);
        const start = text.length;
        text += chars;
        if (row >= displayStart && row < displayEnd) pieces.push({ line, row, start, end: text.length });
        if (wrapped && text.length < 8192) continue;

        if (pieces.length) {
          for (const { start, end, foreground, background } of styles(text)) {
            for (const part of pieces) {
              if (end <= part.start || start >= part.end) continue;
              const range = cellRange(part.line, Math.max(0, start - part.start), Math.min(part.end, end) - part.start, cell);
              if (!range) continue;
              const key = JSON.stringify([part.row, range.x, range.width, foreground, background]);
              if (next.has(key)) continue;
              const previous = marks.get(key);
              if (previous?.marker.line === part.row && !previous.decoration.isDisposed) {
                marks.delete(key);
                next.set(key, previous);
                continue;
              }
              const marker = term.registerMarker(part.row - buffer.baseY - buffer.cursorY);
              if (!marker) continue;
              // xterm invalidates the actual marker's line before notifying disposal.
              // Keep the decoration's sort key stable even when the buffer trims or shifts this row.
              const anchor: IMarker = {
                id: marker.id, line: part.row, onDispose: marker.onDispose,
                get isDisposed() { return marker.isDisposed; }, dispose: () => marker.dispose(),
              };
              const decoration = term.registerDecoration({ marker: anchor, ...range, foregroundColor: foreground,
                backgroundColor: background, layer: 'bottom' });
              if (decoration) { next.set(key, { marker, decoration }); changed = true; }
              else marker.dispose();
            }
          }
        }
        text = '';
        pieces = [];
      }
    }

    if (marks.size) changed = true;
    for (const mark of marks.values()) disposeMark(mark);
    marks.clear();
    for (const [key, marker] of next) marks.set(key, marker);
    if (changed) term.refresh(0, term.rows - 1);
  }

  function schedule() { if (!frame) frame = requestAnimationFrame(render); }
  const subscriptions = [term.onWriteParsed(schedule), term.onScroll(schedule), term.onResize(schedule),
    term.buffer.onBufferChange(schedule), term.onRender(() => {
      if (term.buffer.active.viewportY !== lastViewport) schedule();
    })];
  schedule();
  return () => {
    cancelAnimationFrame(frame);
    for (const subscription of subscriptions) subscription.dispose();
    for (const mark of marks.values()) disposeMark(mark);
    if (marks.size) term.refresh(0, term.rows - 1);
  };
}
