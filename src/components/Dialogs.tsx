import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Fingerprint, TriangleAlert, X } from 'lucide-react';
import { defaultSshTerminal, desktop, type Connection, type Profile, type Protocol, type SshAlgorithms,
  type SshPrompt, type TerminalSettings, type TerminalType } from '../services/desktop';
import type { Messages } from '../locales/messages';

function moveDialog(dialog: HTMLDialogElement, left: number, top: number) {
  const width = document.documentElement.clientWidth;
  const height = document.documentElement.clientHeight;
  dialog.style.left = Math.max(0, Math.min(left, width - dialog.offsetWidth)) + 'px';
  dialog.style.top = Math.max(0, Math.min(top, height - dialog.offsetHeight)) + 'px';
}

export function Modal({ title, close, closeLabel, children, movable }: {
  title: string; close: () => void; closeLabel: string; children: ReactNode; movable?: boolean;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const drag = useRef<{ id: number; x: number; y: number }>(undefined);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    (dialog?.querySelector<HTMLElement>('[data-initial-focus]') ?? heading.current)?.focus();
    return () => dialog?.close();
  }, []);
  useEffect(() => {
    if (!movable) return;
    const resize = () => {
      const dialog = ref.current;
      if (dialog?.style.left) {
        const bounds = dialog.getBoundingClientRect();
        moveDialog(dialog, bounds.left, bounds.top);
      }
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [movable]);
  return <dialog ref={ref} className={movable ? 'dialog movable-dialog' : 'dialog'} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); close(); }}>
    <div className="dialog-header" onPointerDown={event => {
      const dialog = ref.current;
      const target = event.target;
      if (!movable || !dialog || event.button !== 0 || drag.current || (target instanceof Element && target.closest('button'))) return;
      const bounds = dialog.getBoundingClientRect();
      drag.current = { id: event.pointerId, x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      dialog.style.margin = '0';
      dialog.style.right = 'auto';
      dialog.style.bottom = 'auto';
      moveDialog(dialog, bounds.left, bounds.top);
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    }} onPointerMove={event => {
      const pointer = drag.current;
      if (pointer?.id === event.pointerId && ref.current) moveDialog(ref.current, event.clientX - pointer.x, event.clientY - pointer.y);
    }} onLostPointerCapture={event => {
      if (drag.current?.id === event.pointerId) drag.current = undefined;
    }}>
      <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
      <button aria-label={closeLabel} className="icon-button" onClick={close}><X size={18} /></button>
    </div>
    {movable ? <div className="dialog-body">{children}</div> : children}
  </dialog>;
}

export function Confirm({ title, body, action, danger, close, accept, m }: {
  title: string; body: string; action: string; danger?: boolean; close: () => void; accept: () => void; m: Messages;
}) {
  return <Modal title={title} close={close} closeLabel={m.close}>
    <p className="dialog-copy">{body}</p>
    <div className="dialog-actions"><button onClick={close}>{m.cancel}</button>
      <button className={danger ? 'danger' : 'primary'} onClick={accept}>{action}</button></div>
  </Modal>;
}

type ConnectionForm = {
  initial?: Profile; editing: boolean; m: Messages; close: () => void; error: string; pending: boolean;
  connect: (request: Connection, title: string, terminal: TerminalSettings) => void;
  save: (profile: Profile) => void;
};

