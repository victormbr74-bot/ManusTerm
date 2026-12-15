import { Terminal } from '@xterm/xterm';
import { expect, test } from 'vitest';
import { compareLines } from './diff';
import { captureTerminal } from './snapshot';

function lines(...text: string[]) {
  return text.map(line => ({ text: line, styles: [] }));
}

test('aligns common lines around insertions and finds changed words', () => {
  const { rows } = compareLines(lines('start', 'port 22', 'keep', 'last'), lines('start', 'log', 'keep', 'last', 'end'));
  expect(rows.map(row => [row.kind, row.left?.number, row.right?.number])).toEqual([
    ['same', 1, 1], ['changed', 2, 2], ['same', 3, 3], ['same', 4, 4], ['added', undefined, 5],
  ]);
  const modified = compareLines(lines('port 22'), lines('port 23')).rows[0];
  expect(modified.left?.changes).toEqual([{ start: 5, end: 7 }]);
  expect(modified.right?.changes).toEqual([{ start: 5, end: 7 }]);
});

test('keeps terminal colors across wrapped and wide characters', async () => {
  const terminal = new Terminal({ cols: 5, rows: 4, theme: { green: '#468c33' }, allowProposedApi: true });
  try {
    await new Promise<void>(resolve => terminal.write('x\x1b[32m你好abc\x1b[0m\r\n\x1b[38;2;10;20;30mEND', resolve));
    const result = captureTerminal(terminal);
    expect(result.truncated).toBe(false);
    expect(result.lines).toMatchObject([
      { text: 'x你好abc', styles: [{ start: 1, end: 6, style: { color: '#468c33' } }] },
      { text: 'END', styles: [{ start: 0, end: 3, style: { color: '#0a141e' } }] },
    ]);
  } finally { terminal.dispose(); }
});

test('falls back to up to 700 logical lines at the cursor or the displayed scrollback position without a prompt pair', async () => {
  const terminal = new Terminal({ cols: 9, rows: 5, scrollback: 3000, allowProposedApi: true });
  try {
    const rows = Array.from({ length: 850 }, (_, position) => 'row-' + position + '-wrapped');
    await new Promise<void>(resolve => terminal.write(rows.join('\r\n'), resolve));
    const live = captureTerminal(terminal);
    expect(live.scope).toBe('history');
    expect(live.lines.map(line => line.text)).toEqual(rows.slice(150));
    expect(live.truncated).toBe(true);
    terminal.scrollToLine(1515);
    const scrolled = captureTerminal(terminal);
    const last = terminal.buffer.active.viewportY + terminal.rows - 1;
    // The chosen screen row can end halfway through a wrapped text line.
    expect(scrolled.lines).toHaveLength(700);
    expect(scrolled.lines.at(-1)?.text).toBe(last % 2 ? rows[Math.floor(last / 2)] : rows[Math.floor(last / 2)].slice(0, 9));
    expect(scrolled.lines[0].text).toBe(rows[Math.floor(last / 2) - 699]);
  } finally { terminal.dispose(); }
});

test.each(['<11-022013-7_RT02>', '[11-022013-7_RT02]', '11-022013-7_RT02#'])(
  'captures the command between consecutive occurrences of %s',
  async prompt => {
    const terminal = new Terminal({ cols: 15, rows: 7, scrollback: 100, theme: { green: '#468c33' }, allowProposedApi: true });
    const current = '\x1b[32m' + prompt + '\x1b[0mnext-command';
    const previous = prompt + 'display status';
    const otherMode = prompt.startsWith('[') ? '<11-022013-7_RT02>' : '[11-022013-7_RT02]';
    try {
      await new Promise<void>(resolve => terminal.write([
        prompt + 'older-command', 'older output', previous, 'command output',
        otherMode + 'other mode', current, 'output after the current prompt',
      ].join('\r\n'), resolve));
      const snapshot = captureTerminal(terminal);
      expect(snapshot.scope).toBe('prompt');
      expect(snapshot.truncated).toBe(false);
      expect(snapshot.lines.map(line => line.text)).toEqual([previous, 'command output', otherMode + 'other mode', prompt]);
      expect(snapshot.lines.at(-1)?.styles).toMatchObject([{ start: 0, end: prompt.length, style: { color: '#468c33' } }]);
    } finally { terminal.dispose(); }
  },
);

test('keeps the previous prompt when the command produced more than 700 lines', async () => {
  const terminal = new Terminal({ cols: 80, rows: 8, scrollback: 1500, allowProposedApi: true });
  const output = Array.from({ length: 735 }, (_, index) => 'output ' + index);
  try {
    await new Promise<void>(resolve => terminal.write(['R1#show detail', ...output, 'R1#'].join('\r\n'), resolve));
    const snapshot = captureTerminal(terminal);
    expect(snapshot.scope).toBe('prompt');
    expect(snapshot.lines.map(line => line.text)).toEqual(['R1#show detail', ...output, 'R1#']);
  } finally { terminal.dispose(); }
});
