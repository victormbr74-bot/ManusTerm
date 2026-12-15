import { MAX_HIGHLIGHT_TEXT, type HighlightRule } from './preferences';

export function decodeKeywordList(bytes: Uint8Array) {
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function looksLikeRegex(text: string) {
  // Some exported lists contain anchored expressions with the regex checkbox cleared.
  return /^\^|(?:[^\\]|^)\$$|\\[bBdDsSwWAZz]|[(]\?[=:!<]|\[[^\]]+\](?:[+*?]|\{\d)/.test(text);
}

export function parseKeywordList(source: string): { rules: Omit<HighlightRule, 'id'>[]; skipped: number } {
  const lines = source.split(/\r\n?|\n/);
  const header = lines.reduce((latest, line, index) => /^\s*Z:"Keyword List V[23]"=[\da-f]{8}\s*$/i.test(line) ? index : latest, -1);
  if (header < 0) throw new Error('Unsupported keyword list');
  const caseSensitive = lines.some(line => /^\s*D:"Match Case"=0*1\s*$/i.test(line));
  const regexLineMode = lines.some(line => /^\s*D:"Regex Line Mode"=0*1\s*$/i.test(line));
  const wholeWord = !lines.some(line => /^\s*D:"Match Whole Words"=0+\s*$/i.test(line));
  const rules: Omit<HighlightRule, 'id'>[] = [];
  let skipped = 0;
  for (const line of lines.slice(header + 1)) {
    if (!line.trimStart().startsWith('"')) continue;
    const fields = /^\s*"((?:[^"]|"")*)"\s*,\s*([\da-f]{8})\s*,\s*([\da-f]{8})(?:\s*,.*)?\s*$/i.exec(line);
    if (!fields) { skipped++; continue; }
    const [, word, bgr, flags] = fields;
    const text = word.replaceAll('""', '"');
    if (!text.trim() || text.length > MAX_HIGHLIGHT_TEXT) { skipped++; continue; }
    const regex = Boolean(parseInt(flags, 16) & 1) || looksLikeRegex(text);
    const foreground = `#${bgr.slice(6, 8)}${bgr.slice(4, 6)}${bgr.slice(2, 4)}`.toLowerCase();
    rules.push({ text, foreground, caseSensitive, wholeWord: !regex && wholeWord, regex, regexLineMode });
  }
  return { rules, skipped };
}
