import type { ITheme } from '@xterm/xterm';
import type { Endpoint, Protocol } from './services/desktop';
import { storedPreference } from './preference-storage';

export type Theme = 'dark' | 'light' | 'system';
export type Palette = 'automatic' | 'classic' | 'floral' | 'green';
export type TerminalColors = { palette?: Palette; foreground?: string; background?: string };
/** copyOnSelect and rightClickPaste follow the SecureCRT/PuTTY mouse conventions and can be turned off separately. */
export type TerminalKeyboard = {
  backspace: 'auto' | 'bs' | 'del'; delete: 'standard' | 'bs' | 'del';
  copyOnSelect: boolean; rightClickPaste: boolean;
};
export type ServerBackspace = TerminalKeyboard['backspace'] | 'telnet-erase';
export type KeepAlive = { character: string; seconds: number };
export type ServerSettings = { backspace?: ServerBackspace; keepAlive?: KeepAlive };
export type HighlightRule = {
  id: string; name?: string; text: string; foreground: string; background?: string;
  caseSensitive: boolean; wholeWord?: boolean; regex?: boolean; regexLineMode?: boolean; regexSubstrings?: boolean;
};
export const MAX_HIGHLIGHT_TEXT = 1024;
export const MAX_HIGHLIGHTS = 512;
// SecureCRT button bars imported from ButtonBarV3/V5.ini often hold dozens of buttons across several groups.
export const MAX_CUSTOM_BUTTONS = 300;

const palettes: Record<Exclude<Palette, 'automatic'>, ITheme> = {
  classic: { foreground: '#f5f5f5', background: '#000000', black: '#1d1d1d', red: '#d74c4c',
    green: '#45b64d', yellow: '#d7b54e', blue: '#5e85e5', magenta: '#c772c4', cyan: '#4bc0c6',
    white: '#dedede', brightBlack: '#858585', brightRed: '#ff7979', brightGreen: '#75e07b',
    brightYellow: '#f3d96d', brightBlue: '#90abff', brightMagenta: '#ee9cdf', brightCyan: '#79e6e9',
    brightWhite: '#ffffff', selectionBackground: '#27435d' },
  floral: { foreground: '#31465b', background: '#faf4e4', black: '#24364b', red: '#a92f3c',
    green: '#247138', yellow: '#885d05', blue: '#2e59a0', magenta: '#8b3882', cyan: '#206d79',
    white: '#695e55', brightBlack: '#6b6560', brightRed: '#a82a31', brightGreen: '#216d38',
    brightYellow: '#895c00', brightBlue: '#3055a1', brightMagenta: '#8a3283', brightCyan: '#236979',
    brightWhite: '#473d33', selectionBackground: '#d4dfec' },
  green: { foreground: '#72e379', background: '#040704', black: '#17241b', brightBlack: '#7b937e',
    selectionBackground: '#264b36' },
};

export function readPreference(key: string): unknown {
  try { return JSON.parse(storedPreference(key) ?? 'null'); } catch { return undefined; }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function isHex(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

export function readTerminalColors(): TerminalColors {
  const value = record(readPreference('manusterm.terminalColors'));
  if (!value) return {};
  const palette = value.palette;
  return {
    palette: palette === 'classic' || palette === 'floral' || palette === 'green' ? palette : undefined,
    foreground: isHex(value.foreground) ? value.foreground : undefined,
    background: isHex(value.background) ? value.background : undefined,
  };
}

export function readTerminalKeyboard(): TerminalKeyboard {
  const value = record(readPreference('manusterm.terminalKeyboard'));
  return {
    backspace: value?.backspace === 'bs' || value?.backspace === 'del' ? value.backspace : 'auto',
    delete: value?.delete === 'bs' || value?.delete === 'del' ? value.delete : 'standard',
    copyOnSelect: value?.copyOnSelect !== false,
    rightClickPaste: value?.rightClickPaste !== false,
  };
}

export function serverKey(protocol: Protocol, { host, port }: Endpoint) {
  let normalized = host.trim().toLowerCase().replace(/\.$/, '');
  if (normalized.includes(':')) {
    try { normalized = new URL('http://[' + normalized + ']').hostname.slice(1, -1); }
    catch { /* The connection form and transport validate the address. */ }
  }
  return JSON.stringify([protocol, normalized, port]);
}

export function validKeepAlive(value: unknown): value is KeepAlive {
  const item = record(value);
  return typeof item?.character === 'string' && [...item.character].length === 1 && !/[\p{Cc}\p{Cs}]/u.test(item.character) &&
    typeof item.seconds === 'number' && Number.isInteger(item.seconds) && item.seconds >= 1 && item.seconds <= 86400;
}

export function readServerSettings(): Record<string, ServerSettings> {
  const value = record(readPreference('manusterm.serverSettings'));
  if (!value) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, raw]) => {
    const item = record(raw);
    const backspace = item?.backspace;
    const settings: ServerSettings = {
      backspace: backspace === 'auto' || backspace === 'bs' || backspace === 'del' || backspace === 'telnet-erase' ? backspace : undefined,
      keepAlive: validKeepAlive(item?.keepAlive) ? item.keepAlive : undefined,
    };
    return settings.keepAlive || settings.backspace ? [[key, settings]] : [];
  }));
}

