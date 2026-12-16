import { readPreference } from './preferences';

export type MappedAction = { kind: 'send'; value: string } | { kind: 'script'; path: string; script: 'vbs' | 'py' }
  | { kind: 'function'; name: string };
export type KeyMap = { name: string; enabled: boolean; skipped: number; entries: Record<string, MappedAction> };
export const keyMapPreference = 'manusterm.keyMap';

const keys: Record<string, string> = {
  BACK: 'Backspace', CLEAR: 'Clear', ESCAPE: 'Escape', PRIOR: 'PageUp', NEXT: 'PageDown',
  END: 'End', HOME: 'Home', LEFT: 'ArrowLeft', UP: 'ArrowUp', RIGHT: 'ArrowRight', DOWN: 'ArrowDown',
  INSERT: 'Insert', DELETE: 'Delete', RETURN: 'Enter', TAB: 'Tab', SPACE: ' ', PAUSE: 'Pause', NUMLOCK: 'NumLock',
  MULTIPLY: 'NumpadMultiply', ADD: 'NumpadAdd', SUBTRACT: 'NumpadSubtract', DIVIDE: 'NumpadDivide', DECIMAL: 'NumpadDecimal',
  BACKSLASH: '\\', SLASH: '/', QUESTION: '?', AT: '@', ASCIICIRCUM: '^', UNDERSCORE: '_',
};
const functions = /^(?:DISABLED|SB_(?:PAGE_UP|PAGE_DOWN|LINE_UP|LINE_DOWN|BEGIN|HOME|END)|VT_(?:CURSOR_(?:UP|DOWN|LEFT|RIGHT)|KEYPAD_(?:[0-9]|ENTER|COMMA|PERIOD|MINUS)|F(?:1[3-9]|20)|PF[1-4])|MENU_TAB_(?:[1-9]|10|NEXT|PREV|CLOSE))$/;

export function parseKeyMap(source: string, name: string): KeyMap | undefined {
  const lines = source.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const header = lines.findIndex(line => /^\s*Version\s*=\s*1\s*$/i.test(line));
  if (header < 0) return;
  const entries: Record<string, MappedAction> = {};
  let skipped = 0;
  let accepted = 0;
  for (const line of lines.slice(header + 1)) {
    if (/^\s*(?:[#;].*)?$/.test(line)) continue;
    const parts = /^\s*(N|[ACSE]+)\s+VK_(\w+)\s+(.+?)\s*$/i.exec(line);
    if (!parts) { skipped++; continue; }
    const flags = parts[1].toUpperCase();
    const code = parts[2].toUpperCase();
    const key = keys[code] ?? (/^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4]))$/.test(code)
      ? code : /^NUMPAD\d$/.test(code) ? 'Numpad' + code.at(-1) : undefined);
    const value = parts[3];
    const scriptPath = /^RUN(?:\s+|:)\s*(?:"(.+)"|(.+))$/i.exec(value);
    const path = scriptPath?.[1] ?? scriptPath?.[2];
    let action: MappedAction | undefined;
    if (value[0] === '"' && value.endsWith('"') && value.length <= 4002) {
      action = { kind: 'send', value: value.slice(1, -1).replace(/\\"/g, '"') };
    } else if (path && /\.(py|vbs)$/i.test(path) && path.length <= 4000) {
      action = { kind: 'script', path, script: /\.py$/i.test(path) ? 'py' : 'vbs' };
    } else if (functions.test(value.toUpperCase())) {
      action = { kind: 'function', name: value.toUpperCase() };
    }
    if (!key || !action || accepted >= 2048) { skipped++; continue; }
    const shortcut = signature(key, flags.includes('C'), flags.includes('A'), flags.includes('S'), flags.includes('E'));
    if (!entries[shortcut]) accepted++;
    entries[shortcut] = action;
  }
  return { name: name.slice(0, 150), enabled: false, entries, skipped };
}

function signature(key: string, ctrl: boolean, alt: boolean, shift: boolean, enhanced: boolean) {
  return [ctrl ? 'C' : '', alt ? 'A' : '', shift ? 'S' : '', enhanced ? 'E' : '', key].join('|');
}

export function mappedKey(map: KeyMap | undefined, event: KeyboardEvent): MappedAction | undefined {
  if (!map?.enabled || event.isComposing || event.metaKey || event.getModifierState('AltGraph')) return;
  const { ctrlKey, altKey, shiftKey, code, location } = event;
  let key = /^[a-z]$/i.test(event.key) ? event.key.toUpperCase() : event.key;
  if (/^Digit\d$/.test(code) && !map.entries[signature(key, ctrlKey, altKey, shiftKey, false)]) key = code.slice(5);
  if (location === 3 && (/^Numpad(?:Add|Subtract|Multiply|Divide)$/.test(code) ||
    (code === 'NumpadDecimal' && /^[.,]$/.test(key)) ||
    (/^Numpad\d$/.test(code) && /^\d$/.test(key)))) key = code;
  const enhanced = /^(?:Arrow|Insert|Delete|Home|End|Page|NumLock|NumpadDivide|NumpadEnter)/.test(code);
  const exact = map.entries[signature(key, ctrlKey, altKey, shiftKey, enhanced)];
  return exact ?? (enhanced ? map.entries[signature(key, ctrlKey, altKey, shiftKey, false)] : undefined);
}

export function readKeyMap(): KeyMap | undefined {
  const value = readPreference(keyMapPreference) as Partial<KeyMap> | null | undefined;
  if (!value || typeof value.name !== 'string' || typeof value.skipped !== 'number' ||
    !value.entries || typeof value.entries !== 'object') return;
  const entries = Object.fromEntries(Object.entries(value.entries).slice(0, 2048).filter(([, action]) =>
    action?.kind === 'send' && typeof action.value === 'string' && action.value.length <= 4000 ||
    action?.kind === 'function' && functions.test(action.name) ||
    action?.kind === 'script' && (action.script === 'py' || action.script === 'vbs') &&
      typeof action.path === 'string' && action.path.length <= 4000));
  return { name: value.name.slice(0, 150), skipped: value.skipped, enabled: value.enabled === true, entries };
}
