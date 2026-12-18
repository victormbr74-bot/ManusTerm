import { useRef, useState, type Dispatch, type KeyboardEvent, type SetStateAction } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Globe2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Modal } from './Dialogs';
import { messages, type Language, type Messages } from '../locales/messages';
import { defaultButtons, displayShortcut, GENERAL_GROUP, isScriptAction, MAX_CUSTOM_BUTTONS, MAX_HIGHLIGHT_TEXT, MAX_HIGHLIGHTS, pressedShortcut,
  type BuiltinId, type Button, type ButtonAction, type ButtonGroup, type HighlightRule, type Palette, type ServerBackspace,
  type TerminalColors, type TerminalKeyboard, type Theme } from '../preferences';
import { desktop, native } from '../services/desktop';
import { decodeKeywordList, parseKeywordList } from '../keyword-import';
import { highlightNeedsLine, promptPatterns, validHighlightRegex } from './terminal-highlights';
import { displaySignature, eventSignature, keyFunctions, MAX_KEYMAP_ENTRIES, parseKeyMap, validMappedAction,
  type KeyMap, type MappedAction } from '../keymap';
import { workspaceMessages } from '../locales/workspace';

export type SettingsSection = 'appearance' | 'highlights' | 'buttons' | 'keyboard';

export function ToolbarActionFields({ m, action, text, required, update }: {
  m: Messages; action: ButtonAction; text: string; required?: boolean;
  update: (action: ButtonAction, text: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState(false);
  async function chooseScript() {
    if (!isScriptAction(action) || picking) return;
    setPicking(true);
    setError(false);
    try {
      const path = await desktop.pickScript(action);
      if (path) update(action, path);
    } catch { setError(true); }
    finally { setPicking(false); }
  }
  return <>
    <label>{m.buttonAction}<select value={action} disabled={picking} onChange={event => {
      const next = event.target.value as ButtonAction;
      setError(false);
      update(next, isScriptAction(next) || isScriptAction(action) ? '' : text);
    }}>
      <option value="send">{m.sendString}</option>
      <option value="vbs">{m.runVbs}</option>
      <option value="py">{m.runPython}</option>
      <option value="literal">{m.insertLiteral}</option>
    </select></label>
    {isScriptAction(action) ? <>
      <label>{m.scriptPath}<input required={required} value={text} maxLength={4000} spellCheck={false}
        onChange={event => update(action, event.target.value)} /></label>
      <button type="button" className="preference-add" disabled={picking || !native()} onClick={() => void chooseScript()}>{m.chooseScript}</button>
      <p className="settings-help">{m.localScriptHelp}</p>
      {error && <p role="alert" className="shortcut-error">{m.scriptPickError}</p>}
    </> : <>
      <label>{action === 'send' ? m.sendStringValue : m.buttonText}<textarea required={required} rows={3} maxLength={4000} value={text}
        spellCheck={false} onChange={event => update(action, event.target.value)} /></label>
      {action === 'send' && <p className="settings-help">{m.sendStringHelp}</p>}
    </>}
  </>;
}

export function ToolbarItemDialog({ mode, initial, groupName, m, mac, shortcuts, close, save }: {
  mode: 'group' | 'button' | 'key'; groupName: string; m: Messages; mac: boolean; shortcuts: string[]; close: () => void;
  initial?: Extract<Button, { kind: 'text' }>;
  save: (name: string, text: string, color: string, action: ButtonAction, shortcut: string) => void;
}) {
  const grouping = mode === 'group';
  const mapping = mode === 'key';
  const title = initial ? m.editButton : grouping ? m.addGroup : mapping ? m.mapKey : m.addButton;
  const [content, setContent] = useState({ action: initial?.action ?? 'send', text: initial?.text ?? '' });
  const [shortcut, setShortcut] = useState(initial?.shortcut ?? '');
  const [capturing, setCapturing] = useState(false);
  const [conflict, setConflict] = useState(false);
  return <Modal title={title} close={close} closeLabel={m.close}>
    <form className="connection-form" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const name = String(data.get('name') ?? '').trim() || (mapping ? displayShortcut(shortcut, mac) : '');
      const text = isScriptAction(content.action) ? content.text.trim() : content.text;
      if (name && (grouping || text) && (!mapping || shortcut) && !conflict) save(name, text, String(data.get('color') ?? ''), content.action, shortcut);
    }}>
      <fieldset>
        {mode === 'button' && <p className="settings-help">{m.buttonGroup} · {groupName}</p>}
        <label>{grouping ? m.groupName : m.buttonLabel}<input name="name" defaultValue={initial?.label}
          required={!mapping} maxLength={48} data-initial-focus="" /></label>
        {!grouping && <>
          <div className="preference-actions">
            <button type="button" aria-label={m.keyCombination} onClick={() => { setCapturing(true); setConflict(false); }}
              onKeyDown={event => {
                if (!capturing || event.key === 'Tab') return;
                event.preventDefault();
                event.stopPropagation();
                if (event.key === 'Escape') { setCapturing(false); return; }
                const key = pressedShortcut(event.nativeEvent);
                if (!key) return;
                if (shortcuts.includes(key)) { setConflict(true); return; }
                setShortcut(key); setCapturing(false); setConflict(false);
              }}>{capturing ? m.pressShortcut : displayShortcut(shortcut, mac) || m.assignShortcut}</button>
            {shortcut && <button type="button" className="icon-button" aria-label={m.clearShortcut}
              onClick={() => { setShortcut(''); setCapturing(false); setConflict(false); }}><X size={15} /></button>}
          </div>
          {conflict && <p className="shortcut-error" role="alert">{m.shortcutConflict}</p>}
          <ToolbarActionFields m={m} {...content} required update={(action, text) => setContent({ action, text })} />
          {!mapping && <label>{m.buttonColor}<input name="color" type="color" defaultValue={initial?.color ?? '#edcb56'} /></label>}
        </>}
      </fieldset>
      <div className="dialog-actions"><button type="button" onClick={close}>{m.cancel}</button>
        <button type="submit" className="primary" disabled={conflict || (mapping && !shortcut)}>{m.save}</button></div>
    </form>
  </Modal>;
}

