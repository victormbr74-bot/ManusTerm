import { DEFAULT_SCROLLBACK, MAX_SCROLLBACK, type Profile, type TerminalSettings, type TerminalType } from './services/desktop';
import { GENERAL_GROUP, MAX_BUTTON_GROUPS, MAX_CUSTOM_BUTTONS, type Button, type ButtonAction, type ButtonGroup } from './preferences';

/** Import helpers for SecureCRT configuration files (ButtonBarV3/V5.ini and Sessions/*.ini). */

export type ImportedButton = { label: string; text: string; action: ButtonAction };
export type ImportedButtonGroup = { name: string; buttons: ImportedButton[] };
export type ButtonBarImport = {
  groups: ImportedButtonGroup[];
  /** Entries whose function ManusTerm cannot run (for example MENU or LAUNCH, or scripts other than .vbs/.py). */
  skipped: number;
  /** Variables such as ${VDS_USER_DATA_PATH} that RUN paths reference and that still need a value. */
  variables: string[];
};
export type SessionImport = {
  profile: Omit<Profile, 'id'>;
  /** Name of the SecureCRT button bar linked to the session, when the session selects one. */
  buttonGroup?: string;
};
export type SessionSkip = { path: string; reason: 'protocol' | 'host' | 'username' | 'template' | 'invalid' };

const MAX_LABEL = 48;
const MAX_TEXT = 4000;
const MAX_GROUP = 48;

function entryLines(source: string) {
  return source.replace(/^﻿/, '').split(/\r\n?|\n/);
}

/** Splits a SecureCRT list value on commas that are not preceded by a backslash escape. */
export function splitEscaped(value: string) {
  const fields: string[] = [];
  let current = '';
  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (char === '\\' && index + 1 < value.length) { current += char + value[++index]; continue; }
    if (char === ',') { fields.push(current); current = ''; continue; }
    current += char;
  }
  fields.push(current);
  return fields;
}

/** Decodes the INI escapes: \\ → \, \r → CR, \n → LF, \t → TAB, \, → comma, \" → quote. */
export function unescapeIni(value: string) {
  return value.replace(/\\([\\rnt,"])/g, (_, char: string) =>
    char === 'r' ? '\r' : char === 'n' ? '\n' : char === 't' ? '\t' : char);
}

/**
 * SecureCRT shows each command of a send string on its own line in the button editor, while the explicit \r escape
 * is what presses Enter. ManusTerm sends a raw line break as Enter, so drop the break that follows an explicit \r or
 * pause escape to avoid sending every command twice.
 */
export function toSendString(value: string) {
  return value
    .replace(/(\\r|\\p(?:\{\d{1,6}\})?)([ \t]*)\r?\n/g, '$1$2')
    .replace(/\r\n?/g, '\n')
    .replace(/\n+$/, '');
}

export function resolveVariables(path: string, values: Record<string, string>) {
  return path.replace(/\$\{(\w+)\}/g, (match, name: string) => {
    const value = values[name]?.trim().replace(/[\\/]+$/, '');
    return value ? value : match;
  });
}

function scriptAction(path: string): ButtonAction | undefined {
  if (/\.vbs$/i.test(path)) return 'vbs';
  if (/\.py$/i.test(path)) return 'py';
}

export function parseButtonBar(source: string, variables: Record<string, string> = {}): ButtonBarImport {
  const lines = entryLines(source);
  const order: string[] = [];
  const groups = new Map<string, ImportedButtonGroup>();
  const referenced = new Set<string>();
  let current: ImportedButtonGroup | undefined;
  let skipped = 0;
  let recognized = false;
  for (const line of lines) {
    const list = /^\s*S:"Button Bar List"=(.*)$/i.exec(line);
    if (list) {
      recognized = true;
      current = undefined;
      for (const match of list[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)) order.push(unescapeIni(match[1]).trim());
      continue;
    }
    const header = /^\s*Z:"((?:[^"\\]|\\.)*)"=[\da-f]{8}\s*$/i.exec(line);
    if (header) {
      recognized = true;
      const name = unescapeIni(header[1]).trim().slice(0, MAX_GROUP) || 'Default';
      current = groups.get(name) ?? { name, buttons: [] };
      groups.set(name, current);
      continue;
    }
    if (/^\s*[SDBZ]:"/.test(line)) { current = undefined; continue; }
    if (!current || !line.trim()) continue;
    const [command = '', argument = '', label = ''] = splitEscaped(line.trim());
    const name = unescapeIni(label).trim().slice(0, MAX_LABEL);
    const value = unescapeIni(argument);
    const kind = command.trim().toUpperCase();
    if (kind === 'SEND') {
      const text = toSendString(value);
      if (!text || text.length > MAX_TEXT) { skipped++; continue; }
      current.buttons.push({ label: name || text.slice(0, MAX_LABEL), text, action: 'send' });
    } else if (kind === 'RUN') {
      const raw = value.trim().replace(/^"(.*)"$/, '$1');
      for (const match of raw.matchAll(/\$\{(\w+)\}/g)) referenced.add(match[1]);
      const path = resolveVariables(raw, variables);
      const action = scriptAction(path);
      // A path that still holds an unresolved variable cannot run: ManusTerm requires absolute script paths.
      if (!action || path.length > MAX_TEXT || /\$\{\w+\}/.test(path)) { skipped++; continue; }
      current.buttons.push({ label: name || path.split(/[\\/]/).at(-1) || path, text: path, action });
    } else if (/^[A-Z_]+$/.test(kind)) {
      skipped++;
    }
  }
  if (!recognized) throw new Error('Unsupported button bar');
  const rank = (name: string) => { const index = order.indexOf(name); return index < 0 ? order.length : index; };
  const sorted = [...groups.values()].sort((first, second) => rank(first.name) - rank(second.name));
  return { groups: sorted, skipped, variables: [...referenced].filter(name => !variables[name]?.trim()) };
}