export function terminalTheme(colors: TerminalColors, light: boolean): ITheme & { foreground: string; background: string } {
  const base = colors.palette && colors.palette !== 'automatic' ? palettes[colors.palette] : light
    ? { foreground: '#24344c', background: '#ffffff', selectionBackground: '#bdddff' }
    : { foreground: '#ebedef', background: '#000000', selectionBackground: '#28465e', black: '#262b31', brightBlack: '#86909c' };
  const foreground = colors.foreground ?? base.foreground ?? '#ebedef';
  const background = colors.background ?? base.background ?? '#000000';
  return { ...base, foreground, background, cursor: foreground, cursorAccent: background };
}

export function readHighlights(): HighlightRule[] {
  const data = readPreference('manusterm.highlights');
  if (!Array.isArray(data)) return [];
  const ids = new Set<string>();
  return data.slice(0, MAX_HIGHLIGHTS).flatMap(entry => {
    const rule = record(entry);
    if (!rule || typeof rule.id !== 'string' || ids.has(rule.id) || typeof rule.text !== 'string' || !isHex(rule.foreground)) return [];
    ids.add(rule.id);
    return [{ id: rule.id, name: typeof rule.name === 'string' ? rule.name.slice(0, 80) : undefined,
      text: rule.text.slice(0, MAX_HIGHLIGHT_TEXT), foreground: rule.foreground,
      background: isHex(rule.background) ? rule.background : undefined, caseSensitive: rule.caseSensitive === true,
      wholeWord: rule.wholeWord === true, regex: rule.regex === true, regexLineMode: rule.regexLineMode !== false,
      regexSubstrings: rule.regexSubstrings === true }];
  });
}

export const builtinIds = ['search', 'copy', 'paste', 'splitColumns', 'splitRows', 'unsplit', 'export',
  'quick', 'local', 'newProfile', 'sidebar', 'settings', 'closeTab', 'cloneTab', 'highlights', 'compare'] as const;
export type BuiltinId = typeof builtinIds[number];
export type ScriptKind = 'py' | 'vbs';
export type ButtonAction = 'literal' | 'send' | ScriptKind;
export function isScriptAction(action: ButtonAction): action is ScriptKind {
  return action === 'py' || action === 'vbs';
}
export type Button = { id: string; visible: boolean; shortcut: string } &
  ({ kind: 'builtin'; id: BuiltinId } | { kind: 'text'; label: string; text: string; action: ButtonAction; group?: string; color?: string });

export type ButtonGroup = { id: string; name: string };
export const GENERAL_GROUP = 'general';
export const MAX_BUTTON_GROUPS = 50;
export const profileGroupsPreference = 'manusterm.profileButtonGroups';

/** Button group name selected automatically when a saved profile opens, keyed by profile id. */
export function readProfileGroups(): Record<number, string> {
  const value = record(readPreference(profileGroupsPreference));
  if (!value) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([id, name]) =>
    /^\d{1,9}$/.test(id) && typeof name === 'string' && name.trim() ? [[Number(id), name.trim().slice(0, 48)]] : []));
}