type SettingsProps = {
  m: Messages; close: () => void; language: Language; setLanguage: (language: Language) => void;
  theme: Theme; setTheme: (theme: Theme) => void; mac: boolean; labels: Record<BuiltinId, { label: string }>;
  colors: TerminalColors; setColors: Dispatch<SetStateAction<TerminalColors>>; foreground: string; background: string;
  keyboard: TerminalKeyboard; setKeyboard: Dispatch<SetStateAction<TerminalKeyboard>>;
  keyMap?: KeyMap; setKeyMap: (map?: KeyMap) => void;
  serverKeyboard?: { name: string; telnet: boolean; mode?: ServerBackspace; set: (value?: ServerBackspace) => void };
  highlights: HighlightRule[]; setHighlights: Dispatch<SetStateAction<HighlightRule[]>>;
  buttons: Button[]; setButtons: Dispatch<SetStateAction<Button[]>>;
  initialSection?: SettingsSection;
  groups: ButtonGroup[]; group: string; setGroup: (group: string) => void;
  renameGroup: (name: string) => void; removeGroup: () => void;
};

export function SettingsDialog(props: SettingsProps) {
  const { m, close, language, setLanguage, theme, setTheme, colors, setColors, foreground, background, keyboard, setKeyboard, serverKeyboard } = props;
  const [section, setSection] = useState<SettingsSection>(props.initialSection ?? 'appearance');
  return <Modal title={m.settings} close={close} closeLabel={m.close} movable>
    <nav className="settings-tabs" aria-label={m.settings}>
      {([['appearance', m.appearance], ['highlights', m.highlights], ['buttons', m.buttonsAndKeys], ['keyboard', m.keyboard]] as const)
        .map(([id, label]) => <button key={id} aria-pressed={section === id} onClick={() => setSection(id)}>{label}</button>)}
    </nav>
    {section === 'appearance' && <div className="settings-form">
      <label><span><Globe2 size={16} />{m.language}</span><select value={language} onChange={event => setLanguage(event.target.value as Language)}>
        <option value="pt-BR">Português (Brasil)</option><option value="en">English</option></select></label>
      <label><span>{m.appearance}</span><select value={theme} onChange={event => setTheme(event.target.value as Theme)}>
        <option value="dark">{m.dark}</option><option value="light">{m.light}</option><option value="system">{m.system}</option></select></label>
      <fieldset className="terminal-colors"><legend>{m.terminalColors}</legend>
        <label><span>{m.palette}</span><select value={colors.palette ?? 'automatic'}
          onChange={event => setColors({ palette: event.target.value as Palette })}>
          <option value="automatic">{m.paletteAutomatic}</option><option value="classic">{m.paletteClassic}</option>
          <option value="floral">{m.paletteFloral}</option><option value="green">{m.paletteGreen}</option>
        </select></label>
        <label><span>{m.foreground}</span><span className="color-control"><input type="color" value={foreground}
          onChange={event => setColors(current => ({ ...current, foreground: event.target.value }))} /><code aria-hidden="true">{foreground}</code></span></label>
        <label><span>{m.background}</span><span className="color-control"><input type="color" value={background}
          onChange={event => setColors(current => ({ ...current, background: event.target.value }))} /><code aria-hidden="true">{background}</code></span></label>
        <button className="text-button" disabled={!colors.foreground && !colors.background}
          onClick={() => setColors({ palette: colors.palette })}>{m.resetColors}</button>
      </fieldset>
    </div>}
    {section === 'highlights' && <HighlightSettings {...props} />}
    {section === 'buttons' && <ButtonSettings {...props} />}
    {section === 'keyboard' && <div className="settings-form">
      <label>{m.backspaceKey}<select value={keyboard.backspace} onChange={event => {
        const backspace = event.target.value as TerminalKeyboard['backspace'];
        setKeyboard(current => ({ ...current, backspace }));
      }}>
        <option value="auto">{m.keyboardAuto}</option>
        <option value="bs">{m.keyboardBS}</option>
        <option value="del">{m.keyboardDEL}</option>
      </select></label>
      <label>{m.deleteKey}<select value={keyboard.delete} onChange={event => {
        const deleteKey = event.target.value as TerminalKeyboard['delete'];
        setKeyboard(current => ({ ...current, delete: deleteKey }));
      }}>
        <option value="standard">{m.keyboardDeleteStandard}</option>
        <option value="bs">{m.keyboardBS}</option>
        <option value="del">{m.keyboardDEL}</option>
      </select></label>
      <p className="settings-help">{m.terminalKeyboardHelp}</p>
      <fieldset className="preference-card">
        <legend>{m.terminalMouse}</legend>
        <label className="preference-check"><input type="checkbox" checked={keyboard.copyOnSelect}
          onChange={event => { const copyOnSelect = event.target.checked; setKeyboard(current => ({ ...current, copyOnSelect })); }} />
          {m.copyOnSelect}</label>
        <label className="preference-check"><input type="checkbox" checked={keyboard.rightClickPaste}
          onChange={event => { const rightClickPaste = event.target.checked; setKeyboard(current => ({ ...current, rightClickPaste })); }} />
          {m.rightClickPaste}</label>
        <p className="settings-help">{m.terminalMouseHelp}</p>
      </fieldset>
      <KeyMapSettings language={language} map={props.keyMap} setMap={props.setKeyMap} />
      {serverKeyboard && <fieldset className="preference-card">
        <legend>{serverKeyboard.name}</legend>
        <label>{m.serverBackspace}<select value={serverKeyboard.mode ?? ''} onChange={event => {
          serverKeyboard.set(event.target.value ? event.target.value as ServerBackspace : undefined);
        }}>
          <option value="">{m.keyboardInherit}</option>
          <option value="auto">{m.keyboardAuto}</option>
          <option value="bs">{m.keyboardBS}</option>
          <option value="del">{m.keyboardDEL}</option>
          {serverKeyboard.telnet && <option value="telnet-erase">{m.keyboardTelnetErase}</option>}
        </select></label>
        <p className="settings-help">{m.serverBackspaceHelp}</p>
      </fieldset>}
    </div>}
  </Modal>;
}

