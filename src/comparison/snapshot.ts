import type { CSSProperties } from 'react';
import type { IBuffer, IBufferCell, ITheme, Terminal } from '@xterm/xterm';
import type { Language } from '../locales/messages';
import type { HighlightRule } from '../preferences';
import { hostPromptPattern } from '../terminal-prompt';

export type StyledRange = { start: number; end: number; style: CSSProperties };
export type TextLine = { text: string; styles: StyledRange[] };
export type TerminalSnapshot = { lines: TextLine[]; truncated: boolean; scope: 'prompt' | 'history' | 'text' };
export type Comparison = {
  language: Language;
  light: boolean;
  foreground: string;
  background: string;
  highlights: HighlightRule[];
  left: TerminalSnapshot & { title: string };
  right?: TerminalSnapshot & { title: string };
};

const paletteKeys = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite'] as const;
// The xterm.js defaults are used only when the user hasn't supplied a palette entry.
const defaultPalette = ['#2e3436', '#cc0000', '#4e9a06', '#c4a000', '#3465a4', '#75507b', '#06989a', '#d3d7cf',
  '#555753', '#ef2929', '#8ae234', '#fce94f', '#729fcf', '#ad7fa8', '#34e2e2', '#eeeeec'];
const cube = [0, 95, 135, 175, 215, 255];
const fallbackLines = 700;
const maxRows = 12_000;
const maxChars = 500_000;
const maxStyles = 40_000;

export const comparisonTextLimit = maxChars;

export function captureText(text: string): TerminalSnapshot {
  const normalized = text.replace(/\r\n?/g, '\n');
  const lines = normalized.slice(0, maxChars).split('\n');
  if (lines.at(-1) === '') lines.pop();
  return { lines: lines.slice(0, maxRows).map(value => ({ text: value, styles: [] })),
    scope: 'text', truncated: normalized.length > maxChars || lines.length > maxRows };
}

function hexColor(value: number) {
  return '#' + value.toString(16).padStart(6, '0');
}

function ansiColors(theme: ITheme) {
  const colors = paletteKeys.map((key, index) => theme[key] ?? defaultPalette[index]);
  for (const r of cube) for (const g of cube) for (const b of cube) {
    colors.push(hexColor((r << 16) | (g << 8) | b));
  }
  for (let index = 0; index < 24; index++) colors.push(hexColor((8 + index * 10) * 0x010101));
  theme.extendedAnsi?.slice(0, 240).forEach((color, index) => { if (color) colors[16 + index] = color; });
  return colors;
}

function cellStyle(cell: IBufferCell, palette: string[], theme: ITheme, brightenBold: boolean): CSSProperties {
  const fg = cell.getFgColor();
  const bg = cell.getBgColor();
  const bold = !!cell.isBold();
  let color = cell.isFgRGB() ? hexColor(fg) : cell.isFgPalette() ? palette[bold && brightenBold && fg < 8 ? fg + 8 : fg] : undefined;
  let backgroundColor = cell.isBgRGB() ? hexColor(bg) : cell.isBgPalette() ? palette[bg] : undefined;
  if (cell.isInverse()) [color, backgroundColor] = [backgroundColor ?? theme.background, color ?? theme.foreground];
  const decorations = [cell.isUnderline() && 'underline', cell.isStrikethrough() && 'line-through', cell.isOverline() && 'overline'];
  return {
    color: cell.isInvisible() ? 'transparent' : color,
    backgroundColor,
    fontWeight: bold ? 700 : undefined,
    fontStyle: cell.isItalic() ? 'italic' : undefined,
    opacity: cell.isDim() ? 0.5 : undefined,
    textDecorationLine: decorations.filter(Boolean).join(' ') || undefined,
  };
}

function logicalStart(buffer: IBuffer, end: number, first: number) {
  let start = end - 1;
  while (start > first && buffer.getLine(start)?.isWrapped) start--;
  return start;
}

const hostPrompt = new RegExp(hostPromptPattern);

function promptRange(buffer: IBuffer, end: number) {
  let current: { name: string; end: number; length: number } | undefined;
  while (end > 0) {
    const start = logicalStart(buffer, end, 0);
    if (buffer.getLine(start)?.isWrapped) break;
    let text = '';
    for (let row = start; row < end && text.length < 1024; row++) {
      text += buffer.getLine(row)?.translateToString(row === end - 1) ?? '';
    }
    const marker = hostPrompt.exec(text)?.[0];
    if (marker) {
      const name = marker.trimStart();
      if (current?.name === name) return { start, end: current.end, lastLength: current.length };
      current ??= { name, end, length: marker.length };
    }
    end = start;
  }
}

export function captureTerminal(term: Terminal): TerminalSnapshot {
  const buffer = term.buffer.active;
  const theme = term.options.theme ?? {};
  const palette = ansiColors(theme);
  const brightenBold = term.options.drawBoldTextInBrightColors ?? true;
  const cell = buffer.getNullCell();
  const lines: TextLine[] = [];
  const currentRow = buffer.viewportY < buffer.baseY ? buffer.viewportY + term.rows - 1 : buffer.baseY + buffer.cursorY;
  const visibleEnd = Math.min(buffer.length, currentRow + 1);
  const range = promptRange(buffer, visibleEnd);
  const scope = range ? 'prompt' : 'history';
  let end = range?.end ?? visibleEnd;
  let usedChars = 0;
  let usedStyles = 0;
  const first = range?.start ?? Math.max(0, end - maxRows);
  const lineLimit = range ? Infinity : fallbackLines;

  for (let count = 0; count < lineLimit && end > first; count++) {
    const start = logicalStart(buffer, end, first);
    const limit = range?.end === end ? range.lastLength : Infinity;
    let text = '';
    const styles: StyledRange[] = [];
    let previousStyle = '';
    for (let row = start; row < end && text.length < limit; row++) {
      const line = buffer.getLine(row);
      if (!line) continue;
      const chars = line.translateToString(row === end - 1).slice(0, limit - text.length);
      const offset = text.length;
      text += chars;
      if (usedChars + text.length > maxChars) return { lines: lines.reverse(), truncated: true, scope };
      let position = offset;
      for (let column = 0; column < line.length && position < text.length; column++) {
        const value = line.getCell(column, cell);
        if (!value?.getWidth()) continue;
        const next = Math.min(text.length, position + (value.getChars().length || 1));
        if (value.isAttributeDefault()) {
          previousStyle = '';
        } else {
          const style = cellStyle(value, palette, theme, brightenBold);
          const signature = JSON.stringify(style);
          if (signature === previousStyle) styles[styles.length - 1].end = next;
          else {
            styles.push({ start: position, end: next, style });
            previousStyle = signature;
          }
        }
        position = next;
      }
      if (usedStyles + styles.length > maxStyles) return { lines: lines.reverse(), truncated: true, scope };
    }
    if (text || lines.length) {
      lines.push({ text, styles });
      usedChars += text.length;
      usedStyles += styles.length;
    }
    end = start;
  }
  return { lines: lines.reverse(), truncated: !range && end > 0, scope };
}
