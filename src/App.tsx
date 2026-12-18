import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { version } from '../package.json';
import { portablePreferenceError, storedPreference, storePreference } from './preference-storage';
import { ArrowUpCircle, ArrowUpRight, Check, ChevronDown, ChevronRight, Clipboard, Columns2, Copy, CopyPlus, Download, FileCode, FileUp, Folder, FolderPlus, FolderTree, Highlighter, Maximize2, Minimize2, Minus, Pencil, Plus, Search, Server, Settings, SquareSplitHorizontal, SquareSplitVertical, Terminal as TerminalIcon, TextCursorInput, Trash2, X, Zap, type LucideIcon } from 'lucide-react';
import { Confirm, ConnectionDialog, Modal, SshDialog } from './components/Dialogs';
import { SettingsDialog, ToolbarItemDialog, type SettingsSection } from './components/SettingsDialog';
import { LibraryDialog, SerialDialog, SftpDialog, libraryPreference, readLibrary, type LibraryItem } from './components/WorkspaceDialogs';
import type { TerminalActions } from './components/TerminalPane';
import { errorMessage, messages, type Language, type Messages } from './locales/messages';
import { workspaceMessages } from './locales/workspace';
import { secureCrtMessages } from './locales/securecrt';
import { SecureCrtImportDialog } from './components/SecureCrtImport';
import { Mascot } from './components/Mascot';
import { mascotSay, mascotSignal } from './mascot';
import { UpdateDialog, type UpdateTiming } from './components/UpdateDialog';
import { updateMessages } from './locales/updates';
import { defaultSshTerminal, desktop, native, type Connection, type Profile, type SerialSettings, type Shell, type TerminalControl,
  type TerminalSettings, type UpdateInfo } from './services/desktop';
import { displayShortcut, GENERAL_GROUP, isScriptAction, MAX_BUTTON_GROUPS, MAX_CUSTOM_BUTTONS, pressedShortcut, readButtonGroups, readButtons,
  profileGroupsPreference, readHighlights, readPreference, readProfileGroups, readServerSettings, readTerminalColors, readTerminalKeyboard, readUpdatePreferences, serverKey, terminalTheme, validKeepAlive,
  type BuiltinId, type Button, type ButtonAction, type KeepAlive, type ScriptKind, type ServerSettings, type Theme } from './preferences';
import { parseSendString } from './send-string';
import { runSessionScript } from './session-script';
import { keyMapPreference, mappedKey, readKeyMap, type MappedAction } from './keymap';

type Tab = { id: number; title: string; protocol: Connection['protocol']; ended: boolean; shell?: Shell; profile?: Profile; server?: string;
  script?: { kind: ScriptKind; path: string }; serial?: SerialSettings; keepAlive?: KeepAlive; connecting?: boolean; prompt?: Exclude<TerminalControl, { kind: 'ready' }> };
type Menu = 'file' | 'edit' | 'view' | 'terminal' | 'window' | 'actions' | 'scripts';
const sidebarActions = ['search', 'export', 'highlights', 'compare'] as const;
const windowModes = ['tabs', 'columns', 'rows', 'cascade'] as const;
type WindowMode = typeof windowModes[number];
type CustomButton = Extract<Button, { kind: 'text' }>;
type ContextMenu = { x: number; y: number } &
  ({ kind: 'tab'; id: number } | { kind: 'toolbar'; buttonId?: string; trigger?: HTMLButtonElement });
type Sheet = { type: 'connect' | 'profile'; profile?: Profile } | { type: 'settings'; section?: SettingsSection } |
  { type: 'serial' | 'library' | 'securecrt' } | { type: 'sftp'; id: number; title: string } | { type: 'update'; info?: UpdateInfo; error?: unknown } |
  { type: 'toolbar'; mode: 'group' | 'button' | 'key'; button?: CustomButton } | { type: 'compare'; source: number; target: number } | { type: 'keepAlive'; id: number } | {
  type: 'confirm'; title: string; body: string; action: string; danger?: boolean; accept: () => void;
};
type FolderNode = { children: Map<string, FolderNode>; profiles: Profile[] };
const folderNode = (): FolderNode => ({ children: new Map(), profiles: [] });
const MAX_TAB_TITLE = 120;
const TerminalPane = lazy(() => import('./components/TerminalPane').then(module => ({ default: module.TerminalPane })));

function KeepAliveDialog({ m, value, persistent, close, save }: { m: Messages; value?: KeepAlive; persistent: boolean;
  close: () => void; save: (value?: KeepAlive) => void }) {
  const [character, setCharacter] = useState(value?.character ?? ' ');
  const valid = validKeepAlive({ character, seconds: 1 });
  return <Modal title={m.keepAlive} close={close} closeLabel={m.close}>
    <form className="connection-form" onSubmit={event => {
      event.preventDefault();
      const seconds = Number(new FormData(event.currentTarget).get('seconds'));
      const settings = { character, seconds };
      if (validKeepAlive(settings)) save(settings);
    }}>
      <fieldset>
        <p className="settings-help">{persistent ? m.keepAliveServerHelp : m.keepAliveHelp}</p>
        <label>{m.keepAliveCharacter}<input value={character} onChange={event => setCharacter(event.target.value)} maxLength={2}
          required spellCheck={false} data-initial-focus="" /></label>
        <label>{m.keepAliveSeconds}<input name="seconds" type="number" min={1} max={86400} list="keep-alive-intervals"
          defaultValue={value?.seconds ?? 60} required /></label>
        <datalist id="keep-alive-intervals">{[30, 50, 60, 120].map(seconds => <option key={seconds} value={seconds} />)}</datalist>
      </fieldset>
      <div className="dialog-actions">
        {value && <button type="button" onClick={() => save()}>{m.keepAliveDisable}</button>}
        <button type="button" onClick={close}>{m.cancel}</button>
        <button className="primary" disabled={!valid}>{m.save}</button>
      </div>
    </form>
  </Modal>;
}

function buildTree(profiles: Profile[]) {
  const root = folderNode();
  for (const profile of profiles) {
    let parent = root;
    for (const name of profile.folder.split('/').filter(Boolean)) {
      let child = parent.children.get(name);
      if (!child) { child = folderNode(); parent.children.set(name, child); }
      parent = child;
    }
    parent.profiles.push(profile);
  }
  return root;
}

function Brand() {
  return <span className="brand-mark" aria-hidden="true">
    <svg viewBox="0 0 48 48" fill="none"><path d="M10 34V15l9 9 5-5 5 5 9-9v19M19 34v-3m10 3v-3" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </span>;
}

const supportedThemes = ['dark', 'light', 'system'];
const windows = /windows/i.test(navigator.userAgent);
const mac = /macintosh|mac os/i.test(navigator.userAgent) && !windows;
const systemTheme = window.matchMedia('(prefers-color-scheme: light)');

function initialTheme(): Theme {
  const saved = storedPreference('manusterm.theme');
  return supportedThemes.includes(saved ?? '') ? saved as Theme : 'dark';
}

