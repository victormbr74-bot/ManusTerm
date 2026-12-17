import { describe, expect, it } from 'vitest';
import { displaySignature, eventSignature, keyFunctions, mappedKey, parseKeyMap, validMappedAction, type KeyMap } from './keymap';
import { parseSendString } from './send-string';

function event(key: string, code: string, options: Partial<KeyboardEvent> = {}) {
  return { key, code, getModifierState: () => false, ...options } as KeyboardEvent;
}

describe('SecureCRT keyboard maps', () => {
  it('preserves modifiers, extended keys, octal input and local script paths', () => {
    const fixture = [
      'Version = 1',
      'N VK_BACK "\\010"',
      'N VK_DELETE "\\177"',
      'E VK_DELETE "\\e[3~"',
      'AC VK_F13 RUN "C:\\Fixtures\\show ports.py"',
      'CSE VK_UP VT_PF1',
      'CS VK_F4 MENU_SEND_COMMANDS_TO_ALL_SESSIONS',
      'A VK_F6 DISABLED',
    ].join('\r\n');
    const map = parseKeyMap(fixture, 'fixture.key')!;
    expect(map.enabled).toBe(false);
    expect(map.skipped).toBe(1);
    expect(mappedKey(map, event('Backspace', 'Backspace'))).toBeUndefined();
    map.enabled = true;
    const backspace = mappedKey(map, event('Backspace', 'Backspace'));
    expect(backspace?.kind === 'send' && parseSendString(backspace.value)).toEqual(['\b']);
    expect(mappedKey(map, event('Delete', 'Delete'))).toEqual({ kind: 'send', value: '\\e[3~' });
    expect(mappedKey(map, event('Delete', 'NumpadDecimal', { location: 3 }))).toEqual({ kind: 'send', value: '\\177' });
    expect(mappedKey(map, event('F13', 'F13', { altKey: true, ctrlKey: true }))).toEqual({
      kind: 'script', path: 'C:\\Fixtures\\show ports.py', script: 'py',
    });
    expect(mappedKey(map, event('ArrowUp', 'ArrowUp', { ctrlKey: true, shiftKey: true }))).toEqual({ kind: 'function', name: 'VT_PF1' });
    expect(mappedKey(map, event('F6', 'F6', { altKey: true }))).toEqual({ kind: 'function', name: 'DISABLED' });
  });

  it('captures edited keys in the signature that mappedKey looks up', () => {
    const map = { name: 'custom', enabled: true, skipped: 0, entries: {} as KeyMap['entries'] };
    const f5 = eventSignature(event('F5', 'F5', { ctrlKey: true, shiftKey: true }))!;
    const digit = eventSignature(event('!', 'Digit1', { shiftKey: true }))!;
    const arrow = eventSignature(event('ArrowUp', 'ArrowUp'))!;
    map.entries[f5] = { kind: 'send', value: 'show clock\\r' };
    map.entries[digit] = { kind: 'function', name: 'MENU_TAB_1' };
    map.entries[arrow] = { kind: 'function', name: 'SB_LINE_UP' };
    expect(mappedKey(map, event('F5', 'F5', { ctrlKey: true, shiftKey: true }))).toEqual({ kind: 'send', value: 'show clock\\r' });
    expect(mappedKey(map, event('!', 'Digit1', { shiftKey: true }))).toEqual({ kind: 'function', name: 'MENU_TAB_1' });
    expect(mappedKey(map, event('ArrowUp', 'ArrowUp'))).toEqual({ kind: 'function', name: 'SB_LINE_UP' });
    expect(displaySignature(f5)).toBe('Ctrl+Shift+F5');
    expect(displaySignature(arrow)).toBe('↑ (ext.)');
    expect(eventSignature(event('Shift', 'ShiftLeft', { shiftKey: true }))).toBeUndefined();
  });

  it('validates hand-edited actions', () => {
    expect(validMappedAction({ kind: 'send', value: '' })).toBe(false);
    expect(validMappedAction({ kind: 'script', script: 'vbs', path: 'C:\\x\\run.py' })).toBe(false);
    expect(validMappedAction({ kind: 'script', script: 'py', path: 'C:\\x\\run.py' })).toBe(true);
    expect(validMappedAction({ kind: 'function', name: 'MENU_SEND_COMMANDS_TO_ALL_SESSIONS' })).toBe(false);
    expect(keyFunctions).toContain('MENU_TAB_10');
    expect(keyFunctions.every(name => validMappedAction({ kind: 'function', name }))).toBe(true);
  });

  it('rejects a non-keymap file', () => {
    expect(parseKeyMap('N VK_BACK "\\010"', 'text.key')).toBeUndefined();
  });
});
