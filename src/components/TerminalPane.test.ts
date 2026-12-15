import { describe, expect, it } from 'vitest';
import { inputChunks } from './TerminalPane';

describe('terminal IPC input', () => {
  it('keeps Unicode code points intact within the Rust byte limit', () => {
    const text = '界'.repeat(3999) + '🧪'.repeat(6200);
    const chunks = inputChunks(text);
    expect(chunks.join('')).toBe(text);
    expect(new TextEncoder().encode(chunks[0]).length).toBe(3999 * 3);
    const decoded = chunks.map(chunk => new TextDecoder().decode(new TextEncoder().encode(chunk)));
    expect(decoded.join('')).toBe(text);
    expect(chunks.every(chunk => new TextEncoder().encode(chunk).length <= 16384)).toBe(true);
  });

  it('does not enqueue packets for empty input', () => { expect(inputChunks('')).toEqual([]); });
});
