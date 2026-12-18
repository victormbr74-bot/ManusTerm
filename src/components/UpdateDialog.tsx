import { useState } from 'react';
import { Modal } from './Dialogs';
import { errorMessage, messages, type Language } from '../locales/messages';
import { updateMessages } from '../locales/updates';
import type { UpdateInfo } from '../services/desktop';

export function UpdateDialog({ language, info, auto, setAuto, close, skip, install }: {
  language: Language; info: UpdateInfo; auto: boolean; setAuto: (auto: boolean) => void;
  close: () => void; skip: () => void; install: () => Promise<void>;
}) {
  const m = messages[language];
  const u = updateMessages[language];
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const installer = info.edition === 'windowsSetup' || info.edition === 'windowsMsi';
  return <Modal title={info.available ? u.availableTitle : u.currentTitle} close={pending ? () => undefined : close} closeLabel={m.close}>
    <div className="update-dialog">
      <dl className="update-versions">
        <dt>{u.currentVersion}</dt><dd>ManusTerm {info.current} <span className="settings-help">· {u.edition[info.edition]}</span></dd>
        <dt>{u.availableVersion}</dt><dd>{info.available ? `ManusTerm ${info.latest}` : u.latestInstalled}</dd>
      </dl>
      {info.available && info.notes.trim() && <section aria-label={u.notes}>
        <h3>{u.notes}</h3>
        <pre className="update-notes">{info.notes.trim()}</pre>
      </section>}
      {info.available && (info.installable
        ? <p className="settings-help">{u.restartWarning}{installer ? ' ' + u.installerNote : ''}</p>
        : <p className="settings-help">{u.notInstallable} <code className="update-link">{info.page}</code></p>)}
      <label className="preference-check"><input type="checkbox" checked={auto} onChange={event => setAuto(event.target.checked)} />
        {u.autoCheck}</label>
      {error !== undefined && <p className="form-error" role="alert">{errorMessage(error, language)}</p>}
    </div>
    <div className="dialog-actions">
      {info.available ? <>
        <button disabled={pending} onClick={close}>{u.later}</button>
        <button disabled={pending} onClick={skip}>{u.skip}</button>
        {info.installable && <button className="primary" disabled={pending} data-initial-focus="" onClick={() => {
          setPending(true); setError(undefined);
          install().catch(reason => { setError(reason); setPending(false); });
        }}>{pending ? u.installing : u.install}</button>}
      </> : <button className="primary" onClick={close} data-initial-focus="">{m.close}</button>}
    </div>
  </Modal>;
}