type KeyDraft = { original?: string; signature?: string; action: MappedAction };
const MAX_KEY_ROWS = 200;

function actionKind(action: MappedAction) {
  return action.kind === 'script' ? action.script : action.kind;
}

function KeyMapEditor({ language, map, setMap }: { language: Language; map: KeyMap; setMap: (map?: KeyMap) => void }) {
  const m = messages[language];
  const w = workspaceMessages[language];
  const [filter, setFilter] = useState('');
  const [draft, setDraft] = useState<KeyDraft>();
  const [capturing, setCapturing] = useState(false);
  const [draftError, setDraftError] = useState('');
  const [picking, setPicking] = useState(false);
  const entries = Object.entries(map.entries);
  const full = entries.length >= MAX_KEYMAP_ENTRIES;
  const term = filter.trim().toLowerCase();
  function describe(action: MappedAction) {
    if (action.kind === 'send') return `${m.sendString}: ${action.value}`;
    if (action.kind === 'script') return `${action.script === 'py' ? m.runPython : m.runVbs}: ${action.path}`;
    return `${w.keyFunction}: ${action.name}`;
  }
  const visible = entries.filter(([key, action]) => !term ||
    displaySignature(key).toLowerCase().includes(term) || describe(action).toLowerCase().includes(term));

  function open(next?: KeyDraft) {
    setDraft(next); setCapturing(false); setDraftError('');
  }
  function setKind(kind: string) {
    if (!draft) return;
    const action: MappedAction = kind === 'function' ? { kind: 'function', name: keyFunctions[0] }
      : kind === 'py' || kind === 'vbs' ? { kind: 'script', script: kind, path: '' } : { kind: 'send', value: '' };
    setDraft({ ...draft, action });
    setDraftError('');
  }
  async function chooseScript() {
    if (draft?.action.kind !== 'script' || picking) return;
    const script = draft.action.script;
    setPicking(true);
    try {
      const path = await desktop.pickScript(script);
      if (path) setDraft(current => current && { ...current, action: { kind: 'script', script, path } });
    } catch { setDraftError(m.scriptPickError); }
    finally { setPicking(false); }
  }
  function save() {
    if (!draft) return;
    const { original, signature } = draft;
    if (!signature) { setDraftError(w.keyNeedKey); return; }
    if (!validMappedAction(draft.action)) { setDraftError(w.keyNeedAction); return; }
    if (signature !== original && map.entries[signature]) { setDraftError(w.keyConflict(displaySignature(signature))); return; }
    const action = draft.action.kind === 'script' ? { ...draft.action, path: draft.action.path.trim() } : draft.action;
    // Keep the position of an edited mapping so the list does not jump.
    const next = original
      ? Object.fromEntries(entries.map(([key, value]) => key === original ? [signature, action] : [key, value]))
      : { ...map.entries, [signature]: action };
    setMap({ ...map, entries: next });
    open();
  }
  function remove(key: string) {
    const next = { ...map.entries };
    delete next[key];
    setMap({ ...map, entries: next });
    if (draft?.original === key) open();
  }

  const scriptAction = draft?.action.kind === 'script' ? draft.action : undefined;
  const editor = draft && <fieldset className="preference-card keymap-editor">
    <legend>{draft.original ? w.keyEditTitle : w.keyAdd}</legend>
    <label><span>{w.keyKey}</span>
      <button type="button" aria-pressed={capturing}
        onClick={() => { setCapturing(true); setDraftError(''); }} onBlur={() => setCapturing(false)}
        onKeyDown={event => {
          if (!capturing || event.key === 'Tab') return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.shiftKey) { setCapturing(false); return; }
          const signature = eventSignature(event.nativeEvent);
          if (!signature) return;
          setDraft({ ...draft, signature });
          setCapturing(false);
          setDraftError('');
        }}>{capturing ? m.pressShortcut : draft.signature ? displaySignature(draft.signature) : w.keyChoose}</button>
    </label>
    <label><span>{m.buttonAction}</span><select value={actionKind(draft.action)} onChange={event => setKind(event.target.value)}>
      <option value="send">{m.sendString}</option>
      <option value="vbs">{m.runVbs}</option>
      <option value="py">{m.runPython}</option>
      <option value="function">{w.keyFunction}</option>
    </select></label>
    {draft.action.kind === 'send' && <>
      <label><span>{m.sendStringValue}</span><textarea rows={3} maxLength={4000} spellCheck={false} value={draft.action.value}
        onChange={event => setDraft({ ...draft, action: { kind: 'send', value: event.target.value } })} /></label>
      <p className="settings-help">{m.sendStringHelp}</p>
    </>}
    {scriptAction && <>
      <label><span>{m.scriptPath}</span><input value={scriptAction.path} maxLength={4000} spellCheck={false}
        onChange={event => setDraft({ ...draft, action: { ...scriptAction, path: event.target.value } })} /></label>
      <button type="button" className="preference-add" disabled={picking || !native()} onClick={() => void chooseScript()}>{m.chooseScript}</button>
    </>}
    {draft.action.kind === 'function' && <label><span>{w.keyFunction}</span>
      <select value={draft.action.name} onChange={event => setDraft({ ...draft, action: { kind: 'function', name: event.target.value } })}>
        {keyFunctions.map(name => <option key={name} value={name}>{name}</option>)}
      </select></label>}
    {draftError && <p role="alert" className="shortcut-error">{draftError}</p>}
    <div className="preference-actions">
      <button type="button" className="primary" onClick={save}>{m.save}</button>
      <button type="button" onClick={() => open()}>{m.cancel}</button>
    </div>
  </fieldset>;

  return <>
    <div className="preference-actions">
      <button type="button" disabled={full || Boolean(draft && !draft.original)}
        onClick={() => open({ action: { kind: 'send', value: '' } })}><Plus size={15} />{w.keyAdd}</button>
      {entries.length > 8 && <input type="search" className="keymap-filter" aria-label={w.keyFilter} placeholder={w.keyFilter}
        value={filter} onChange={event => setFilter(event.target.value)} />}
    </div>
    {draft && !draft.original && editor}
    {!entries.length && <p className="settings-help">{w.keyEmpty}</p>}
    <ul className="keymap-list">
      {visible.slice(0, MAX_KEY_ROWS).map(([key, action]) => <li key={key}>
        {draft?.original === key ? editor : <div className="keymap-row">
          <kbd>{displaySignature(key)}</kbd>
          <span className="keymap-action" title={describe(action)}>{describe(action)}</span>
          <button type="button" className="icon-button" aria-label={`${w.libraryEdit} ${displaySignature(key)}`}
            onClick={() => open({ original: key, signature: key, action })}><Pencil size={14} /></button>
          <button type="button" className="icon-button" aria-label={`${w.libraryRemove} ${displaySignature(key)}`}
            onClick={() => remove(key)}><Trash2 size={14} /></button>
        </div>}
      </li>)}
    </ul>
    {visible.length > MAX_KEY_ROWS && <p className="settings-help">{w.keyMore(MAX_KEY_ROWS, visible.length)}</p>}
  </>;
}

