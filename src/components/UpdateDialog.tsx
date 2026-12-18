import { useState } from 'react';
import { Modal } from './Dialogs';
import { errorMessage, messages, type Language } from '../locales/messages';
import { DEVELOPER, updateMessages } from '../locales/updates';
import type { UpdateInfo } from '../services/desktop';

export type UpdateTiming = 'now' | 'exit';

/**
 * The version window: the installed version, the one available on GitHub, who develops ManusTerm and, when there is
 * news, the choice between updating now and installing when the app closes. It also opens when GitHub could not
 * be reached, showing the error and a retry button.
 */
export function UpdateDialog({ language, current, info, error, staged, sessions, auto, setAuto, close, retry, skip, install }: {
  language: Language; current: string; info?: UpdateInfo; error?: unknown; staged?: string; sessions: boolean;
  auto: boolean; setAuto: (auto: boolean) => void;
  close: () => void; retry: () => void; skip: () => void; install: (when: UpdateTiming) => Promise<void>;
}) {
  const m = messages[language];
  const u = updateMessages[language];
  const [pending, setPending] = useState<UpdateTiming>();
  const [failure, setFailure] = useState<unknown>();
  const available = info?.available === true;
  const ready = available && staged === info.latest;
  const installer = info?.edition === 'windowsSetup' || info?.edition === 'windowsMsi';
  const start = (when: UpdateTiming) => {
    setPending(when); setFailure(undefined);
    install(when).catch(reason => { setFailure(reason); setPending(undefined); });
  };
  return <Modal title={available ? u.availableTitle : error !== undefined ? u.versionTitle : u.currentTitle}
    close={pending ? () => undefined : close} closeLabel={m.close}>
    <div className="update-dialog">
      <dl className="update-versions">
        <dt>{u.currentVersion}</dt>
        <dd>ManusTerm {info?.current ?? current}{info && <span className="settings-help"> · {u.edition[info.edition]}</span>}</dd>
        <dt>{u.availableVersion}</dt>
        <dd>{available ? `ManusTerm ${info.latest}` : info ? u.latestInstalled : u.unknownVersion}</dd>
        <dt>{u.developer}</dt><dd>{DEVELOPER}</dd>
      </dl>
      {error !== undefined && <p className="form-error" role="alert">{errorMessage(error, language)}</p>}
      {available && info.notes.trim() && <section aria-label={u.notes}>
        <h3>{u.notes}</h3>
        <pre className="update-notes">{info.notes.trim()}</pre>
      </section>}
      {available && (ready
        ? <p className="settings-help update-ready">{u.stagedNote(info.latest)}</p>
        : info.installable
          ? <p className="settings-help">{sessions ? u.sessionsNote : u.verifyNote}{installer ? ' ' + u.installerNote : ''}</p>
          : <p className="settings-help">{u.notInstallable} <code className="update-link">{info.page}</code></p>)}
      <label className="preference-check"><input type="checkbox" checked={auto} onChange={event => setAuto(event.target.checked)} />
        {u.autoCheck}</label>
      {failure !== undefined && <p className="form-error" role="alert">{errorMessage(failure, language)}</p>}
    </div>
    <div className="dialog-actions update-actions">
      {error !== undefined && <button onClick={retry}>{u.retry}</button>}
      {available && !ready ? <>
        <button disabled={!!pending} onClick={close}>{u.later}</button>
        <button disabled={!!pending} onClick={skip}>{u.skip}</button>
        {info.installable && <>
          <button className={sessions ? 'primary' : undefined} disabled={!!pending} data-initial-focus={sessions ? '' : undefined}
            onClick={() => start('exit')}>{pending === 'exit' ? u.installing : u.installOnExit}</button>
          <button className={sessions ? undefined : 'primary'} disabled={!!pending} data-initial-focus={sessions ? undefined : ''}
            onClick={() => start('now')}>{pending === 'now' ? u.installing : u.installNow}</button>
        </>}
      </> : <button className="primary" onClick={close} data-initial-focus="">{m.close}</button>}
    </div>
  </Modal>;
}
