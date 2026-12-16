import { useEffect, useRef, useState } from 'react';
import { Download, Folder, FolderUp, Plus, RefreshCw, Upload } from 'lucide-react';
import { Modal } from './Dialogs';
import { ToolbarActionFields } from './SettingsDialog';
import { desktop, type SerialSettings, type SftpListing } from '../services/desktop';
import { isScriptAction, readPreference, type ButtonAction } from '../preferences';
import { errorMessage, messages, type Language } from '../locales/messages';
import { workspaceMessages } from '../locales/workspace';
import { storePreference } from '../preference-storage';

export type LibraryItem = { id: string; name: string; action: ButtonAction; text: string };
export const libraryPreference = 'manusterm.commandLibrary';
const libraryLimit = 200;

export function readLibrary(): LibraryItem[] {
  const value = readPreference(libraryPreference);
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0, libraryLimit).filter((item: LibraryItem | null) => {
    if (!item || typeof item.id !== 'string' || seen.has(item.id) || typeof item.name !== 'string' ||
      typeof item.text !== 'string' || !['send', 'literal', 'py', 'vbs'].includes(item.action)) return false;
    seen.add(item.id);
    return true;
  }).map(item => ({ ...item, name: item.name.slice(0, 80), text: item.text.slice(0, 4000) }));
}

export function LibraryDialog({ language, items, target, close, save, remove, run, canRun }: {
  language: Language; items: LibraryItem[]; target?: string; close: () => void;
  save: (item: LibraryItem) => void; remove: (id: string) => void;
  run: (item: LibraryItem) => void; canRun: (item: LibraryItem) => boolean;
}) {
  const m = messages[language];
  const w = workspaceMessages[language];
  const [filter, setFilter] = useState('');
  const [draft, setDraft] = useState<LibraryItem>();
  const [deleting, setDeleting] = useState<string>();
  const shown = items.filter(item => item.name.toLocaleLowerCase(language).includes(filter.toLocaleLowerCase(language).trim()));
  return <Modal title={w.library} close={close} closeLabel={m.close} movable>
    {draft ? <form className="connection-form" onSubmit={event => {
      event.preventDefault();
      const name = draft.name.trim();
      const text = isScriptAction(draft.action) ? draft.text.trim() : draft.text;
      if (name && text) { save({ ...draft, name, text }); setDraft(undefined); }
    }}>
      <fieldset>
        <label>{w.libraryName}<input required maxLength={80} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <ToolbarActionFields m={m} action={draft.action} text={draft.text} required
          update={(action, text) => setDraft({ ...draft, action, text })} />
      </fieldset>
      <div className="dialog-actions">
        <button type="button" onClick={() => setDraft(undefined)}>{m.cancel}</button>
        <button className="primary">{m.save}</button>
      </div>
    </form> : <div className="connection-form workspace-list">
      <p className="settings-help">{target ? `${w.libraryTarget} · ${target}` : w.libraryNoTarget}</p>
      <div className="preference-actions">
        <input type="search" aria-label={w.libraryFind} placeholder={w.libraryFind} value={filter} data-initial-focus
          onChange={event => setFilter(event.target.value)} />
        <button disabled={items.length >= libraryLimit} onClick={() => setDraft({ id: crypto.randomUUID(), name: '', text: '', action: 'send' })}>
          <Plus size={15} />{w.libraryNew}
        </button>
      </div>
      {!shown.length && <p className="settings-help">{w.libraryEmpty}</p>}
      {shown.map(item => <div className="workspace-list-row" key={item.id}>
        <span title={item.name}>{item.name}</span>
        {deleting === item.id ? <>
          <button onClick={() => setDeleting(undefined)}>{m.cancel}</button>
          <button className="danger" onClick={() => { remove(item.id); setDeleting(undefined); }}>{m.confirm}</button>
        </> : <>
          <button disabled={!canRun(item)} onClick={() => run(item)}>{w.libraryRun}</button>
          <button onClick={() => setDraft(item)}>{w.libraryEdit}</button>
          <button onClick={() => setDeleting(item.id)}>{w.libraryRemove}</button>
        </>}
      </div>)}
    </div>}
  </Modal>;
}

const serialPreference = 'manusterm.serialSettings';
const serialDefault: SerialSettings = { port: '', baud: 9600, dataBits: 8, stopBits: 1, parity: 'none', flow: 'none' };