function iniFields(source: string) {
  const fields = new Map<string, string>();
  for (const line of entryLines(source)) {
    const match = /^([SD]):"([^"]+)"=(.*)$/.exec(line);
    if (match && !fields.has(match[2])) fields.set(match[2], match[1] === 'D' ? String(parseInt(match[3], 16)) : match[3]);
  }
  return fields;
}

function clamp(value: number | undefined, min: number, max: number, fallback: number) {
  return value === undefined || !Number.isFinite(value) ? fallback : Math.min(max, Math.max(min, Math.round(value)));
}

function terminalType(emulation: string | undefined, color256: boolean): TerminalType {
  const value = emulation?.trim().toLowerCase() ?? '';
  if (value === 'xterm') return color256 ? 'xterm-256color' : 'xterm';
  if (/^vt\d+$/.test(value)) return 'vt100';
  return 'xterm-256color';
}

/**
 * Converts one SecureCRT session file. `path` is the path relative to the Sessions folder (for example
 * "Lab/Switches/core.ini"), which provides the profile folder and name.
 */
export function parseSession(source: string, path: string): SessionImport | SessionSkip {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
  const sessionsRoot = parts.map(part => part.toLowerCase()).lastIndexOf('sessions');
  const relative = sessionsRoot >= 0 ? parts.slice(sessionsRoot + 1) : parts;
  const file = relative.at(-1) ?? '';
  const name = file.replace(/\.ini$/i, '').trim();
  if (!/\.ini$/i.test(file) || /^__FolderData__$/i.test(name) || relative.length === 1 && /^default$/i.test(name)) {
    return { path, reason: 'template' };
  }
  const fields = iniFields(source);
  if (!fields.size) return { path, reason: 'invalid' };
  if (fields.get('Is Session') === '0') return { path, reason: 'template' };
  const protocolName = fields.get('Protocol Name')?.trim().toLowerCase();
  const protocol = protocolName === 'ssh2' ? 'ssh' : protocolName === 'telnet' ? 'telnet' : undefined;
  if (!protocol) return { path, reason: 'protocol' };
  const host = fields.get('Hostname')?.trim() ?? '';
  if (!host) return { path, reason: 'host' };
  const username = protocol === 'ssh' ? fields.get('Username')?.trim() ?? '' : '';
  if (protocol === 'ssh' && !username) return { path, reason: 'username' };
  const port = Number(fields.get(protocol === 'ssh' ? '[SSH2] Port' : 'Port'));
  const terminal: TerminalSettings = {
    term: terminalType(fields.get('Emulation'), fields.get('Enable Xterm-256color') === '1'),
    cols: clamp(Number(fields.get('Cols')), 2, 1000, 80),
    rows: clamp(Number(fields.get('Rows')), 2, 500, 24),
    scrollback: clamp(Number(fields.get('Scrollback')), 0, MAX_SCROLLBACK, DEFAULT_SCROLLBACK),
  };
  const bar = fields.get('User Button Bar Name')?.trim();
  return {
    profile: {
      name: name.slice(0, 120), folder: relative.slice(0, -1).join('/').slice(0, 240), protocol,
      endpoint: { host, port: clamp(port, 1, 65535, protocol === 'ssh' ? 22 : 23) }, username, terminal,
    },
    buttonGroup: fields.get('User Button Bar') !== '0' && bar ? bar.slice(0, MAX_GROUP) : undefined,
  };
}

export const passwordLabel = /senha|password|passwd|\bpwd\b|\bpass\b/i;

/**
 * Adds imported groups and buttons to the current toolbar. Groups are matched by name, buttons identical to an existing
 * one in the same group are kept once, and the SecureCRT order is preserved after the buttons already in each group.
 */
export function mergeButtonGroups(imported: ImportedButtonGroup[], buttons: Button[], groups: ButtonGroup[],
  newId: () => string = () => crypto.randomUUID()) {
  const nextGroups = [...groups];
  const nextButtons = [...buttons];
  let custom = buttons.filter(button => button.kind === 'text').length;
  let added = 0;
  let duplicates = 0;
  let limited = false;
  const touched = new Set<string>();
  for (const group of imported) {
    const name = group.name.trim().slice(0, 48);
    if (!name || !group.buttons.length) continue;
    let target = nextGroups.find(item => item.name.trim().toLowerCase() === name.toLowerCase());
    if (!target) {
      if (nextGroups.length >= MAX_BUTTON_GROUPS) { limited = true; continue; }
      target = { id: newId(), name };
      nextGroups.push(target);
    }
    const id = target.id;
    for (const button of group.buttons) {
      const exists = nextButtons.some(item => item.kind === 'text' && (item.group ?? GENERAL_GROUP) === id &&
        item.label === button.label && item.text === button.text && item.action === button.action);
      if (exists) { duplicates++; continue; }
      if (custom >= MAX_CUSTOM_BUTTONS) { limited = true; break; }
      nextButtons.push({ kind: 'text', id: newId(), label: button.label, text: button.text, action: button.action,
        group: id, visible: true, shortcut: '' });
      custom++;
      added++;
      touched.add(id);
    }
  }
  return { buttons: nextButtons, groups: nextGroups, added, duplicates, limited, groupCount: touched.size };
}

export function isSessionSkip(value: SessionImport | SessionSkip): value is SessionSkip {
  return 'reason' in value;
}