export function ConnectionDialog({ initial, editing, m, close, error, pending, connect, save }: ConnectionForm) {
  const [protocol, setProtocol] = useState<Protocol>(initial?.protocol ?? 'ssh');
  const [name, setName] = useState(initial?.name ?? '');
  const [folder, setFolder] = useState(initial?.folder ?? '');
  const [host, setHost] = useState(initial?.endpoint.host ?? '');
  const [port, setPort] = useState(initial?.endpoint.port.toString() ?? '22');
  const [username, setUsername] = useState(initial?.username ?? '');
  const [method, setMethod] = useState<'auto' | 'key'>('auto');
  const [secret, setSecret] = useState('');
  const [path, setPath] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const terminalDefaults = initial?.terminal ?? defaultSshTerminal;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const endpoint = { host: host.trim(), port: Number(port) };
    const user = username.trim();
    const data = new FormData(event.currentTarget);
    const terminal = protocol === 'ssh' ? {
      term: data.get('terminalType') as TerminalType,
      cols: Number(data.get('terminalColumns')),
      rows: Number(data.get('terminalRows')),
      scrollback: Number(data.get('terminalScrollback')),
    } : terminalDefaults;
    if (editing) {
      save({ id: initial?.id ?? null, name, folder, protocol, endpoint, username: protocol === 'ssh' ? user : '', terminal });
      return;
    }
    const request: Connection = protocol === 'telnet' ? { protocol, endpoint, acknowledged } : {
      protocol, endpoint, username: user, term: terminal.term,
      auth: method === 'auto' ? { method } : { method, path: path.trim(), passphrase: secret },
    };
    connect(request, initial?.name ?? endpoint.host, terminal);
  }

  return <Modal title={editing ? initial?.id ? m.edit : m.newSession : m.quick} close={close} closeLabel={m.close}>
    <form className="connection-form" onSubmit={submit}>
      <fieldset disabled={pending}>
        {editing && <div className="form-grid">
          <label>{m.name}<input required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>
          <label>{m.folder}<input maxLength={240} placeholder={m.folderHint} value={folder} onChange={e => setFolder(e.target.value)} /></label>
        </div>}
        <label>{m.protocol}<select value={protocol} onChange={e => {
          const selected = e.target.value as Protocol;
          setProtocol(selected); setPort(selected === 'ssh' ? '22' : '23'); setSecret(''); setAcknowledged(false);
        }}><option value="ssh">SSH2</option><option value="telnet">Telnet</option></select></label>
        <div className="form-grid endpoint-fields">
          <label>{m.host}<input required maxLength={253} value={host} spellCheck={false} placeholder="server.example.net" onChange={e => setHost(e.target.value)} /></label>
          <label>{m.port}<input type="number" min="1" max="65535" required value={port} onChange={e => setPort(e.target.value)} /></label>
        </div>
        {protocol === 'ssh' && <label>{m.user}<input required autoComplete="off" maxLength={128} value={username} onChange={e => setUsername(e.target.value)} /></label>}
        {!editing && protocol === 'ssh' && <>
          <label>{m.auth}<select value={method} onChange={e => { setMethod(e.target.value as typeof method); setSecret(''); }}>
            <option value="auto">{m.automaticAuth}</option><option value="key">{m.key}</option></select></label>
          {method === 'key' && <>
            <label>{m.keyPath}<input required autoComplete="off" spellCheck={false} value={path} onChange={e => setPath(e.target.value)} /></label>
            <label>{m.passphrase}<input type="password" autoComplete="off" maxLength={4096} value={secret} onChange={e => setSecret(e.target.value)} /></label>
          </>}
        </>}
        {!editing && protocol === 'telnet' && <div className="callout">
          <TriangleAlert size={17} /><div><p>{m.telnetWarning}</p><label className="checkbox">
            <input type="checkbox" required checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} />{m.allowTelnet}</label></div>
        </div>}
        {protocol === 'ssh' && <>
          <details className="profile-options" onInvalid={event => { event.currentTarget.open = true; }}>
            <summary>{m.emulation}</summary>
            <div className="profile-options-content">
              <label>{m.terminalType}<select name="terminalType" defaultValue={terminalDefaults.term}>
                <option value="xterm-256color">{m.xterm256}</option>
                <option value="xterm">{m.xtermAnsi}</option>
                <option value="vt100">{m.vt100}</option>
              </select></label>
              <div className="form-grid">
                <label>{m.terminalRows}<input name="terminalRows" type="number" min="2" max="500" required defaultValue={terminalDefaults.rows} /></label>
                <label>{m.terminalColumns}<input name="terminalColumns" type="number" min="2" max="1000" required defaultValue={terminalDefaults.cols} /></label>
              </div>
              <label>{m.terminalScrollback}<input name="terminalScrollback" type="number" min="0" max="50000" required defaultValue={terminalDefaults.scrollback} /></label>
              <p>{m.terminalResizeHelp}</p>
            </div>
          </details>
          <SshAlgorithmDetails m={m} />
        </>}
      </fieldset>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="dialog-actions"><button type="button" onClick={close}>{m.cancel}</button>
        <button type="submit" className="primary" disabled={pending}>{pending ? m.connecting : editing ? m.save : m.connect}</button></div>
    </form>
  </Modal>;
}

