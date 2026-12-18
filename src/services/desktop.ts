import { invoke, isTauri } from '@tauri-apps/api/core';
import type { ScriptKind } from '../preferences';

export type Endpoint = { host: string; port: number };
export type Dimensions = { cols: number; rows: number };
export type TerminalType = 'xterm-256color' | 'xterm' | 'vt100';
export type TerminalSettings = Dimensions & { term: TerminalType; scrollback: number };
/** Scrollback limits, in lines. SecureCRT allows up to 128,000. Each line held costs memory, so the maximum stays bounded. */
export const MAX_SCROLLBACK = 200_000;
export const DEFAULT_SCROLLBACK = 100_000;
export const defaultSshTerminal: TerminalSettings = { term: 'xterm-256color', cols: 80, rows: 24, scrollback: DEFAULT_SCROLLBACK };
export type Shell = 'default' | 'cmd' | 'wsl' | 'bash';
export type Protocol = 'ssh' | 'telnet';
export type Auth = { method: 'auto' } | { method: 'key'; path: string; passphrase: string };
export type SerialSettings = { port: string; baud: number; dataBits: number; stopBits: number;
  parity: 'none' | 'even' | 'odd'; flow: 'none' | 'hardware' | 'software' };
export type Connection = { protocol: 'local'; shell: Shell }
  | { protocol: 'serial'; settings: SerialSettings }
  | { protocol: 'ssh'; endpoint: Endpoint; username: string; auth: Auth; term: TerminalType }
  | { protocol: 'telnet'; endpoint: Endpoint; acknowledged: boolean };
export type Profile = { id: number | null; name: string; folder: string; protocol: Protocol; endpoint: Endpoint; username: string; terminal: TerminalSettings };
export type SshAlgorithms = { ciphers: string[]; macs: string[]; hostKeys: string[]; keyExchange: string[]; compression: string[] };
export type Start = { kind: 'opened'; id: number };
export type SshPrompt = { round: number } & (
  { kind: 'trust'; fingerprint: string; legacy?: boolean } |
  { kind: 'challenge'; password: boolean; name: string; instructions: string; prompts: { label: string; echo: boolean }[] });
export type TerminalControl = SshPrompt | { kind: 'ready'; round: 0 };
export type SftpListing = { path: string; entries: { name: string; directory: boolean; file: boolean; size?: number }[]; limited: boolean };

export type UpdateEdition = 'windowsPortable' | 'windowsSetup' | 'windowsMsi' | 'macApp' | 'macPortable' | 'unsupported';
export type UpdateInfo = {
  current: string; latest: string; available: boolean; installable: boolean; edition: UpdateEdition; notes: string; page: string;
};

export const native = isTauri;
export const desktop = {
  /**
   * Asks GitHub for the latest release through the webview first: it uses the browser's network settings (proxy
   * scripts, VPN, proxy login, company certificates). When that fails, the backend tries with the system curl,
   * and its error, with curl's own detail, is the one reported.
   */
  checkUpdate: async () => {
    try {
      const response = await fetch('https://api.github.com/repos/victormbr74-bot/ManusTerm/releases/latest', {
        headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(String(response.status));
      return await invoke<UpdateInfo>('update_check_web', { release: await response.text() });
    } catch {
      return invoke<UpdateInfo>('update_check');
    }
  },
  installUpdate: (version: string, when: 'now' | 'exit') => invoke<void>('update_install', { version, when }),
  start: (request: Connection, { cols, rows }: Dimensions = defaultSshTerminal) =>
    invoke<Start>('terminal_start', { request, dimensions: { cols, rows } }),
  clone: (id: number, { cols, rows }: Dimensions = defaultSshTerminal) =>
    invoke<Start>('terminal_clone', { id, dimensions: { cols, rows } }),
  pickScript: (scriptKind: ScriptKind) => invoke<string | null>('terminal_script_pick', { scriptKind }),
  runScript: (scriptKind: ScriptKind, path: string) =>
    invoke<Start>('terminal_script_start', { scriptKind, path, dimensions: { cols: 80, rows: 24 } }),
  startSessionScript: (id: number | undefined, path: string, scriptKind: ScriptKind) =>
    invoke<boolean>('session_script_start', { id: id ?? null, path, scriptKind }),
  pollSessionScript: (id: number) => invoke<string>('session_script_poll', { id }),
  replySessionScript: (id: number, reply: string) => invoke<void>('session_script_reply', { id, reply }),
  stopSessionScript: (id: number) => invoke<void>('session_script_stop', { id }),
  sshAlgorithms: () => invoke<SshAlgorithms>('ssh_algorithms'),
  read: (id: number) => invoke<ArrayBuffer>('terminal_read', { id }),
  serialPorts: () => invoke<string[]>('serial_ports'),
  listSftp: (id: number, path: string) => invoke<SftpListing>('sftp_list', { id, path }),
  uploadSftp: (id: number, path: string) => invoke<boolean>('sftp_upload', { id, path }),
  downloadSftp: (id: number, path: string) => invoke<boolean>('sftp_download', { id, path }),
  startLog: (id: number) => invoke<boolean>('terminal_log_start', { id }),
  appendLog: (id: number, text: string) => invoke<void>('terminal_log_append', { id, text }),
  stopLog: (id: number) => invoke<void>('terminal_log_stop', { id }),
  respond: (id: number, round: number, answers: string[]) => invoke<void>('terminal_respond', { id, round, answers }),
  write: (id: number, data: string) => invoke<void>('terminal_write', { id, data }),
  telnetErase: (id: number) => invoke<void>('terminal_telnet_erase', { id }),
  resize: (id: number, dimensions: Dimensions) => invoke<void>('terminal_resize', { id, dimensions }),
  close: (id: number) => invoke<void>('terminal_close', { id }),
  profiles: () => invoke<Profile[]>('profiles_list'),
  save: (profile: Profile) => invoke<Profile>('profile_save', { profile }),
  delete: (id: number) => invoke<void>('profile_delete', { id }),
  pickSecureCrtSessions: () =>
    invoke<{ files: { path: string; text: string }[]; limited: boolean } | null>('securecrt_sessions_pick'),
  export: (transcript: string) => invoke<boolean>('transcript_save', { transcript }),
  openComparison: (title: string, value: Comparison) => invoke<void>('comparison_open', { title, light: value.light, snapshot: JSON.stringify(value) }),
  readComparison: async () => {
    const buffer = await invoke<ArrayBuffer>('comparison_read');
    return JSON.parse(new TextDecoder().decode(buffer)) as Comparison;
  },
};
import type { Comparison } from '../comparison/snapshot';