function KeyMapSettings({ language, map, setMap }: { language: Language; map?: KeyMap; setMap: (map?: KeyMap) => void }) {
  const w = workspaceMessages[language];
  const [error, setError] = useState(false);
  const [pending, setPending] = useState<KeyMap>();
  async function importMap(file: File) {
    setError(false);
    setPending(undefined);
    try {
      if (!/\.key$/i.test(file.name) || file.size > 2 * 1024 * 1024) throw new Error();
      const result = parseKeyMap(decodeKeywordList(new Uint8Array(await file.arrayBuffer())), file.name);
      if (!result || !Object.keys(result.entries).length) throw new Error();
      setPending(result);
    } catch { setError(true); }
  }
  return <fieldset className="preference-card">
    <legend>{w.keyMap}</legend>
    <p className="settings-help">{w.keyHint}</p>
    <label>{w.keyImport}<input type="file" accept=".key" onChange={event => {
      const file = event.currentTarget.files?.[0];
      if (file) void importMap(file);
      event.currentTarget.value = '';
    }} /></label>
    {error && <p role="alert" className="shortcut-error">{w.keyInvalid}</p>}
    {pending && <>
      <p className="settings-help">{pending.name} · {w.keySummary(Object.keys(pending.entries).length, pending.skipped)}</p>
      <p className="settings-help">{w.keyImportNote}</p>
      <div className="preference-actions">
        <button className="primary" onClick={() => { setMap({ ...pending, enabled: true }); setPending(undefined); }}>{w.keyActivate}</button>
        <button onClick={() => setPending(undefined)}>{messages[language].cancel}</button>
      </div>
    </>}
    {map && !pending && <>
      <p className="settings-help">{map.name} · {w.keySummary(Object.keys(map.entries).length, map.skipped)}</p>
      <div className="preference-actions">
        <button onClick={() => setMap({ ...map, enabled: !map.enabled })}>{map.enabled ? w.keyDeactivate : w.keyActivate}</button>
        <button onClick={() => setMap()}>{w.keyClear}</button>
      </div>
      <KeyMapEditor language={language} map={map} setMap={setMap} />
    </>}
    {!map && !pending && <button type="button" onClick={() => setMap({ name: w.keyCustomName, enabled: true, skipped: 0, entries: {} })}>
      <Plus size={15} />{w.keyNew}</button>}
  </fieldset>;
}