export default function App() {
  const [language, setLanguage] = useState<Language>(() => storedPreference('manusterm.language') === 'en' ? 'en' : 'pt-BR');
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [colors, setColors] = useState(readTerminalColors);
  const [keyboardSettings, setKeyboardSettings] = useState(readTerminalKeyboard);
  const [updates, setUpdates] = useState(readUpdatePreferences);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo>();
  const [updateSeen, setUpdateSeen] = useState(false);
  const [updateStaged, setUpdateStaged] = useState<string>();
  const [keyMap, setKeyMap] = useState(readKeyMap);
  const [library, setLibrary] = useState(readLibrary);
  const [logging, setLogging] = useState<number[]>([]);
  const [serverSettings, setServerSettings] = useState(readServerSettings);
  const [highlights, setHighlights] = useState(readHighlights);
  const [buttons, setButtons] = useState(() => readButtons(mac));
  const [groups, setGroups] = useState(readButtonGroups);
  const [profileGroups, setProfileGroups] = useState(readProfileGroups);
  const [selectedGroup, setGroup] = useState(() => {
    const saved = readPreference('manusterm.buttonGroup');
    return typeof saved === 'string' ? saved : GENERAL_GROUP;
  });
  const [systemLight, setSystemLight] = useState(systemTheme.matches);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [filter, setFilter] = useState('');
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [runningScripts, setRunningScripts] = useState<number[]>([]);
  const [active, setActive] = useState<number>();
  const [groupTabs, setGroupTabs] = useState<number[]>([]);
  const [orientation, setOrientation] = useState<'columns' | 'rows'>('columns');
  const [windowMode, setWindowMode] = useState<WindowMode>(() => {
    const saved = readPreference('manusterm.windowMode');
    return windowModes.find(mode => mode === saved) ?? 'tabs';
  });
  const [minimized, setMinimized] = useState<number[]>([]);
  const [maximized, setMaximized] = useState<number>();
  const [sidebar, setSidebar] = useState(true);
  const [menu, setMenu] = useState<Menu>();
  const [contextMenu, setContextMenu] = useState<ContextMenu>();
  const [renaming, setRenaming] = useState<number>();
  const renamingRef = useRef<number | undefined>(undefined);
  const [sheet, setSheet] = useState<Sheet>();
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<unknown>();
  const [notice, setNotice] = useState<{ text: string; error: boolean }>();
  const actions = useRef(new Map<number, TerminalActions>());
  const logRequests = useRef(new Set<number>());
  const sessionScripts = useRef(new Map<number, AbortController>());
  const dialogEpoch = useRef(0);
  const dragTab = useRef<number | undefined>(undefined);
  const openingLocal = useRef(false);
  const cloning = useRef(new Set<number>());
  const menuBar = useRef<HTMLElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const terminalArea = useRef<HTMLDivElement>(null);
  const m = messages[language];
  const w = workspaceMessages[language];
  const s = secureCrtMessages[language];
  const u = updateMessages[language];
  const light = theme === 'light' || theme === 'system' && systemLight;
  const appearance = useMemo(() => terminalTheme(colors, light), [colors, light]);
  const activeTab = tabs.find(tab => tab.id === active);
  const contextTab = contextMenu?.kind === 'tab' ? tabs.find(tab => tab.id === contextMenu.id) : undefined;
  const contextButton = contextMenu?.kind === 'toolbar'
    ? buttons.find((item): item is CustomButton => item.kind === 'text' && item.id === contextMenu.buttonId) : undefined;
  const toolbarFull = buttons.filter(item => item.kind === 'text').length >= MAX_CUSTOM_BUTTONS;
  const arranged = windowMode !== 'tabs';
  const grouped = !arranged && groupTabs.length === 2;
  const paneHeaders = arranged || grouped;
  const paneOrder = arranged ? tabs.map(tab => tab.id).filter(id => !minimized.includes(id)) : groupTabs;
  const visibleTabs = maximized === undefined ? paneOrder : [maximized];
  const terminalLayout = arranged ? windowMode : grouped ? orientation : 'single';
  const comparableTabs = tabs.filter(tab => !tab.connecting);
  const group = groups.some(item => item.id === selectedGroup) ? selectedGroup : GENERAL_GROUP;
  const groupName = groups.find(item => item.id === group)?.name ?? m.generalGroup;
  const count = tabs.filter(tab => !tab.ended && !tab.connecting).length;
  const searchTerm = filter.trim().toLocaleLowerCase(language);
  const tree = buildTree(profiles.filter(profile => [profile.name, profile.folder, profile.endpoint.host]
    .some(value => value.toLocaleLowerCase(language).includes(searchTerm))));

  useEffect(() => {
    const changed = (event: MediaQueryListEvent) => setSystemLight(event.matches);
    systemTheme.addEventListener('change', changed);
    return () => systemTheme.removeEventListener('change', changed);
  }, []);
  useEffect(() => {
    const failed = () => setNotice({ text: errorMessage('portablePreferences', language), error: true });
    window.addEventListener(portablePreferenceError, failed);
    return () => window.removeEventListener(portablePreferenceError, failed);
  }, [language]);
  useEffect(() => { storePreference('manusterm.theme', theme); }, [theme]);
  useEffect(() => { storePreference('manusterm.windowMode', JSON.stringify(windowMode)); }, [windowMode]);
  useEffect(() => {
    if (active !== undefined && windowMode !== 'tabs') {
      terminalArea.current?.querySelector('[data-pane-id="' + active + '"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [active, windowMode, maximized]);
  useEffect(() => { storePreference('manusterm.terminalColors', JSON.stringify(colors)); }, [colors]);
  useEffect(() => { storePreference('manusterm.terminalKeyboard', JSON.stringify(keyboardSettings)); }, [keyboardSettings]);
  useEffect(() => { storePreference('manusterm.updates', JSON.stringify(updates)); }, [updates]);
  // A check a few seconds after start, so it never delays opening the window, then every six hours. A new version
  // is announced by the robot and by a mark on the version button; nothing opens by itself.
  const autoUpdate = useRef({ ...updates, staged: undefined as string | undefined });
  useEffect(() => {
    if (!native() || navigator.webdriver) return;
    const check = () => {
      if (!autoUpdate.current.auto) return;
      desktop.checkUpdate().then(info => {
        const { skipped, staged } = autoUpdate.current;
        if (info?.available !== true || info.latest === skipped || info.latest === staged) return;
        // Found again an hour later, a version the user postponed is announced again by the robot.
        setAvailableUpdate(info);
        setUpdateSeen(false);
      }).catch(() => undefined);
    };
    const first = window.setTimeout(check, 8000);
    const periodic = window.setInterval(check, 60 * 60 * 1000);
    return () => { window.clearTimeout(first); window.clearInterval(periodic); };
  }, []);
  useEffect(() => { autoUpdate.current = { ...updates, staged: updateStaged }; }, [updates, updateStaged]);
  useEffect(() => {
    storePreference(keyMapPreference, keyMap ? JSON.stringify(keyMap) : null);
  }, [keyMap]);
  useEffect(() => { storePreference(libraryPreference, JSON.stringify(library)); }, [library]);
  useEffect(() => { storePreference('manusterm.serverSettings', JSON.stringify(serverSettings)); }, [serverSettings]);
  useEffect(() => { storePreference('manusterm.highlights', JSON.stringify(highlights)); }, [highlights]);
  useEffect(() => { storePreference('manusterm.buttons', JSON.stringify(buttons)); }, [buttons]);
  useEffect(() => { storePreference('manusterm.buttonGroups', JSON.stringify(groups)); }, [groups]);
  useEffect(() => { storePreference('manusterm.buttonGroup', JSON.stringify(group)); }, [group]);
  useEffect(() => {
    storePreference(profileGroupsPreference, Object.keys(profileGroups).length ? JSON.stringify(profileGroups) : null);
  }, [profileGroups]);
  useEffect(() => { storePreference('manusterm.language', language); document.documentElement.lang = language; }, [language]);
  useEffect(() => {
    if (!native()) return;
    let alive = true;
    void desktop.profiles().then(value => { if (alive) setProfiles(value); })
      .catch(error => { if (alive) setNotice({ text: errorMessage(error, 'pt-BR'), error: true }); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = window.setTimeout(() => setNotice(undefined), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!menu) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !menuBar.current?.contains(event.target)) setMenu(undefined);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setMenu(undefined);
      menuBar.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);

  useEffect(() => {
    if (!contextMenu) return;
    const trigger = contextMenu.kind === 'toolbar' ? contextMenu.trigger : undefined;
    if (contextMenu.kind === 'toolbar') contextMenuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !contextMenuRef.current?.contains(event.target)) setContextMenu(undefined);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setContextMenu(undefined);
      trigger?.focus();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [contextMenu]);

  function inform(text: string, error = false) { setNotice({ text, error }); }
  /** The version window: shows what is already known, and asks GitHub when nothing is. */
  async function checkForUpdates(fresh = false) {
    if (!requireDesktop()) return;
    if (availableUpdate && !fresh) { setUpdateSeen(true); openSheet({ type: 'update', info: availableUpdate }); return; }
    inform(u.checking);
    mascotSignal('thinking');
    try {
      const info = await desktop.checkUpdate();
      setAvailableUpdate(info.available ? info : undefined);
      setUpdateSeen(true);
      setNotice(undefined);
      openSheet({ type: 'update', info });
    } catch (error) {
      // The window still opens, with the installed version and the reason, so the user can try again.
      mascotSignal('confused');
      setNotice(undefined);
      openSheet({ type: 'update', error });
    }
  }
  /** A check the user asked the robot for: the answer comes in the robot's bubble, not in a dialog. */
  async function robotCheck() {
    const disable = w.mascotHints.disable;
    if (!native()) { mascotSay(`${w.mascotCheckFailed} ${disable}`); return; }
    try {
      const info = await desktop.checkUpdate();
      if (info.available && info.latest !== updateStaged) {
        // Asked for explicitly, a version skipped earlier is shown again; the robot's alert takes over the bubble.
        setAvailableUpdate(info);
        setUpdateSeen(false);
      } else if (info.available) {
        mascotSignal('happy');
        mascotSay(`${u.stagedButton(info.latest)}. ${disable}`, 6000);
      } else {
        mascotSignal('happy');
        mascotSay(`${w.mascotUpToDate(info.current)} ${disable}`, 6000);
      }
    } catch {
      mascotSignal('sad');
      mascotSay(`${w.mascotCheckFailed} ${disable}`, 7000);
    }
  }
  async function installUpdate(info: UpdateInfo, when: UpdateTiming) {
    try {
      await desktop.installUpdate(info.latest, when);
    } catch (error) { mascotSignal('crying'); throw error; }
    // "now" closes the app; "exit" leaves the sessions running and installs on close.
    setUpdateStaged(info.latest);
    mascotSignal('celebrating');
    openSheet();
    inform(u.stagedNote(info.latest));
  }
  function fail(error: unknown) { mascotSignal('angry'); inform(errorMessage(error, language), true); }
  function requireDesktop() {
    if (!native()) { inform(m.desktopRequired, true); return false; }
    return true;
  }

  function openSheet(next?: Sheet) {
    dialogEpoch.current++;
    setContextMenu(undefined);
    setPending(false); setFormError(undefined); setSheet(next);
    if (!next && active !== undefined &&
      (sheet?.type === 'settings' || sheet?.type === 'toolbar' || sheet?.type === 'keepAlive' || sheet?.type === 'confirm' ||
        sheet?.type === 'library' || sheet?.type === 'sftp' || sheet?.type === 'securecrt')) {
      requestAnimationFrame(() => actions.current.get(active)?.focus());
    }
  }

  function openConnection(profile?: Profile, title?: string) {
    if (!requireDesktop()) return;
    if (profile?.id != null) {
      const linked = profileGroups[profile.id];
      const target = linked === undefined ? undefined : groups.find(item => item.name === linked)?.id;
      if (target) setGroup(target);
    }
    if (profile?.protocol === 'ssh') {
      const terminal = profile.terminal ?? defaultSshTerminal;
      void connect({ protocol: 'ssh', endpoint: profile.endpoint, username: profile.username, auth: { method: 'auto' },
        term: terminal.term }, title ?? profile.name, terminal, profile);
    } else {
      openSheet({ type: 'connect', profile });
    }
  }
  function openProfile(profile?: Profile) { if (requireDesktop()) openSheet({ type: 'profile', profile }); }

  function selectTab(id: number) {
    if (id !== maximized) setMaximized(undefined);
    if (arranged) {
      setMinimized(current => current.filter(item => item !== id));
    } else if (!groupTabs.includes(id)) {
      setGroupTabs(current => current.length < 2 ? [id] : current.map(existing => existing === active ? id : existing));
    }
    setActive(id);
    if (active === id) actions.current.get(id)?.focus();
  }

  function changeWindowMode(mode: WindowMode) {
    setWindowMode(mode);
    setGroupTabs(active === undefined ? [] : [active]);
    setMinimized([]);
    setMaximized(undefined);
  }

  function minimizePane(id: number) {
    const remaining = paneOrder.filter(item => item !== id);
    if (!remaining.length) return;
    setMinimized(current => [...current, id]);
    if (maximized === id) setMaximized(undefined);
    if (active === id) setActive(remaining[Math.min(paneOrder.indexOf(id), remaining.length - 1)]);
  }

  function toggleMaximized(id: number) {
    setActive(id);
    setMaximized(current => current === id ? undefined : id);
  }

  function addTab(tab: Tab, splitFrom?: number) {
    setTabs(current => [...current, tab]);
    setActive(tab.id);
    setMaximized(undefined);
    setGroupTabs(current => {
      if (splitFrom !== undefined && current.includes(splitFrom)) return [splitFrom, tab.id];
      if (current.length === 2) return [...current.slice(0, 1), tab.id];
      return [tab.id];
    });
  }

  function canClone(tab?: Tab) {
    return tab?.protocol === 'ssh' && !tab.ended && !tab.connecting;
  }

  async function cloneTab(tab?: Tab) {
    if (!tab || !canClone(tab) || cloning.current.has(tab.id)) return;
    cloning.current.add(tab.id);
    try {
      const result = await desktop.clone(tab.id, tab.profile?.terminal);
      const title = `${tab.profile?.name ?? tab.title} · ${m.cloneSuffix}`;
      addTab({ ...tab, id: result.id, title, connecting: true, ended: false, prompt: undefined, keepAlive: undefined });
    } catch (error) { fail(error); }
    finally { cloning.current.delete(tab.id); }
  }

  async function startLocal(shell: Shell = 'default', splitFrom?: number) {
    if (!requireDesktop() || openingLocal.current) return;
    openingLocal.current = true;
    try {
      const result = await desktop.start({ protocol: 'local', shell });
      if (result.kind === 'opened') addTab({ id: result.id, title: shellName(shell), protocol: 'local', shell, ended: false }, splitFrom);
    } catch (error) { fail(error); } finally { openingLocal.current = false; }
  }

  async function startScript(kind: ScriptKind, path: string, title: string) {
    if (!requireDesktop()) return;
    const id = activeTab && !activeTab.ended && !activeTab.connecting && !activeTab.prompt ? activeTab.id : undefined;
    const terminal = id === undefined ? undefined : actions.current.get(id);
    try {
      if (await desktop.startSessionScript(terminal ? id : undefined, path, kind)) {
        if (id === undefined || !terminal) return;
        if (actions.current.get(id) !== terminal) {
          await desktop.stopSessionScript(id);
          return;
        }
        terminal.focus();
        const control = new AbortController();
        sessionScripts.current.set(id, control);
        setRunningScripts(current => [...current, id]);
        try {
          await runSessionScript(id, terminal, control.signal, value => { if (value) inform(value); });
        } catch (error) {
          if (!control.signal.aborted) fail(error);
        } finally {
          if (sessionScripts.current.get(id) === control) {
            try { await desktop.stopSessionScript(id); }
            finally {
              sessionScripts.current.delete(id);
              setRunningScripts(current => current.filter(item => item !== id));
            }
          }
        }
        return;
      }
      const result = await desktop.runScript(kind, path);
      addTab({ id: result.id, protocol: 'local', title, ended: false, script: { kind, path } });
    } catch (error) { fail(error); }
  }

  async function pickScript(kind: ScriptKind) {
    if (!requireDesktop()) return;
    try {
      const path = await desktop.pickScript(kind);
      if (path) void startScript(kind, path, path.split(/[\\/]/).at(-1) ?? path);
    } catch (error) { fail(error); }
  }

  function cancelSessionScript(id: number) {
    sessionScripts.current.get(id)?.abort();
  }

  function shellName(shell: Shell) {
    if (shell === 'cmd') return 'CMD';
    if (shell === 'wsl') return 'WSL';
    if (shell === 'bash') return 'Bash';
    return windows ? 'PowerShell' : mac ? 'Zsh' : m.local;
  }

  async function connect(request: Connection, title: string, terminal: TerminalSettings, saved?: Profile) {
    if (request.protocol !== 'ssh' && request.protocol !== 'telnet') return;
    const epoch = dialogEpoch.current;
    const profile = saved ?? (sheet?.type === 'connect' ? sheet.profile : undefined);
    if (!saved) { setPending(true); setFormError(undefined); }
    try {
      const result = await desktop.start(request, request.protocol === 'ssh' ? terminal : undefined);
      if (!saved && epoch !== dialogEpoch.current) {
        await desktop.close(result.id);
        return;
      }
      const target = request.endpoint;
      addTab({ id: result.id, title, protocol: request.protocol, ended: false, connecting: request.protocol === 'ssh',
        server: serverKey(request.protocol, target), profile: {
        id: profile?.id ?? null, name: title, folder: profile?.folder ?? '', endpoint: target, protocol: request.protocol === 'telnet' ? 'telnet' : 'ssh',
        username: request.protocol === 'ssh' ? request.username : '', terminal,
      } });
      if (!saved) openSheet();
    } catch (error) {
      if (saved) fail(error);
      else if (epoch === dialogEpoch.current) setFormError(error);
    } finally { if (!saved && epoch === dialogEpoch.current) setPending(false); }
  }

  async function connectSerial(settings: SerialSettings, fromDialog = false) {
    const epoch = dialogEpoch.current;
    if (fromDialog) { setPending(true); setFormError(undefined); }
    try {
      const { id } = await desktop.start({ protocol: 'serial', settings });
      if (fromDialog && epoch !== dialogEpoch.current) { await desktop.close(id); return; }
      addTab({ id, title: settings.port, protocol: 'serial', serial: settings, ended: false });
      if (fromDialog) openSheet();
    } catch (error) {
      if (!fromDialog) fail(error);
      else if (epoch === dialogEpoch.current) setFormError(error);
    } finally { if (fromDialog && epoch === dialogEpoch.current) setPending(false); }
  }

  function updateServer(key: string, patch: Partial<ServerSettings>) {
    setServerSettings(current => {
      const next = { ...current };
      const value = { ...next[key], ...patch };
      if (value.backspace || value.keepAlive) next[key] = value;
      else delete next[key];
      return next;
    });
  }

  function keepAliveFor(tab?: Tab) {
    return tab?.server ? serverSettings[tab.server]?.keepAlive : tab?.keepAlive;
  }

  async function save(profile: Profile) {
    const epoch = dialogEpoch.current;
    setPending(true); setFormError(undefined);
    try {
      const saved = await desktop.save(profile);
      setProfiles(current => [...current.filter(item => item.id !== saved.id), saved]
        .sort((first, second) => first.folder.localeCompare(second.folder) || first.name.localeCompare(second.name)));
      if (epoch === dialogEpoch.current) openSheet();
    } catch (error) { if (epoch === dialogEpoch.current) setFormError(error); }
    finally { if (epoch === dialogEpoch.current) setPending(false); }
  }

  function deleteProfile(profile: Profile) {
    const id = profile.id;
    if (id === null) return;
    openSheet({ type: 'confirm', title: m.deleteTitle, body: m.deleteHelp, action: m.remove, danger: true, accept: () => {
      openSheet();
      void desktop.delete(id).then(() => {
        setProfiles(current => current.filter(item => item.id !== id));
        setProfileGroups(current => {
          if (!(id in current)) return current;
          const next = { ...current };
          delete next[id];
          return next;
        });
      }).catch(fail);
    } });
  }

  function startRename(id: number) {
    setContextMenu(undefined);
    setMenu(undefined);
    renamingRef.current = id;
    setRenaming(id);
  }

  function finishRename(id: number, value?: string, refocus = false) {
    if (renamingRef.current !== id) return;
    renamingRef.current = undefined;
    setRenaming(undefined);
    const title = value?.replace(/[\p{Cc}]/gu, '').trim().slice(0, MAX_TAB_TITLE);
    if (title) setTabs(current => current.map(tab => tab.id === id ? { ...tab, title } : tab));
    // Only return focus after Enter or Escape: on blur the user already moved focus somewhere else.
    if (refocus) requestAnimationFrame(() => actions.current.get(id)?.focus());
  }

  function renameInput(tab: Tab, className: string) {
    return <input className={className} defaultValue={tab.title} maxLength={MAX_TAB_TITLE} autoFocus spellCheck={false}
      aria-label={s.tabName} onFocus={event => event.currentTarget.select()}
      onPointerDown={event => event.stopPropagation()} onDragStart={event => event.preventDefault()}
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); finishRename(tab.id, event.currentTarget.value, true); }
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finishRename(tab.id, undefined, true); }
      }}
      onBlur={event => finishRename(tab.id, event.currentTarget.value)} />;
  }

  function closeTab(id: number) {
    if (renamingRef.current === id) { renamingRef.current = undefined; setRenaming(undefined); }
    setLogging(current => current.filter(item => item !== id));
    cancelSessionScript(id);
    const next = tabs.filter(tab => tab.id !== id);
    setTabs(next);
    const kept = paneOrder.filter(item => item !== id);
    const fallback = kept[Math.min(Math.max(0, paneOrder.indexOf(id)), kept.length - 1)] ?? next.at(-1)?.id;
    setMinimized(current => current.filter(item => item !== id && (kept.length > 0 || item !== fallback)));
    if (maximized === id) setMaximized(undefined);
    if (!arranged) setGroupTabs(kept.length ? kept : fallback === undefined ? [] : [fallback]);
    if (active === id) setActive(fallback);
    void desktop.close(id).catch(fail);
  }

  function split(direction: 'columns' | 'rows') {
    if (arranged) { changeWindowMode(direction); return; }
    setOrientation(direction);
    setMaximized(undefined);
    if (!activeTab || grouped) return;
    const other = tabs.find(tab => tab.id !== activeTab.id && !tab.ended);
    if (other) setGroupTabs([activeTab.id, other.id]);
    else void startLocal('default', activeTab.id);
  }

  function setAction(id: number, action?: TerminalActions) {
    if (action) actions.current.set(id, action);
    else actions.current.delete(id);
  }

  function canCompare(tab?: Tab) {
    return !!tab && !tab.connecting;
  }

  async function compareWithText(tab: Tab) {
    const snapshot = actions.current.get(tab.id)?.snapshot();
    if (!snapshot) { fail('comparisonUnavailable'); return; }
    try {
      await desktop.openComparison(m.compareText, {
        light, language, foreground: appearance.foreground, background: appearance.background, highlights,
        left: { ...snapshot, title: tab.title },
      });
    } catch (error) { fail(error); }
  }

  async function compareTabs(source: number, target: number) {
    const pair = paneOrder.includes(source) && paneOrder.includes(target)
      ? paneOrder.filter(id => id === source || id === target).map(id => tabs.find(tab => tab.id === id)!)
      : tabs.filter(tab => tab.id === source || tab.id === target);
    const [first, second] = pair;
    const left = first && actions.current.get(first.id)?.snapshot();
    const right = second && actions.current.get(second.id)?.snapshot();
    if (!left || !right) { fail('comparisonUnavailable'); return; }
    try {
      await desktop.openComparison(m.compareText, {
        light, language, foreground: appearance.foreground, background: appearance.background, highlights,
        left: { ...left, title: first.title }, right: { ...right, title: second.title },
      });
    } catch (error) { fail(error); }
  }

  function openComparison(tab?: Tab) {
    if (!tab || !canCompare(tab)) return;
    if (comparableTabs.length < 2) { void compareWithText(tab); return; }
    const index = comparableTabs.indexOf(tab);
    const displayOrder = paneOrder.filter(id => comparableTabs.some(item => item.id === id));
    const position = displayOrder.indexOf(tab.id);
    const neighboringId = position < 0 ? undefined : displayOrder[position + 1] ?? displayOrder[position - 1];
    const splitPartner = comparableTabs.find(item => item.id === neighboringId);
    const target = (splitPartner || comparableTabs[index + 1] || comparableTabs[index - 1]).id;
    if (comparableTabs.length === 2) void compareTabs(tab.id, target);
    else openSheet({ type: 'compare', source: tab.id, target });
  }

  function terminalEnded(id: number, error?: string) {
    setLogging(current => current.filter(item => item !== id));
    cancelSessionScript(id);
    setTabs(current => current.map(tab => tab.id === id ? { ...tab, ended: true, connecting: false, prompt: undefined } : tab));
    if (error) fail(error);
    else mascotSignal('sad');
  }

  function terminalControl(id: number, control: TerminalControl) {
    // A finished connection makes the robot happy; a question from the server (host key, password) surprises it.
    mascotSignal(control.kind === 'ready' ? 'happy' : 'surprised');
    setTabs(current => current.map(tab => tab.id !== id ? tab : control.kind === 'ready'
      ? { ...tab, connecting: false, prompt: undefined }
      : { ...tab, prompt: control }));
  }

  async function respondToSsh(id: number, round: number, answers: string[]) {
    await desktop.respond(id, round, answers);
    setTabs(current => current.map(tab => tab.id === id && tab.prompt?.round === round ? { ...tab, prompt: undefined } : tab));
  }

  function pasteText(value: string, paste: (value: string) => void) {
    if (!value) return;
    if (!/[\r\n]/.test(value)) { paste(value); return; }
    openSheet({ type: 'confirm', title: m.multiPaste, body: m.multiPasteHelp, action: m.paste,
      accept: () => { openSheet(); paste(value); } });
  }

  async function copy() {
    const selection = active !== undefined ? actions.current.get(active)?.selection() : undefined;
    if (!selection) { inform(m.noSelection); return; }
    try { await navigator.clipboard.writeText(selection); inform(m.copied); } catch { fail('clipboard'); }
  }

  async function paste() {
    const terminal = active !== undefined ? actions.current.get(active) : undefined;
    if (!terminal) return;
    try { pasteText(await navigator.clipboard.readText(), terminal.paste); } catch { fail('clipboard'); }
  }

  function exportTranscript() {
    const value = active !== undefined ? actions.current.get(active)?.transcript() : undefined;
    if (!value) { inform(m.historyEmpty); return; }
    openSheet({ type: 'confirm', title: m.transcriptTitle, body: m.transcriptWarning, action: m.transcript, accept: () => {
      openSheet();
      void desktop.export(value).then(saved => { if (saved) inform(m.exported); }).catch(fail);
    } });
  }

  function searchOutput() { if (active !== undefined) actions.current.get(active)?.search(); }
  async function toggleLog(id: number) {
    if (logRequests.current.has(id)) return;
    logRequests.current.add(id);
    try {
      if (logging.includes(id)) {
        await desktop.stopLog(id);
        setLogging(current => current.filter(item => item !== id));
      } else if (await desktop.startLog(id)) {
        if (actions.current.has(id)) setLogging(current => current.includes(id) ? current : [...current, id]);
        else await desktop.stopLog(id);
      }
    } catch (error) { fail(error); }
    finally { logRequests.current.delete(id); }
  }

  function onKeyMapAction(action: Extract<MappedAction, { kind: 'function' | 'script' }>) {
    if (action.kind === 'script') {
      void startScript(action.script, action.path, action.path.split(/[\\/]/).at(-1) ?? action.path);
      return;
    }
    if (!action.name.startsWith('MENU_TAB_') || !tabs.length) return;
    const value = action.name.slice('MENU_TAB_'.length);
    const index = tabs.findIndex(tab => tab.id === active);
    if (value === 'CLOSE') { if (active !== undefined) closeTab(active); return; }
    const position = value === 'NEXT' ? (index + 1) % tabs.length
      : value === 'PREV' ? (index - 1 + tabs.length) % tabs.length : Number(value) - 1;
    const target = tabs[position];
    if (target) selectTab(target.id);
  }

  function openSettings() { openSheet({ type: 'settings' }); }
  function unsplit() { changeWindowMode('tabs'); }
  function saveToolbarItem(mode: 'group' | 'button' | 'key', button: CustomButton | undefined,
    name: string, text: string, color: string, action: ButtonAction, shortcut: string) {
    if (mode === 'group') {
      if (groups.length >= MAX_BUTTON_GROUPS) return;
      const id = crypto.randomUUID();
      setGroups(current => [{ id, name }, ...current]);
      setGroup(id);
    } else {
      const fields = { label: name, text, action, color: color || undefined, shortcut };
      if (button) {
        setButtons(current => current.map(item => item.kind === 'text' && item.id === button.id ? { ...item, ...fields } : item));
      } else {
        if (toolbarFull) return;
        const id = crypto.randomUUID();
        setButtons(current => [{ kind: 'text', id, ...fields, group, visible: mode === 'button' }, ...current]);
      }
    }
    openSheet();
  }
  function removeToolbarButton(button: CustomButton) {
    openSheet({
      type: 'confirm', title: m.removeButton, body: m.removeButtonHelp(button.label.trim() || m.customButton),
      action: m.removeButton, danger: true, accept: () => {
        setButtons(current => current.filter(item => item.id !== button.id));
        openSheet();
      },
    });
  }
  function removeGroup() {
    if (group === GENERAL_GROUP) return;
    openSheet({ type: 'confirm', title: m.removeGroup, body: m.removeGroupHelp, action: m.removeGroup, danger: true, accept: () => {
      setGroups(current => current.filter(item => item.id !== group));
      setButtons(current => current.map(item => item.kind === 'text' && item.group === group ? { ...item, group: GENERAL_GROUP } : item));
      setGroup(GENERAL_GROUP);
      openSheet({ type: 'settings', section: 'buttons' });
    } });
  }

  type Command = { label: string; short?: string; icon: LucideIcon; run: () => void; disabled?: boolean };
  const inputUnavailable = !activeTab || activeTab.ended || activeTab.connecting;
  const activeScript = active !== undefined && runningScripts.includes(active);
  const commands: Record<BuiltinId, Command> = {
    search: { label: m.search, short: m.findShortcut, icon: Search, run: searchOutput, disabled: !activeTab },
    copy: { label: m.copy, short: m.copyShortcut, icon: Copy, run: () => void copy(), disabled: !activeTab },
    paste: { label: m.paste, short: m.pasteShortcut, icon: Clipboard, run: () => void paste(), disabled: inputUnavailable },
    splitColumns: { label: m.splitColumns, short: m.columnsShortcut, icon: SquareSplitHorizontal, run: () => split('columns'), disabled: !activeTab },
    splitRows: { label: m.splitRows, short: m.rowsShortcut, icon: SquareSplitVertical, run: () => split('rows'), disabled: !activeTab },
    unsplit: { label: m.unsplit, icon: X, run: unsplit, disabled: !paneHeaders },
    export: { label: m.transcript, short: m.exportShortcut, icon: Download, run: exportTranscript, disabled: !activeTab },
    compare: { label: m.compareText, icon: Columns2, run: () => openComparison(activeTab), disabled: !canCompare(activeTab) },
    quick: { label: m.quick, icon: Zap, run: () => openConnection() },
    local: { label: m.local, icon: TerminalIcon, run: () => void startLocal() },
    newProfile: { label: m.newSession, icon: Plus, run: () => openProfile() },
    sidebar: { label: m.workspaces, icon: FolderTree, run: () => setSidebar(value => !value) },
    settings: { label: m.settings, icon: Settings, run: openSettings },
    closeTab: { label: m.closeTab, icon: X, disabled: !activeTab, run: () => { if (active !== undefined) closeTab(active); } },
    cloneTab: { label: m.cloneTab, icon: CopyPlus, disabled: !canClone(activeTab), run: () => void cloneTab(activeTab) },
    highlights: { label: m.highlights, icon: Highlighter, run: () => openSheet({ type: 'settings', section: 'highlights' }) },
  };
  function commandFor(button: Button): Command {
    if (button.kind === 'builtin') return commands[button.id];
    const label = button.label.trim() || m.customButton;
    if (isScriptAction(button.action)) {
      const kind = button.action;
      const path = button.text.trim();
      return { label, icon: FileCode, disabled: !path, run: () => void startScript(kind, path, label) };
    }
    return {
      label, icon: TextCursorInput, disabled: inputUnavailable || !button.text,
      run: () => {
        const terminal = active !== undefined ? actions.current.get(active) : undefined;
        if (!terminal) return;
        terminal.focus();
        if (button.action === 'send') terminal.send(parseSendString(button.text));
        else pasteText(button.text, terminal.paste);
      },
    };
  }
  function libraryCommand(item: LibraryItem) {
    return commandFor({ kind: 'text', id: item.id, label: item.name, text: item.text, action: item.action, shortcut: '', visible: false });
  }
  function hint(id: BuiltinId) {
    return displayShortcut(buttons.find(button => button.id === id)?.shortcut ?? '', mac);
  }
  function menuCommand(id: BuiltinId, label?: string) {
    return { ...commands[id], label: label ?? commands[id].label, keys: hint(id) };
  }
  const menus: Record<Exclude<Menu, 'window'>, { label: string; run: () => void; disabled?: boolean; keys?: string }[]> = {
    file: [
      menuCommand('quick'), menuCommand('newProfile'),
      { label: s.importMenu, run: () => openSheet({ type: 'securecrt' }) },
      { label: u.menu, run: () => void checkForUpdates() },
      menuCommand('export'),
      { label: w.sftp, disabled: inputUnavailable || activeTab?.protocol !== 'ssh' || !!activeTab.prompt,
        run: () => { if (activeTab) openSheet({ type: 'sftp', id: activeTab.id, title: activeTab.title }); } },
      { label: active !== undefined && logging.includes(active) ? w.logStop : w.logStart,
        disabled: inputUnavailable || !!activeTab?.prompt, run: () => {
          if (active === undefined) return;
          if (logging.includes(active)) { void toggleLog(active); return; }
          openSheet({ type: 'confirm', title: w.logStart, body: w.logHelp, action: w.logStart, accept: () => {
            openSheet(); void toggleLog(active);
          } });
        } },
    ],
    edit: [
      menuCommand('copy'), menuCommand('paste'), menuCommand('search'), menuCommand('compare'), menuCommand('highlights'),
    ],
    view: [
      menuCommand('sidebar', sidebar ? m.hideSidebar : m.showSidebar),
      { label: m.darkTheme, run: () => setTheme('dark') },
      { label: m.lightTheme, run: () => setTheme('light') },
      menuCommand('settings'),
    ],
    terminal: [
      menuCommand('local'), menuCommand('cloneTab'), menuCommand('splitColumns'), menuCommand('splitRows'), menuCommand('unsplit'), menuCommand('closeTab'),
      { label: w.serial, run: () => { if (requireDesktop()) openSheet({ type: 'serial' }); } },
      { label: m.terminalKeyboard, run: () => openSheet({ type: 'settings', section: 'keyboard' }) },
    ],
    actions: [
      menuCommand('copy'), menuCommand('paste'), menuCommand('splitColumns'), menuCommand('splitRows'), menuCommand('unsplit'),
      { label: m.keepAlive, disabled: inputUnavailable || !!activeTab?.prompt, run: () => {
        if (active !== undefined) openSheet({ type: 'keepAlive', id: active });
      } },
      { label: m.mapKey, disabled: buttons.filter(item => item.kind === 'text').length >= MAX_CUSTOM_BUTTONS,
        run: () => openSheet({ type: 'toolbar', mode: 'key' }) },
      { label: m.openKeyMappings, run: () => openSheet({ type: 'settings', section: 'buttons' }) },
    ],
    scripts: [
      { label: w.library, run: () => openSheet({ type: 'library' }) },
      { label: m.runVbs, run: () => void pickScript('vbs') },
      { label: m.runPython, run: () => void pickScript('py') },
      { label: m.cancelScript, disabled: !activeScript && !(activeTab?.script && !activeTab.ended), run: () => {
        if (active !== undefined && activeScript) cancelSessionScript(active);
        else if (active !== undefined && activeTab?.script) closeTab(active);
      } },
    ],
  };
  const layoutLabels: Record<WindowMode, string> = {
    tabs: m.windowTabs, columns: m.windowVertical, rows: m.windowHorizontal, cascade: m.windowCascade,
  };

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (sheet || contextMenu?.kind === 'toolbar' || activeTab?.prompt || event.defaultPrevented) return;
      const key = pressedShortcut(event);
      const target = event.target;
      const terminal = active === undefined ? undefined : actions.current.get(active);
      const inTerminal = target instanceof Element && Boolean(target.closest('.terminal-mount'));
      const button = key ? buttons.find(item => item.shortcut === key) : undefined;
      const nativeCopy = /^(Ctrl|Meta)\+(Shift\+)?C$/.test(key);
      const nativePaste = /^(Ctrl|Meta)\+(Shift\+)?V$/.test(key);
      const clipboardAction = button?.kind === 'builtin' && (button.id === 'copy' || button.id === 'paste');
      if ((nativeCopy || nativePaste || clipboardAction) && !inTerminal &&
        target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (inTerminal && terminal && (nativeCopy || nativePaste) && (!button || clipboardAction)) {
        // An unselected Ctrl+C still sends the terminal interrupt.
        if (key === 'Ctrl+C' && !terminal.selection()) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) void (nativeCopy ? copy() : paste());
        return;
      }
      if (inTerminal && mappedKey(keyMap, event)) return;
      if (!button) return;
      const command = commandFor(button);
      if (command.disabled) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) command.run();
    }
    window.addEventListener('keydown', keyboard, true);
    return () => window.removeEventListener('keydown', keyboard, true);
  });

  function renderFolder(node: FolderNode, prefix = '') {
    return <ul className="session-tree">
      {Array.from(node.children, ([name, child]) => <li key={name}>
        <details open><summary><ChevronRight className="folder-chevron" size={13} /><Folder size={15} />{name}</summary>
          {renderFolder(child, `${prefix}/${name}`)}</details>
      </li>)}
      {node.profiles.map(profile => <li className="profile-row" key={`${prefix}-${profile.id}`}>
        <button className="profile-open" onClick={() => openConnection(profile)} title={profile.endpoint.host}>
          <Server size={15} /><span><strong>{profile.name}</strong><small>{profile.endpoint.host}</small></span></button>
        <button className="icon-button" aria-label={`${m.edit} ${profile.name}`} onClick={() => openProfile(profile)}><Pencil size={13} /></button>
        <button className="icon-button" aria-label={`${m.remove} ${profile.name}`} onClick={() => deleteProfile(profile)}><Trash2 size={13} /></button>
      </li>)}
    </ul>;
  }

  function openToolbarMenu(event: MouseEvent<HTMLElement>, button?: CustomButton) {
    event.preventDefault();
    event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    setContextMenu({ kind: 'toolbar', buttonId: button?.id, x: event.clientX || bounds.left, y: bounds.top,
      trigger: event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : undefined });
  }

  function renderToolbarButton(item: Button, iconOnly = false) {
    const command = commandFor(item);
    const Icon = command.icon;
    const keys = displayShortcut(item.shortcut, mac);
    return <button key={item.id} className={iconOnly ? 'icon-button' : item.kind === 'text' ? 'custom-command' : undefined}
      title={keys ? `${command.label} (${keys})` : command.label} aria-label={command.label}
      aria-keyshortcuts={item.shortcut.replace('Ctrl+', 'Control+') || undefined}
      disabled={item.kind === 'builtin' ? command.disabled : undefined}
      aria-disabled={item.kind === 'text' && command.disabled || undefined}
      onContextMenu={item.kind === 'text' ? event => openToolbarMenu(event, item) : undefined}
      onClick={() => { if (!command.disabled) command.run(); }}>
      <Icon size={iconOnly ? 19 : 15} color={item.kind === 'text' ? item.color ?? '#edcb56' : undefined} />
      {!iconOnly && <><span>{command.short ?? command.label}</span>{keys && <kbd>{keys}</kbd>}</>}
    </button>;
  }

  return <div className="app" data-theme={light ? 'light' : 'dark'} style={{ '--terminal-background': appearance.background } as CSSProperties}>
    <header className="app-header">
      <div className="brand"><Brand /><strong>Manus<span>Term</span></strong></div>
      <nav className="top-menus" aria-label={m.mainMenu} ref={menuBar} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMenu(undefined);
      }}>
        {([['file', m.fileMenu], ['edit', m.editMenu], ['view', m.viewMenu], ['terminal', m.terminal],
          ['window', m.windowMenu], ['actions', m.actionMenu], ['scripts', m.scriptMenu]] as const).map(([id, label]) =>
          <div className="top-menu" key={id}>
            <button aria-expanded={menu === id} aria-controls={`menu-${id}`} onClick={() => setMenu(menu === id ? undefined : id)}>{label}</button>
            <div className={id === 'window' ? 'menu-list window-menu' : 'menu-list'} id={`menu-${id}`} hidden={menu !== id}>
              {id === 'window' ? <>
                {windowModes.map(mode => <button key={mode} type="button" aria-pressed={windowMode === mode}
                  onClick={() => { setMenu(undefined); changeWindowMode(mode); }}>
                  <Check className="window-menu-check" size={14} aria-hidden="true" />{layoutLabels[mode]}
                </button>)}
                <hr />
                <button type="button" disabled={!grouped} onClick={() => { setMenu(undefined); unsplit(); }}>{m.singleTabGroup}</button>
                {tabs.length > 0 && <>
                  <hr />
                  {tabs.map((tab, index) => <button key={tab.id} type="button" aria-current={active === tab.id ? true : undefined}
                    title={tab.title} onClick={() => { setMenu(undefined); selectTab(tab.id); }}>
                    <Check className="window-menu-check" size={14} aria-hidden="true" />
                    <span className="window-session-name">{index + 1} · {tab.title}</span>
                    {arranged && minimized.includes(tab.id) && <Minus size={13} aria-label={m.paneMinimized} />}
                  </button>)}
                </>}
              </> : menus[id].map(item => <button key={item.label} disabled={item.disabled} onClick={() => { setMenu(undefined); item.run(); }}>
                <span>{item.label}</span>{item.keys && <kbd>{item.keys}</kbd>}
              </button>)}
            </div>
          </div>)}
      </nav>
      <button className="quick-connect" onClick={() => openConnection()}><Zap size={15} />{m.quick}{hint('quick') && <kbd>{hint('quick')}</kbd>}</button>
    </header>

    <div className={`workspace ${sidebar ? '' : 'without-sidebar'}`}>
      <nav className="activity-bar" aria-label={m.activityMenu}>
        <button className="icon-button" title={m.workspaces} aria-label={m.workspaces} aria-pressed={sidebar} onClick={() => setSidebar(!sidebar)}><FolderTree size={20} /></button>
        <button className="icon-button" title={m.local} aria-label={m.local} onClick={() => void startLocal()}><TerminalIcon size={20} /></button>
        {buttons.filter(item => item.kind === 'builtin' && item.visible && sidebarActions.some(id => id === item.id))
          .map(item => renderToolbarButton(item, true))}
        <button className="icon-button activity-settings" title={m.settings} aria-label={m.settings} onClick={openSettings}><Settings size={20} /></button>
      </nav>
      {sidebar && <aside className="sidebar" aria-label={m.workspaces}>
        <div className="pane-header"><h2>{m.workspaces}</h2>
          <button className="icon-button" aria-label={s.importTitle} title={s.importTitle}
            onClick={() => openSheet({ type: 'securecrt' })}><FileUp size={17} /></button>
          <button className="icon-button" aria-label={m.newSession} title={m.newSession} onClick={() => openProfile()}><Plus size={18} /></button></div>
        <div className="sidebar-content">
          <label className="filter"><Search size={15} /><input type="search" aria-label={m.filter} placeholder={m.filter} value={filter} onChange={event => setFilter(event.target.value)} /></label>
          <button className="sidebar-local" onClick={() => void startLocal()}><TerminalIcon size={17} />{m.local}<Plus size={14} /></button>
          <div className="profiles-label">{m.saved}</div>
          {tree.children.size || tree.profiles.length ? renderFolder(tree) : <div className="empty-profiles">
            <p>{profiles.length ? m.noMatches : m.noProfiles}</p>
            {!profiles.length && <button className="text-button" onClick={() => openProfile()}><Plus size={14} />{m.firstProfile}</button>}
          </div>}
        </div>
      </aside>}

      <main className="main-pane">
        <div className={arranged && tabs.length ? 'tabbar is-arranged' : 'tabbar'}>
          <div className="tabs" aria-label={m.terminal} hidden={arranged && tabs.length > 0}>
            {tabs.length === 0 && <div className="idle-tab"><TerminalIcon size={15} />{m.terminal}</div>}
            {tabs.map(tab => <div key={tab.id} className={`tab ${tab.id === active ? 'is-active' : ''} ${visibleTabs.includes(tab.id) ? 'is-visible' : ''}`}
              draggable={renaming !== tab.id}
              onContextMenu={event => { event.preventDefault(); setContextMenu({ kind: 'tab', id: tab.id, x: event.clientX, y: event.clientY }); }}
              onDragStart={event => { dragTab.current = tab.id; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('application/manusterm-tab', String(tab.id)); }}
              onDragEnd={() => { dragTab.current = undefined; }} onDragOver={event => { if (dragTab.current !== undefined) event.preventDefault(); }}
              onDrop={event => {
                if (dragTab.current === undefined || dragTab.current === tab.id) return;
                event.preventDefault(); const moved = dragTab.current; dragTab.current = undefined;
                setTabs(current => {
                  const entry = current.find(item => item.id === moved);
                  if (!entry) return current;
                  const next = current.filter(item => item.id !== moved);
                  next.splice(current.findIndex(item => item.id === tab.id), 0, entry);
                  return next;
                });
              }}>
              {renaming === tab.id && !arranged ? <span className="tab-main tab-renaming">
                {tab.protocol === 'local' ? <TerminalIcon size={15} /> : <Server size={15} />}{renameInput(tab, 'tab-rename')}
              </span> : <button className="tab-main" aria-pressed={tab.id === active} title={`${tab.title} · ${s.renameHint}`}
                onClick={() => selectTab(tab.id)} onDoubleClick={() => startRename(tab.id)}
                onKeyDown={event => { if (event.key === 'F2') { event.preventDefault(); startRename(tab.id); } }}>
                {tab.protocol === 'local' ? <TerminalIcon size={15} /> : <Server size={15} />}<span>{tab.title}</span>
                <i className={`panel-indicator ${tab.ended ? 'ended' : tab.connecting ? 'connecting' : 'ready'}`}
                  title={tab.ended ? m.disconnected : tab.connecting ? m.connecting : undefined} aria-hidden="true" />
              </button>}<button className="icon-button tab-close" aria-label={`${m.closeTab} ${tab.title}`} onClick={() => closeTab(tab.id)}><X size={14} /></button>
            </div>)}
          </div>
          <Mascot label={w.mascot} moods={w.mascotMoods} onUpdate={() => void checkForUpdates()} onCheck={() => void robotCheck()} active={count > 0} hints={w.mascotHints}
            update={availableUpdate && !updateSeen ? w.mascotUpdate(availableUpdate.latest) : undefined} />
          <button className="icon-button new-tab" title={m.local} aria-label={m.local} onClick={() => void startLocal()}><Plus size={18} /></button>
          <details className="shell-menu"><summary className="icon-button" aria-label={m.menu} title={m.local}><ChevronDown size={14} /></summary>
            <div className="menu-list">{(windows ? ['default', 'cmd', 'wsl'] : ['default', 'bash']).map(shell =>
              <button key={shell} onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); void startLocal(shell as Shell); }}>{shellName(shell as Shell)}</button>)}</div>
          </details>
        </div>

        {tabs.length === 0 && <div className="welcome">
          <div className="welcome-content"><h1>{m.welcome}</h1>
            <div className="welcome-actions">
              <button className="primary" onClick={() => void startLocal()}><TerminalIcon size={17} />{m.openShell}</button>
              <button onClick={() => openConnection()}>{m.connectRemote}<ArrowUpRight size={16} /></button>
            </div>
            {!native() && <p className="preview-note">{m.desktopRequired}</p>}
          </div>
        </div>}
        <div ref={terminalArea} className={`terminals ${terminalLayout}${paneHeaders ? ' has-pane-headers' : ''}${maximized === undefined ? '' : ' is-maximized'}`}
          style={{ '--cascade-spread': 25 * (paneOrder.length - 1) + 'px' } as CSSProperties}>
          {tabs.map(tab => {
            const position = paneOrder.indexOf(tab.id);
            const isMaximized = maximized === tab.id;
            const isActive = active === tab.id;
            return <div className={`terminal-frame${isActive ? ' is-active' : ''}`} data-pane-id={tab.id} key={tab.id}
              hidden={!visibleTabs.includes(tab.id)} style={{
                order: position, '--pane-offset': 25 * position + 'px',
                '--pane-fraction': 28 * position / Math.max(1, paneOrder.length - 1) + '%',
                '--pane-layer': isActive ? paneOrder.length + 1 : position + 1,
              } as CSSProperties}>
              {paneHeaders && <div className="terminal-panel-header">
                {renaming === tab.id && arranged ? <span className="terminal-panel-title">
                  <i className={`panel-indicator ${tab.ended ? 'ended' : tab.connecting ? 'connecting' : 'ready'}`} aria-hidden="true" />
                  {renameInput(tab, 'tab-rename')}
                </span> : <button type="button" className="terminal-panel-title" aria-pressed={isActive} title={tab.title}
                  onClick={() => selectTab(tab.id)} onDoubleClick={() => { if (arranged) startRename(tab.id); }}
                  onContextMenu={event => { event.preventDefault(); setContextMenu({ kind: 'tab', id: tab.id, x: event.clientX, y: event.clientY }); }}>
                  <i className={`panel-indicator ${tab.ended ? 'ended' : tab.connecting ? 'connecting' : 'ready'}`} aria-hidden="true" />
                  <span>{tab.title}</span>
                </button>}
                {arranged && <button type="button" className="icon-button panel-control" title={m.minimizePane}
                  aria-label={`${m.minimizePane} ${tab.title}`} disabled={paneOrder.length < 2} onClick={() => minimizePane(tab.id)}><Minus size={13} /></button>}
                <button type="button" className="icon-button panel-control" title={isMaximized ? m.restorePane : m.maximizePane}
                  aria-label={`${isMaximized ? m.restorePane : m.maximizePane} ${tab.title}`} disabled={!isMaximized && paneOrder.length < 2}
                  onClick={() => toggleMaximized(tab.id)}>{isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}</button>
                <button type="button" className="icon-button panel-control" title={m.closePane}
                  aria-label={`${m.closePane} ${tab.title}`} onClick={() => closeTab(tab.id)}><X size={14} /></button>
              </div>}
              {tab.connecting && <div className="ended-strip" role="status">{m.connecting}</div>}
              {tab.ended && <div className="ended-strip"><span>{m.disconnected}</span><button className="text-button" onClick={() => {
                if (tab.script) void startScript(tab.script.kind, tab.script.path, tab.title);
                else if (tab.serial) void connectSerial(tab.serial);
                else if (tab.protocol === 'local') void startLocal(tab.shell);
                else openConnection(tab.profile, tab.title);
              }}>{tab.script ? m.runAgain : m.reconnect}</button></div>}
              <Suspense fallback={<div className="ended-strip" role="status">{m.connecting}</div>}>
                <TerminalPane id={tab.id} title={tab.title} visible={visibleTabs.includes(tab.id)} focused={active === tab.id}
                  appearance={appearance} highlights={highlights} deferInitialResize={windows && tab.protocol === 'local'}
                  ssh={tab.protocol === 'ssh'} telnet={tab.protocol === 'telnet'} keyboard={keyboardSettings}
                  keyMap={keyMap} onMappedAction={onKeyMapAction}
                  logging={logging.includes(tab.id)} onLogError={id => {
                    setLogging(current => current.filter(item => item !== id)); fail('sessionLog');
                  }}
                  serverBackspace={tab.server ? serverSettings[tab.server]?.backspace : undefined}
                  terminalSettings={tab.protocol === 'ssh' ? tab.profile?.terminal ?? defaultSshTerminal : undefined}
                  keepAlive={tab.ended || tab.connecting || tab.prompt ? undefined : keepAliveFor(tab)} scriptRunning={runningScripts.includes(tab.id)}
                  m={m} setActions={setAction} onActivate={() => setActive(tab.id)} onEnd={terminalEnded}
                  onControl={terminalControl} onError={fail} onPaste={pasteText} />
              </Suspense>
              </div>;
          })}
        </div>
      </main>

    </div>

    <footer className="bottom-dock">
      <nav className="shortcut-bar" aria-label={m.shortcuts} onContextMenu={event => openToolbarMenu(event)}>
        <div className="command-group">
          <select aria-label={m.buttonGroup} title={m.buttonGroup} value={group} onChange={event => setGroup(event.target.value)}>
            <option value={GENERAL_GROUP}>{m.generalGroup}</option>
            {groups.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          {buttons.filter(item => item.kind === 'text' && item.visible && (item.group ?? GENERAL_GROUP) === group).map(item => renderToolbarButton(item))}
          <button title={m.addButton} aria-label={m.addButton} disabled={toolbarFull}
            onClick={() => openSheet({ type: 'toolbar', mode: 'button' })}><Plus size={15} /></button>
          <button title={m.addGroup} aria-label={m.addGroup} disabled={groups.length >= MAX_BUTTON_GROUPS}
            onClick={() => openSheet({ type: 'toolbar', mode: 'group' })}><FolderPlus size={15} /></button>
        </div>
      </nav>
      <div className="status-bar"><span><i className={count ? 'status-dot connected' : 'status-dot'} />{count ? `${m.sessionCount} · ${count}` : m.offline}</span>
        <div>{activeScript && <span>{m.scriptRunning}</span>}{active !== undefined && logging.includes(active) && <span>{w.logActive}</span>}
          {activeTab && !activeTab.ended && !activeTab.connecting && !activeTab.prompt && keepAliveFor(activeTab) && <span>{m.keepAliveActive}</span>}
          {activeTab && <span>{activeTab.protocol === 'local' ? m.local : activeTab.protocol.toUpperCase()}
          {activeTab.protocol === 'ssh' && ` · ${activeTab.profile?.terminal?.term ?? defaultSshTerminal.term}`} · UTF-8</span>}<span>ManusTerm {version}</span>
          <button className={availableUpdate ? 'version-button has-update' : 'version-button'} onClick={() => void checkForUpdates()}
            title={updateStaged ? u.stagedButton(updateStaged) : availableUpdate ? `${u.availableTitle}: ManusTerm ${availableUpdate.latest}` : w.versionButton}
            aria-label={availableUpdate ? `${w.versionButton}: ${u.availableTitle} (ManusTerm ${availableUpdate.latest})` : w.versionButton}>
            <ArrowUpCircle size={13} /></button></div>
      </div>
    </footer>

    {contextMenu?.kind === 'tab' && contextTab && <div className="menu-list tab-context" ref={contextMenuRef} aria-label={m.tabActions}
      style={{ left: Math.max(4, Math.min(contextMenu.x, window.innerWidth - 235)), top: Math.max(4, Math.min(contextMenu.y, window.innerHeight - 140)) }}>
      <button onClick={() => startRename(contextTab.id)}>{s.renameTab}</button>
      <button disabled={!canClone(contextTab)} onClick={() => { setContextMenu(undefined); void cloneTab(contextTab); }}>{m.cloneTab}</button>
      <button disabled={!canCompare(contextTab)} onClick={() => { setContextMenu(undefined); openComparison(contextTab); }}>{m.compareText}</button>
      <button onClick={() => { setContextMenu(undefined); closeTab(contextTab.id); }}>{m.closeTab}</button>
    </div>}
    {contextMenu?.kind === 'toolbar' && <div className="menu-list tab-context toolbar-context" ref={contextMenuRef}
      role="group" aria-label={m.buttonActions} onContextMenu={event => event.preventDefault()}
      style={{ left: Math.max(4, Math.min(contextMenu.x, window.innerWidth - 235)), top: contextMenu.y - 4 }}>
      {contextButton && <>
        <button onClick={() => openSheet({ type: 'toolbar', mode: 'button', button: contextButton })}><Pencil size={15} />{m.editButton}</button>
        <button onClick={() => removeToolbarButton(contextButton)}><Trash2 size={15} />{m.removeButton}</button>
      </>}
      <button disabled={toolbarFull} onClick={() => openSheet({ type: 'toolbar', mode: 'button' })}><Plus size={15} />{m.addButton}</button>
    </div>}
    {notice && <div className={`notice ${notice.error ? 'notice-error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.text}
      <button className="icon-button" aria-label={m.close} onClick={() => setNotice(undefined)}><X size={16} /></button></div>}
    {(sheet?.type === 'connect' || sheet?.type === 'profile') && <ConnectionDialog key={dialogEpoch.current} initial={sheet.profile}
      editing={sheet.type === 'profile'} m={m} close={() => openSheet()} error={formError ? errorMessage(formError, language) : ''}
      pending={pending} connect={(request, title, terminal) => void connect(request, title, terminal)} save={profile => void save(profile)} />}
    {!sheet && activeTab?.prompt && activeTab.profile && <SshDialog key={`${activeTab.id}-${activeTab.prompt.round}`}
      request={activeTab.prompt} target={`${activeTab.profile.username}@${activeTab.profile.endpoint.host}:${activeTab.profile.endpoint.port}`}
      m={m} close={() => closeTab(activeTab.id)} formatError={error => errorMessage(error, language)}
      respond={answers => respondToSsh(activeTab.id, activeTab.prompt!.round, answers)} />}
    {sheet?.type === 'confirm' && <Confirm {...sheet} close={() => openSheet()} m={m} />}
    {sheet?.type === 'update' && <UpdateDialog language={language} current={version} info={sheet.info} error={sheet.error}
      staged={updateStaged} sessions={count > 0} auto={updates.auto}
      setAuto={auto => setUpdates(current => ({ ...current, auto }))} close={() => openSheet()}
      retry={() => void checkForUpdates(true)}
      skip={() => {
        if (sheet.info) { const skipped = sheet.info.latest; setUpdates(current => ({ ...current, skipped })); }
        setAvailableUpdate(undefined); openSheet();
      }}
      install={when => sheet.info ? installUpdate(sheet.info, when) : Promise.resolve()} />}
    {sheet?.type === 'serial' && <SerialDialog language={language} close={() => openSheet()}
      connect={settings => void connectSerial(settings, true)} pending={pending} error={formError ? errorMessage(formError, language) : ''} />}
    {sheet?.type === 'securecrt' && <SecureCrtImportDialog language={language} close={() => openSheet()}
      buttons={buttons} groups={groups} setToolbar={(nextButtons, nextGroups) => { setButtons(nextButtons); setGroups(nextGroups); }}
      profiles={profiles} saveProfile={desktop.save}
      savedProfiles={saved => setProfiles(current => [...current.filter(item => !saved.some(entry => entry.id === item.id)), ...saved]
        .sort((first, second) => first.folder.localeCompare(second.folder) || first.name.localeCompare(second.name)))}
      linkProfileGroups={links => setProfileGroups(current => ({ ...current, ...links }))} />}
    {sheet?.type === 'sftp' &&<SftpDialog language={language} id={sheet.id} title={sheet.title} close={() => openSheet()} />}
    {sheet?.type === 'library' && <LibraryDialog language={language} items={library} target={activeTab?.title} close={() => openSheet()}
      save={item => setLibrary(current => current.some(existing => existing.id === item.id)
        ? current.map(existing => existing.id === item.id ? item : existing) : [item, ...current])}
      remove={id => setLibrary(current => current.filter(item => item.id !== id))}
      canRun={item => !libraryCommand(item).disabled}
      run={item => { const command = libraryCommand(item); if (!command.disabled) { openSheet(); command.run(); } }} />}
    {sheet?.type === 'compare' && <Modal title={m.compareText} close={() => openSheet()} closeLabel={m.close}>
      <form className="connection-form" onSubmit={event => {
        event.preventDefault();
        openSheet();
        const source = tabs.find(tab => tab.id === sheet.source);
        if (sheet.target === 0 && source) void compareWithText(source);
        else void compareTabs(sheet.source, sheet.target);
      }}>
        <fieldset>
          <label>{m.compareFrom}<input readOnly value={tabs.find(tab => tab.id === sheet.source)?.title ?? ''} /></label>
          <label>{m.compareWith}<select data-initial-focus value={sheet.target} onChange={event => setSheet({ ...sheet, target: Number(event.target.value) })}>
            <option value={0}>{w.textOrFile}</option>
            {comparableTabs.map((tab, index) => tab.id !== sheet.source && <option key={tab.id} value={tab.id}>{index + 1} · {tab.title}</option>)}
          </select></label>
        </fieldset>
        <div className="dialog-actions"><button type="button" onClick={() => openSheet()}>{m.cancel}</button>
          <button className="primary" disabled={sheet.target !== 0 && !comparableTabs.some(tab => tab.id === sheet.target)}>{m.compareText}</button></div>
      </form>
    </Modal>}
    {sheet?.type === 'toolbar' && <ToolbarItemDialog key={dialogEpoch.current} m={m} mac={mac}
      shortcuts={buttons.filter(item => item.id !== sheet.button?.id).map(item => item.shortcut)}
      mode={sheet.mode} initial={sheet.button} groupName={groupName} close={() => openSheet()}
      save={(name, text, color, action, shortcut) => saveToolbarItem(sheet.mode, sheet.button, name, text, color, action, shortcut)} />}
    {sheet?.type === 'keepAlive' && (() => {
      const tab = tabs.find(tab => tab.id === sheet.id);
      return tab && <KeepAliveDialog m={m} value={keepAliveFor(tab)} persistent={!!tab.server}
        close={() => openSheet()} save={keepAlive => {
          if (tab.server) updateServer(tab.server, { keepAlive });
          else setTabs(current => current.map(item => item.id === tab.id ? { ...item, keepAlive } : item));
          openSheet();
        }} />;
    })()}
    {sheet?.type === 'settings' && <SettingsDialog key={dialogEpoch.current} m={m} close={() => openSheet()} language={language} setLanguage={setLanguage}
      theme={theme} setTheme={setTheme} colors={colors} setColors={setColors} mac={mac}
      keyboard={keyboardSettings} setKeyboard={setKeyboardSettings}
      keyMap={keyMap} setKeyMap={setKeyMap}
      serverKeyboard={activeTab?.server ? {
        name: activeTab.title, telnet: activeTab.protocol === 'telnet', mode: serverSettings[activeTab.server]?.backspace,
        set: backspace => { if (activeTab.server) updateServer(activeTab.server, { backspace }); },
      } : undefined}
      foreground={appearance.foreground} background={appearance.background} highlights={highlights} setHighlights={setHighlights}
      buttons={buttons} setButtons={setButtons} labels={commands} initialSection={sheet.section}
      group={group} groups={groups} setGroup={setGroup} renameGroup={name => {
        if (name) setGroups(current => current.map(item => item.id === group ? { ...item, name } : item));
      }} removeGroup={removeGroup} />}
  </div>;
}