function SshAlgorithmDetails({ m }: { m: Messages }) {
  const [asked, setAsked] = useState(false);
  const [algorithms, setAlgorithms] = useState<SshAlgorithms>();
  const [failed, setFailed] = useState(false);
  const sections = algorithms && [
    [m.sshCiphers, algorithms.ciphers],
    [m.sshMacs, algorithms.macs],
    [m.sshHostKeys, algorithms.hostKeys],
    [m.sshKeyExchange, algorithms.keyExchange],
    [m.sshCompression, algorithms.compression],
  ] as const;

  return <details className="profile-options" onToggle={event => {
    if (!event.currentTarget.open || asked) return;
    setAsked(true);
    void desktop.sshAlgorithms().then(setAlgorithms).catch(() => setFailed(true));
  }}>
    <summary>{m.sshAdvanced}</summary>
    <div className="profile-options-content">
      {failed && <p role="alert">{m.sshAlgorithmsError}</p>}
      {!failed && !sections && <p role="status">{m.loading}</p>}
      {sections && <dl className="algorithm-list">
        {sections.map(([title, values]) => <div key={title}>
          <dt>{title}</dt><dd>{values.join(', ')}</dd>
        </div>)}
      </dl>}
    </div>
  </details>;
}

export function SshDialog({ request, target, m, close, respond, formatError }: {
  request: SshPrompt; target: string; m: Messages; close: () => void;
  respond: (answers: string[]) => Promise<void>; formatError: (error: unknown) => string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const trust = request.kind === 'trust';
  const legacy = request.kind === 'legacyCompatibility';
  const title = trust ? m.unknownHost : legacy ? m.legacySsh : m.sshAuthentication;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const answers = request.kind === 'challenge'
      ? request.prompts.map((_, index) => String(data.get(`answer-${index}`) ?? ''))
      : [];
    setPending(true);
    setError('');
    try { await respond(answers); }
    catch (failure) { setError(formatError(failure)); setPending(false); }
  }

  return <Modal title={title} close={close} closeLabel={m.close}>
    <form className="connection-form" autoComplete="off" onSubmit={event => void submit(event)}>
      {trust ? <div className="callout"><Fingerprint size={20} /><div>
        <strong>{target}</strong><code>{request.fingerprint}</code><p>{m.trustHelp}</p>
      </div></div> : legacy ? <div className="callout"><TriangleAlert size={20} /><div>
        <strong>{target}</strong><p>{m.legacySshHelp}</p>
      </div></div> : <fieldset disabled={pending}>
        <strong className="ssh-target">{target}</strong>
        {request.name && <p className="ssh-instructions">{request.name}</p>}
        {request.instructions && <p className="ssh-instructions">{request.instructions}</p>}
        {request.prompts.map((prompt, index) => <label key={index}>
          {request.password ? m.password : prompt.label || `${m.sshAnswer} ${index + 1}`}
          <input type={prompt.echo ? 'text' : 'password'} name={`answer-${index}`} data-initial-focus={index === 0 ? '' : undefined}
            autoComplete="off" spellCheck={false} maxLength={4096} />
        </label>)}
      </fieldset>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" onClick={close}>{m.cancel}</button>
        <button type="submit" className="primary" disabled={pending}>{trust ? m.trust : legacy ? m.allowLegacySsh : m.continueAuth}</button></div>
    </form>
  </Modal>;
}