function HighlightSettings({ m, highlights, setHighlights }: Pick<SettingsProps, 'm' | 'highlights' | 'setHighlights'>) {
  const file = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState<string>();
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const latest = useRef(highlights);
  latest.current = highlights;
  function update(id: string, patch: Partial<HighlightRule>) {
    setHighlights(current => current.map(rule => rule.id === id ? { ...rule, ...patch } : rule));
  }
  function append(rules: Omit<HighlightRule, 'id'>[], skipped = 0) {
    const current = latest.current;
    const key = (rule: Omit<HighlightRule, 'id'>) => JSON.stringify([
      rule.regex || rule.caseSensitive ? rule.text : rule.text.toLowerCase(),
      !!rule.regex, rule.caseSensitive, rule.regex ? rule.regexLineMode !== false || highlightNeedsLine(rule.text) : !!rule.wholeWord,
      !!rule.regexSubstrings,
      rule.foreground.toLowerCase(), rule.background?.toLowerCase(),
    ]);
    const seen = new Set(current.map(key));
    const additions: HighlightRule[] = [];
    for (const rule of rules) {
      const word = key(rule);
      if (seen.has(word) || current.length + additions.length >= MAX_HIGHLIGHTS) { skipped++; continue; }
      seen.add(word);
      additions.push({ ...rule, id: crypto.randomUUID() });
    }
    setHighlights([...additions, ...current]);
    setNotice({ text: `${m.importedHighlights} ${additions.length}${skipped ? ` · ${m.skippedHighlights} ${skipped}` : ''}` });
  }
  async function readLists(files: File[]) {
    const parsed = await Promise.all(files.map(async file => {
      if (file.size > 128 * 1024) return;
      try { return parseKeywordList(decodeKeywordList(new Uint8Array(await file.arrayBuffer()))); }
      catch { return; }
    }));
    if (parsed.every(entry => !entry)) { setNotice({ text: m.highlightImportError, error: true }); return; }
    append(parsed.flatMap(entry => entry?.rules ?? []), parsed.reduce((sum, entry) => sum + (entry?.skipped ?? 1), 0));
  }
  return <div className="settings-form">
    <p className="settings-help">{m.highlightHelp}</p>
    <div className="preference-actions">
      <button disabled={highlights.length >= MAX_HIGHLIGHTS} onClick={() => {
        const id = crypto.randomUUID();
        setHighlights(current => [{ id, text: '', foreground: '#ffca68', caseSensitive: false }, ...current]);
        setExpanded(id);
      }}>
        <Plus size={16} />{m.addHighlight}
      </button>
      <button onClick={() => append([
        { text: 'UP', foreground: '#40c774', caseSensitive: false, wholeWord: true },
        { text: 'DOWN', foreground: '#ed6262', caseSensitive: false, wholeWord: true },
      ])}>{m.statusHighlights}</button>
      <button onClick={() => append([
        { name: m.userPromptHighlight, text: promptPatterns.user, foreground: '#64b5f6', caseSensitive: false, regex: true },
        { name: m.passwordPromptHighlight, text: promptPatterns.password, foreground: '#ffad66', caseSensitive: false, regex: true },
        { name: m.hostPromptHighlight, text: promptPatterns.host, foreground: '#53d9a4', caseSensitive: false, regex: true },
      ])}>{m.addPromptHighlights}</button>
      <button onClick={() => file.current?.click()}>{m.importHighlights}</button>
      <input ref={file} type="file" accept=".ini" multiple aria-label={m.importHighlights} hidden onChange={event => {
        const selected = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        if (selected.length) void readLists(selected);
      }} />
    </div>
    {notice && <p className={notice.error ? 'shortcut-error' : 'settings-help'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
    {highlights.map((rule, index) => {
      const name = rule.name?.trim() || m.highlightRule + ' ' + (index + 1);
      const open = expanded === rule.id;
      const error = open && rule.regex && !validHighlightRegex(rule.text);
      const requiresLine = open && rule.regex && highlightNeedsLine(rule.text);
      return <section className="highlight-card" key={rule.id}>
        <button type="button" className="highlight-summary" aria-expanded={open}
          title={rule.text || name} onClick={() => setExpanded(open ? undefined : rule.id)}>
          <ChevronRight size={14} aria-hidden="true" />
          <span className="highlight-swatch" aria-hidden="true" style={{ backgroundColor: rule.foreground }} />
          <span className="highlight-label">{name}</span>
          <code>{rule.text}</code>
          {rule.regex && <span className="highlight-kind">Regex</span>}
        </button>
        {open && <fieldset className="preference-card">
          <label><span>{m.highlightName}</span><input maxLength={80} value={rule.name ?? ''} placeholder={name}
            onChange={event => update(rule.id, { name: event.target.value })} /></label>
          <label><span>{m.highlightText}</span><input value={rule.text} maxLength={MAX_HIGHLIGHT_TEXT}
            aria-invalid={error || undefined}
            onChange={event => update(rule.id, { text: event.target.value })} /></label>
          {rule.regex && <p className="settings-help">{m.highlightRegexExample}</p>}
          {error && <p className="shortcut-error" role="alert">{m.highlightRegexInvalid}</p>}
          <label><span>{m.foreground}</span><input type="color" value={rule.foreground}
            onChange={event => update(rule.id, { foreground: event.target.value })} /></label>
          <label className="preference-check"><input type="checkbox" checked={Boolean(rule.background)}
            onChange={event => update(rule.id, { background: event.target.checked ? '#3a3020' : undefined })} />{m.highlightBackground}</label>
          {rule.background && <label><span>{m.background}</span><input type="color" value={rule.background}
            onChange={event => update(rule.id, { background: event.target.value })} /></label>}
          <div className="preference-actions">
            <label className="preference-check"><input type="checkbox" checked={rule.regex === true}
              onChange={event => update(rule.id, { regex: event.target.checked })} />{m.highlightRegex}</label>
            {rule.regex && <label className="preference-check"><input type="checkbox" disabled={requiresLine} checked={requiresLine || rule.regexLineMode !== false}
              onChange={event => update(rule.id, { regexLineMode: event.target.checked })} />{m.highlightRegexLine}</label>}
            <label className="preference-check"><input type="checkbox" checked={rule.regex ? !rule.regexSubstrings : rule.wholeWord === true}
              onChange={event => update(rule.id, rule.regex ? { regexSubstrings: !event.target.checked } : { wholeWord: event.target.checked })} />{m.wholeWord}</label>
            <label className="preference-check"><input type="checkbox" checked={rule.caseSensitive}
              onChange={event => update(rule.id, { caseSensitive: event.target.checked })} />{m.caseSensitive}</label>
            <button className="icon-button" aria-label={`${m.removeHighlight} ${index + 1}`}
              onClick={() => setHighlights(current => current.filter(item => item.id !== rule.id))}><Trash2 size={15} /></button>
          </div>
        </fieldset>}
      </section>;
    })}
  </div>;
}

function ButtonSettings({ m, mac, labels, buttons, setButtons, groups, group, setGroup, renameGroup, removeGroup }:
  Pick<SettingsProps, 'm' | 'mac' | 'labels' | 'buttons' | 'setButtons' | 'groups' | 'group' | 'setGroup' | 'renameGroup' | 'removeGroup'>) {
  const [capturing, setCapturing] = useState<string>();
  const [error, setError] = useState('');
  const options = [{ id: GENERAL_GROUP, name: m.generalGroup }, ...groups];
  const selected = groups.find(item => item.id === group);
  const inGroup = (button: Button) => button.kind === 'text' && (button.group ?? GENERAL_GROUP) === group;
  function update(id: string, apply: (button: Button) => Button) {
    setButtons(current => current.map(item => item.id === id ? apply(item) : item));
  }
  function move(id: string, direction: number) {
    setButtons(current => {
      const from = current.findIndex(item => item.id === id);
      if (from < 0) return current;
      const peers = current.flatMap((item, index) => item.kind === current[from].kind
        && (item.kind === 'builtin' || inGroup(item)) ? [index] : []);
      const to = peers[peers.indexOf(from) + direction];
      if (to === undefined) return current;
      const next = [...current];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  }
  function capture(event: KeyboardEvent<HTMLButtonElement>, id: string) {
    if (capturing !== id || event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') { setCapturing(undefined); setError(''); return; }
    const key = pressedShortcut(event.nativeEvent);
    if (!key) return;
    if (buttons.some(item => item.id !== id && item.shortcut === key)) { setError(m.shortcutConflict); return; }
    update(id, item => ({ ...item, shortcut: key }));
    setCapturing(undefined);
    setError('');
  }
  return <div className="settings-form">
    <p className="settings-help">{m.buttonHelp}</p>
    <label><span>{m.buttonGroup}</span><select value={group} onChange={event => setGroup(event.target.value)}>
      {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select></label>
    {selected && <div className="preference-card">
      <label><span>{m.groupName}</span><input key={selected.id} defaultValue={selected.name} maxLength={48}
        onBlur={event => { const name = event.target.value.trim(); renameGroup(name); if (!name) event.target.value = selected.name; }} /></label>
      <button className="preference-add" title={m.removeGroupHelp} onClick={removeGroup}>{m.removeGroup}</button>
    </div>}
    <div className="preference-actions">
      <button disabled={buttons.filter(item => item.kind === 'text').length >= MAX_CUSTOM_BUTTONS} onClick={() =>
        setButtons(current => [{ kind: 'text', id: crypto.randomUUID(), visible: true, shortcut: '', label: '', text: '', action: 'send', group }, ...current])}>
        <Plus size={15} />{m.addButton}</button>
      <button className="text-button" onClick={() => {
        const defaults = defaultButtons(mac);
        const keys = new Set(defaults.map(item => item.shortcut).filter(Boolean));
        setButtons(current => [...defaults, ...current.filter(item => item.kind === 'text').map(item =>
          keys.has(item.shortcut) ? { ...item, shortcut: '' } : item)]);
        setCapturing(undefined); setError('');
      }}>{m.resetButtons}</button>
    </div>
    {buttons.filter(item => item.kind === 'builtin' || inGroup(item)).map(item => {
      const label = item.kind === 'builtin' ? labels[item.id].label : item.label.trim() || m.customButton;
      const peers = buttons.filter(button => button.kind === item.kind && (button.kind === 'builtin' || inGroup(button)));
      const index = peers.findIndex(button => button.id === item.id);
      return <fieldset className="preference-card" key={item.id}><legend>{label}</legend>
        {item.kind === 'text' && <>
          <label><span>{m.buttonLabel}</span><input maxLength={48} value={item.label}
            onChange={event => update(item.id, button => button.kind === 'text' ? { ...button, label: event.target.value } : button)} /></label>
          <ToolbarActionFields m={m} action={item.action} text={item.text} update={(action, text) =>
            update(item.id, button => button.kind === 'text' ? { ...button, action, text } : button)} />
          <label><span>{m.buttonColor}</span><input type="color" value={item.color ?? '#edcb56'}
            onChange={event => update(item.id, button => button.kind === 'text' ? { ...button, color: event.target.value } : button)} /></label>
          <label><span>{m.buttonGroup}</span><select value={item.group ?? GENERAL_GROUP}
            onChange={event => update(item.id, button => button.kind === 'text' ? { ...button, group: event.target.value } : button)}>
            {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select></label>
        </>}
        <div className="button-settings-row">
          <label className="preference-check"><input type="checkbox" checked={item.visible}
            onChange={event => update(item.id, button => ({ ...button, visible: event.target.checked }))} />{m.showButton}</label>
          <div className="preference-reorder">
            <button className="icon-button" disabled={index === 0} aria-label={`${m.moveUp} ${label}`} onClick={() => move(item.id, -1)}><ArrowUp size={15} /></button>
            <button className="icon-button" disabled={index === peers.length - 1} aria-label={`${m.moveDown} ${label}`} onClick={() => move(item.id, 1)}><ArrowDown size={15} /></button>
            {item.kind === 'text' && <button className="icon-button" aria-label={`${m.removeButton} ${label}`}
              onClick={() => setButtons(current => current.filter(button => button.id !== item.id))}><Trash2 size={15} /></button>}
          </div>
        </div>
        <div className="preference-actions shortcut-editor">
          <button aria-label={`${m.assignShortcut} ${label}`} aria-pressed={capturing === item.id}
            onClick={() => { setCapturing(item.id); setError(''); }}
            onBlur={() => { setCapturing(current => current === item.id ? undefined : current); setError(''); }}
            onKeyDown={event => capture(event, item.id)}>
            {capturing === item.id ? m.pressShortcut : displayShortcut(item.shortcut, mac) || m.assignShortcut}
          </button>
          <button className="icon-button" disabled={!item.shortcut} aria-label={`${m.clearShortcut} ${label}`}
            onClick={() => update(item.id, button => ({ ...button, shortcut: '' }))}><X size={15} /></button>
          {capturing === item.id && error && <span className="shortcut-error" role="alert">{error}</span>}
        </div>
      </fieldset>;
    })}
  </div>;
}
