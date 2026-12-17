import { useMemo, useRef, useState } from 'react';
import { FileUp, FolderOpen } from 'lucide-react';
import { Modal } from './Dialogs';
import { errorMessage, messages, type Language } from '../locales/messages';
import { secureCrtMessages } from '../locales/securecrt';
import { decodeKeywordList } from '../keyword-import';
import { desktop, native, type Profile } from '../services/desktop';
import type { Button, ButtonGroup } from '../preferences';
import { isSessionSkip, mergeButtonGroups, parseButtonBar, parseSession, passwordLabel,
  type SessionImport, type SessionSkip } from '../securecrt-import';

type SessionCandidate = SessionImport & { key: string; path: string };
type SkipReason = SessionSkip['reason'] | 'exists';

const MAX_INI_SIZE = 1024 * 1024;
const MAX_SESSION_FILES = 2000;

async function readText(file: File) {
  if (file.size > MAX_INI_SIZE) throw new Error('tooLarge');
  return decodeKeywordList(new Uint8Array(await file.arrayBuffer()));
}

export function SecureCrtImportDialog({ language, close, buttons, groups, setToolbar, profiles, saveProfile, savedProfiles,
  linkProfileGroups }: {
  language: Language; close: () => void;
  buttons: Button[]; groups: ButtonGroup[]; setToolbar: (buttons: Button[], groups: ButtonGroup[]) => void;
  profiles: Profile[]; saveProfile: (profile: Profile) => Promise<Profile>; savedProfiles: (profiles: Profile[]) => void;
  linkProfileGroups: (links: Record<number, string>) => void;
}) {
  const m = messages[language];
  const s = secureCrtMessages[language];
  const filesInput = useRef<HTMLInputElement>(null);
  const barInput = useRef<HTMLInputElement>(null);

  const [bar, setBar] = useState<{ name: string; text: string }>();
  const [barError, setBarError] = useState(false);
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [skipPasswords, setSkipPasswords] = useState(false);
  const [barNotice, setBarNotice] = useState<string[]>();

  const parsed = useMemo(() => {
    if (!bar) return;
    try { return parseButtonBar(bar.text, variables); } catch { return; }
  }, [bar, variables]);
  const referenced = useMemo(() => {
    if (!bar) return [];
    try { return parseButtonBar(bar.text).variables; } catch { return []; }
  }, [bar]);
  const importable = parsed?.groups.map(group => ({
    ...group, buttons: skipPasswords ? group.buttons.filter(button => !passwordLabel.test(button.label)) : group.buttons,
  })) ?? [];

  const [candidates, setCandidates] = useState<SessionCandidate[]>([]);
  const [skips, setSkips] = useState<{ path: string; reason: SkipReason }[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [link, setLink] = useState(true);
  const [pending, setPending] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<{ text: string; errors: string[] }>();
  const [folderError, setFolderError] = useState('');
  const [limitedFolder, setLimitedFolder] = useState(false);

  async function loadBar(file: File) {
    setBarError(false); setBarNotice(undefined); setExcluded(new Set());
    try {
      const text = await readText(file);
      parseButtonBar(text);
      setBar({ name: file.name, text });
    } catch { setBar(undefined); setBarError(true); }
  }

  function importButtons() {
    const selected = importable.filter(group => !excluded.has(group.name));
    const result = mergeButtonGroups(selected, buttons, groups);
    setToolbar(result.buttons, result.groups);
    setBarNotice([s.buttonsImported(result.added, result.groupCount),
      ...result.duplicates ? [s.buttonsDuplicated(result.duplicates)] : [], ...result.limited ? [s.buttonsLimit] : []]);
  }

  async function loadSessionFiles(files: File[]) {
    const entries = await Promise.all(files.filter(file => /\.ini$/i.test(file.name)).slice(0, MAX_SESSION_FILES)
      .map(async file => {
        try { return { path: file.name, text: await readText(file) }; } catch { return { path: file.name }; }
      }));
    loadSessions(entries, files.length > MAX_SESSION_FILES);
  }

  async function pickSessionFolder() {
    setFolderError('');
    try {
      const folder = await desktop.pickSecureCrtSessions();
      if (folder) loadSessions(folder.files, folder.limited);
    } catch (error) { setFolderError(errorMessage(error, language)); }
  }

  function loadSessions(entries: { path: string; text?: string }[], limited: boolean) {
    setSessionNotice(undefined);
    setLimitedFolder(limited);
    const existing = new Set(profiles.map(profile => `${profile.folder}/${profile.name}`.toLowerCase()));
    const found: SessionCandidate[] = [];
    const ignored: { path: string; reason: SkipReason }[] = [];
    for (const { path, text } of entries) {
      let item: SessionImport | SessionSkip;
      try { item = text === undefined ? { path, reason: 'invalid' } : parseSession(text, path); } catch { item = { path, reason: 'invalid' }; }
      if (isSessionSkip(item)) {
        if (item.reason !== 'template') ignored.push(item);
        continue;
      }
      const key = `${item.profile.folder}/${item.profile.name}`.toLowerCase();
      if (existing.has(key) || found.some(candidate => candidate.key === key)) { ignored.push({ path, reason: 'exists' }); continue; }
      found.push({ ...item, key, path });
    }
    found.sort((first, second) => first.key.localeCompare(second.key));
    setCandidates(found);
    setSkips(ignored);
    setChosen(new Set(found.map(candidate => candidate.key)));
  }

  async function importSessions() {
    if (pending) return;
    setPending(true);
    const saved: Profile[] = [];
    const errors: string[] = [];
    const links: Record<number, string> = {};
    for (const candidate of candidates.filter(item => chosen.has(item.key))) {
      try {
        const profile = await saveProfile({ ...candidate.profile, id: null });
        saved.push(profile);
        if (link && candidate.buttonGroup && profile.id !== null) links[profile.id] = candidate.buttonGroup;
      } catch (error) { errors.push(`${candidate.path}: ${errorMessage(error, language)}`); }
    }
    savedProfiles(saved);
    if (Object.keys(links).length) linkProfileGroups(links);
    const done = new Set(saved.map(profile => `${profile.folder}/${profile.name}`.toLowerCase()));
    setCandidates(current => current.filter(item => !done.has(item.key)));
    setSessionNotice({ text: s.sessionsImported(saved.length), errors });
    setPending(false);
  }

  const selectedCount = candidates.filter(item => chosen.has(item.key)).length;
  const importCount = importable.filter(group => !excluded.has(group.name)).reduce((sum, group) => sum + group.buttons.length, 0);

  return <Modal title={s.importTitle} close={close} closeLabel={m.close} movable>
    <div className="settings-form securecrt-import">
      <fieldset className="preference-card">
        <legend>{s.buttonsSection}</legend>
        <p className="settings-help">{s.buttonsHelp}</p>
        <div className="preference-actions">
          <button type="button" data-initial-focus="" onClick={() => barInput.current?.click()}><FileUp size={15} />{s.chooseButtonBar}</button>
          {bar && <span className="settings-help">{bar.name}</span>}
        </div>
        <input ref={barInput} type="file" accept=".ini" hidden aria-label={s.chooseButtonBar} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void loadBar(file);
        }} />
        {barError && <p role="alert" className="shortcut-error">{s.buttonBarInvalid}</p>}
        {parsed && <>
          {referenced.map(name => <label key={name}><span>{s.variableLabel(name)}</span>
            <input value={variables[name] ?? ''} spellCheck={false} placeholder="C:\Users\..."
              onChange={event => setVariables(current => ({ ...current, [name]: event.target.value }))} /></label>)}
          {referenced.length > 0 && <p className="settings-help">{s.variableHelp}</p>}
          <ul className="import-list">
            {importable.map(group => <li key={group.name}>
              <label className="preference-check"><input type="checkbox" disabled={!group.buttons.length}
                checked={group.buttons.length > 0 && !excluded.has(group.name)}
                onChange={event => setExcluded(current => {
                  const next = new Set(current);
                  if (event.target.checked) next.delete(group.name); else next.add(group.name);
                  return next;
                })} />
                <strong>{group.name}</strong><small>{s.groupSummary(group.buttons.length)}</small></label>
              {group.buttons.length > 0 && <small className="import-labels">{group.buttons.map(button => button.label).join(' · ')}</small>}
            </li>)}
          </ul>
          {parsed.skipped > 0 && <p className="settings-help">{s.skippedEntries(parsed.skipped)}</p>}
          <label className="preference-check"><input type="checkbox" checked={skipPasswords}
            onChange={event => setSkipPasswords(event.target.checked)} />{s.skipPasswords}</label>
          <p className="settings-help import-warning">{s.secretWarning}</p>
          <div className="dialog-actions">
            <button type="button" className="primary" disabled={!importCount} onClick={importButtons}>{s.importButtons} ({importCount})</button>
          </div>
          {barNotice && <p role="status" className="settings-help">{barNotice.join(' ')}</p>}
        </>}
      </fieldset>

      <fieldset className="preference-card">
        <legend>{s.sessionsSection}</legend>
        <p className="settings-help">{s.sessionsHelp}</p>
        {!native() && <p className="shortcut-error">{s.desktopOnly}</p>}
        <div className="preference-actions">
          <button type="button" disabled={!native()} onClick={() => void pickSessionFolder()}><FolderOpen size={15} />{s.chooseSessionFolder}</button>
          <button type="button" disabled={!native()} onClick={() => filesInput.current?.click()}><FileUp size={15} />{s.chooseSessionFiles}</button>
        </div>
        <input ref={filesInput} type="file" accept=".ini" multiple hidden aria-label={s.chooseSessionFiles} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) void loadSessionFiles(files);
        }} />
        {folderError && <p role="alert" className="shortcut-error">{folderError}</p>}
        {limitedFolder && <p className="settings-help">{s.folderLimited}</p>}
        {(candidates.length > 0 || skips.length > 0) && <>
          <p className="settings-help">{s.sessionsFound(candidates.length)}</p>
          {candidates.length > 0 && <ul className="import-list">
            {candidates.map(item => <li key={item.key}>
              <label className="preference-check"><input type="checkbox" checked={chosen.has(item.key)} onChange={event => setChosen(current => {
                const next = new Set(current);
                if (event.target.checked) next.add(item.key); else next.delete(item.key);
                return next;
              })} />
                <strong>{item.profile.folder ? `${item.profile.folder}/` : ''}{item.profile.name}</strong>
                <small>{item.profile.protocol === 'ssh' ? `SSH2 · ${item.profile.username}@` : 'Telnet · '}{item.profile.endpoint.host}:{item.profile.endpoint.port}
                  {item.buttonGroup ? ` · ${s.buttonBarColumn}: ${item.buttonGroup}` : ''}</small></label>
            </li>)}
          </ul>}
          {skips.length > 0 && <ul className="import-list import-skipped">
            {skips.map(item => <li key={item.path}><small>{item.path} · {s.sessionSkipped[item.reason]}</small></li>)}
          </ul>}
          {candidates.length > 0 && <>
            <label className="preference-check"><input type="checkbox" checked={link} onChange={event => setLink(event.target.checked)} />{s.linkButtonBars}</label>
            <div className="dialog-actions">
              <button type="button" className="primary" disabled={!selectedCount || pending || !native()}
                onClick={() => void importSessions()}>{s.importSessions} ({selectedCount})</button>
            </div>
          </>}
        </>}
        {sessionNotice && <div role="status" className="settings-help">
          <p>{sessionNotice.text}</p>
          {sessionNotice.errors.length > 0 && <><p className="shortcut-error">{s.sessionsFailed(sessionNotice.errors.length)}</p>
            <ul className="import-list import-skipped">{sessionNotice.errors.map(error => <li key={error}><small>{error}</small></li>)}</ul></>}
        </div>}
      </fieldset>
    </div>
  </Modal>;
}