export function SerialDialog({ language, pending, error, close, connect }: {
  language: Language; pending: boolean; error: string; close: () => void; connect: (settings: SerialSettings) => void;
}) {
  const m = messages[language];
  const w = workspaceMessages[language];
  const [settings, setSettings] = useState<SerialSettings>(() => ({ ...serialDefault, ...readPreference(serialPreference) as Partial<SerialSettings> }));
  const [ports, setPorts] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let alive = true;
    void desktop.serialPorts().then(result => { if (alive) setPorts(result); }, () => {});
    return () => { alive = false; };
  }, [refresh]);
  return <Modal title={w.serial} close={close} closeLabel={m.close}>
    <form className="connection-form" onSubmit={event => {
      event.preventDefault();
      const selection = { ...settings, port: settings.port.trim() };
      if (!selection.port || pending) return;
      storePreference(serialPreference, JSON.stringify(selection));
      connect(selection);
    }}>
      <fieldset disabled={pending}>
        <label>{w.serialPort}<input required data-initial-focus list="serial-ports" maxLength={240} value={settings.port}
          placeholder={w.serialPlaceholder} onChange={event => setSettings({ ...settings, port: event.target.value })} /></label>
        <datalist id="serial-ports">{ports.map(port => <option key={port} value={port} />)}</datalist>
        <button type="button" className="preference-add" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={14} />{w.sftpRefresh}</button>
        <label>{w.baud}<input required type="number" min={50} max={4000000} value={settings.baud || ''}
          onChange={event => setSettings({ ...settings, baud: Number(event.target.value) })} /></label>
        <div className="connection-row">
          <label>{w.dataBits}<select value={settings.dataBits} onChange={event => setSettings({ ...settings, dataBits: Number(event.target.value) })}>
            {[5, 6, 7, 8].map(value => <option key={value}>{value}</option>)}
          </select></label>
          <label>{w.stopBits}<select value={settings.stopBits} onChange={event => setSettings({ ...settings, stopBits: Number(event.target.value) })}>
            <option>1</option><option>2</option>
          </select></label>
        </div>
        <label>{w.parity}<select value={settings.parity} onChange={event => setSettings({ ...settings, parity: event.target.value as SerialSettings['parity'] })}>
          <option value="none">{w.parityNone}</option><option value="even">{w.parityEven}</option><option value="odd">{w.parityOdd}</option>
        </select></label>
        <label>{w.flow}<select value={settings.flow} onChange={event => setSettings({ ...settings, flow: event.target.value as SerialSettings['flow'] })}>
          <option value="none">{w.flowNone}</option><option value="hardware">{w.flowHardware}</option><option value="software">{w.flowSoftware}</option>
        </select></label>
        {error && <p role="alert" className="shortcut-error">{error}</p>}
      </fieldset>
      <div className="dialog-actions"><button type="button" onClick={close}>{m.cancel}</button>
        <button className="primary" disabled={pending}>{pending ? m.connecting : m.connect}</button></div>
    </form>
  </Modal>;
}

export function SftpDialog({ language, id, title, close }: { language: Language; id: number; title: string; close: () => void }) {
  const m = messages[language];
  const w = workspaceMessages[language];
  const [path, setPath] = useState('.');
  const [listing, setListing] = useState<SftpListing>();
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const operation = useRef(0);
  const join = (name: string) => (listing?.path.replace(/\/$/, '') ?? '.') + '/' + name;

  async function update(target: string, transfer?: () => Promise<boolean>, success?: string) {
    const generation = ++operation.current;
    setPending(true); setError(''); setStatus('');
    try {
      if (transfer && !await transfer()) return;
      if (operation.current !== generation) return;
      if (!transfer || success === w.sftpSent) {
        const result = await desktop.listSftp(id, target);
        if (operation.current !== generation) return;
        setListing(result); setPath(result.path);
      }
      setStatus(success ?? '');
    } catch (failure) {
      if (operation.current === generation) setError(failure === 'sftp' ? w.sftpFailed : errorMessage(failure, language));
    } finally { if (operation.current === generation) setPending(false); }
  }
  useEffect(() => { void update('.'); return () => { operation.current++; }; }, [id]);

  return <Modal title={w.sftp} close={close} closeLabel={m.close} movable>
    <div className="connection-form workspace-list">
      <p className="settings-help">{title}</p>
      <form className="sftp-path" onSubmit={event => { event.preventDefault(); if (!pending && path.trim()) void update(path.trim()); }}>
        <label>{w.sftpPath}<input data-initial-focus value={path} maxLength={4096} onChange={event => setPath(event.target.value)} /></label>
        <button disabled={pending || !path.trim()}>{w.sftpList}</button>
      </form>
      <div className="preference-actions">
        <button disabled={!listing || pending} onClick={() => void update(join('..'))}><FolderUp size={15} />{w.sftpParent}</button>
        <button disabled={!listing || pending} onClick={() => {
          const directory = listing!.path;
          void update(directory, () => desktop.uploadSftp(id, directory), w.sftpSent);
        }}><Upload size={15} />{w.sftpUpload}</button>
      </div>
      {error && <p role="alert" className="shortcut-error">{error}</p>}
      {(pending || status) && <p role="status" className="settings-help">{pending ? m.connecting : status}</p>}
      {listing?.limited && <p className="settings-help">{w.sftpLimited}</p>}
      {listing && !listing.entries.length && <p className="settings-help">{w.sftpEmpty}</p>}
      {listing?.entries.map(entry => <div className="workspace-list-row" key={entry.name}>
        {entry.directory ? <button className="text-button" disabled={pending} onClick={() => void update(join(entry.name))}>
          <Folder size={15} />{entry.name}
        </button> : <span title={entry.name}>{entry.name}</span>}
        <small>{entry.directory ? w.sftpFolder : entry.size?.toLocaleString(language)}</small>
        {entry.file && <button disabled={pending} onClick={() => void update(listing.path,
          () => desktop.downloadSftp(id, join(entry.name)), w.sftpSaved)}><Download size={15} />{w.sftpDownload}</button>}
      </div>)}
    </div>
  </Modal>;
}