export function readButtonGroups(): ButtonGroup[] {
  const data = readPreference('manusterm.buttonGroups');
  if (!Array.isArray(data)) return [];
  const seen = new Set([GENERAL_GROUP]);
  return data.slice(0, MAX_BUTTON_GROUPS).flatMap(entry => {
    const item = record(entry);
    if (!item || typeof item.id !== 'string' || seen.has(item.id) || typeof item.name !== 'string' || !item.name.trim()) return [];
    seen.add(item.id);
    return [{ id: item.id, name: item.name.trim().slice(0, 48) }];
  });
}

export function defaultButtons(mac: boolean): Button[] {
  const modifier = mac ? 'Meta' : 'Ctrl';
  const keys: Partial<Record<BuiltinId, string>> = { search: `${modifier}+F`, quick: `${modifier}+K`, local: `${modifier}+Shift+T` };
  return builtinIds.map((id, index) => ({ kind: 'builtin', id, visible: index < 7 || id === 'highlights' || id === 'compare', shortcut: keys[id] ?? '' }));
}

const terminalShortcutKeys = ['Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

function validShortcut(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:Meta\+)?([A-Za-z0-9]+)$/.exec(value);
  if (!match) return false;
  const key = match[1];
  if (/^F(?:[1-9]|1[0-2])$/.test(key)) return true;
  if (!/^[A-Z0-9]$/.test(key) && !terminalShortcutKeys.includes(key)) return false;
  const keys = value.split('+');
  return keys.slice(0, -1).some(key => key === 'Ctrl' || key === 'Alt' || key === 'Meta');
}

export function pressedShortcut(event: KeyboardEvent): string {
  if (event.isComposing || event.getModifierState('AltGraph')) return '';
  const key = terminalShortcutKeys.includes(event.key) ? event.key : event.key.toUpperCase();
  const value = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Meta', key]
    .filter(Boolean).join('+');
  return validShortcut(value) ? value : '';
}

export function displayShortcut(value: string, mac: boolean): string {
  return mac ? value.replace('Meta+', '⌘') : value.replace('Meta+', 'Win+');
}

export function readButtons(mac: boolean): Button[] {
  const defaults = defaultButtons(mac);
  const data = readPreference('manusterm.buttons');
  if (!Array.isArray(data)) return defaults;
  const result: Button[] = [];
  const ids = new Set<string>();
  const shortcuts = new Set<string>();
  for (const entry of data.slice(0, defaults.length + MAX_CUSTOM_BUTTONS)) {
    const item = record(entry);
    if (!item || typeof item.id !== 'string' || ids.has(item.id)) continue;
    const shortcut = validShortcut(item.shortcut) && !shortcuts.has(item.shortcut) ? item.shortcut : '';
    const builtin = defaults.find(button => button.id === item.id);
    const visible = typeof item.visible === 'boolean' ? item.visible : builtin?.visible ?? true;
    if (builtin?.kind === 'builtin' && item.kind === 'builtin') {
      result.push({ ...builtin, visible, shortcut });
    } else if (!builtin && item.kind === 'text' && typeof item.label === 'string' && typeof item.text === 'string') {
      const action = item.action === 'send' || item.action === 'py' || item.action === 'vbs' ? item.action : 'literal';
      result.push({ kind: 'text', id: item.id, label: item.label.slice(0, 48), text: item.text.slice(0, 4000), action, visible, shortcut,
        group: typeof item.group === 'string' ? item.group : undefined,
        color: isHex(item.color) ? item.color : undefined });
    } else continue;
    ids.add(item.id);
    if (shortcut) shortcuts.add(shortcut);
  }
  return [...result, ...defaults.filter(button => !ids.has(button.id)).map(button =>
    shortcuts.has(button.shortcut) ? { ...button, shortcut: '' } : button)];
}

/** Automatic update checks contact the GitHub API at startup; both settings stay on this computer. */
export type UpdatePreferences = { auto: boolean; skipped?: string };
export function readUpdatePreferences(): UpdatePreferences {
  const value = record(readPreference('manusterm.updates'));
  const skipped = value?.skipped;
  return { auto: value?.auto !== false,
    skipped: typeof skipped === 'string' && /^\d+\.\d+\.\d+$/.test(skipped) ? skipped : undefined };
}
