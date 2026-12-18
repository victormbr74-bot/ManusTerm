import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Regex, X } from 'lucide-react';
import { Terminal, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon, type ISearchOptions, type ISearchResultChangeEvent } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { DEFAULT_SCROLLBACK, desktop, type TerminalControl, type TerminalSettings } from '../services/desktop';
import type { Messages } from '../locales/messages';
import type { HighlightRule, KeepAlive, ServerBackspace, TerminalKeyboard } from '../preferences';
import { highlightTerminal } from './terminal-highlights';
import { parseSendString, type SendStep } from '../send-string';
import { captureTerminal, type TerminalSnapshot } from '../comparison/snapshot';
import { TerminalOutput } from '../terminal-output';
import { mappedKey, type KeyMap, type MappedAction } from '../keymap';
import { mascotSignal } from '../mascot';

type TerminalInput = SendStep | { kind: 'telnetErase' };

export type TerminalActions = {
  focus: () => void;
  search: () => void;
  selection: () => string;
  paste: (value: string) => void;
  send: (steps: SendStep[]) => void;
  transcript: () => string;
  snapshot: () => TerminalSnapshot;
  output: TerminalOutput;
  clear: () => void;
  screenSize: () => { row: number; columns: number; rows: number };
  getScreen: (top: number, left: number, bottom: number, right: number) => string;
};

function transcript(term: Terminal) {
  const buffer = term.buffer.active;
  const lines: string[] = [];
  for (let index = 0; index < buffer.length; index++) {
    const line = buffer.getLine(index);
    if (!line) continue;
    const value = line.translateToString(!buffer.getLine(index + 1)?.isWrapped);
    if (line.isWrapped && lines.length) lines[lines.length - 1] += value;
    else lines.push(value);
  }
  return lines.join('\n').trimEnd();
}

export function inputChunks(value: string) {
  const chunks: string[] = [];
  let offset = 0;
  while (offset < value.length) {
    let end = Math.min(offset + 4000, value.length);
    const last = value.charCodeAt(end - 1);
    if (end < value.length && last >= 0xd800 && last <= 0xdbff) end--;
    chunks.push(value.slice(offset, end));
    offset = end;
  }
  return chunks;
}

const searchDecorations: ISearchOptions['decorations'] = {
  matchBackground: '#58471c', matchOverviewRuler: '#8d6a29',
  activeMatchBorder: '#e8b94e', activeMatchColorOverviewRuler: '#e8b94e',
};

function vtSequence(model: Terminal, name: string) {
  const application = model.modes.applicationKeypadMode;
  const cursor: Record<string, string> = { UP: 'A', DOWN: 'B', RIGHT: 'C', LEFT: 'D' };
  const direction = cursor[name.slice('VT_CURSOR_'.length)];
  if (name.startsWith('VT_CURSOR_') && direction) return (model.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b[') + direction;
  if (name.startsWith('VT_KEYPAD_')) {
    const key = name.slice('VT_KEYPAD_'.length);
    if (/^\d$/.test(key)) return application ? '\x1bO' + String.fromCharCode(112 + Number(key)) : key;
    const punctuation: Record<string, [string, string]> = { ENTER: ['\r', 'M'], PERIOD: ['.', 'n'], COMMA: [',', 'l'], MINUS: ['-', 'm'] };
    const alternatives = punctuation[key];
    if (alternatives) return application ? '\x1bO' + alternatives[1] : alternatives[0];
  }
  if (/^VT_PF[1-4]$/.test(name)) return '\x1bO' + String.fromCharCode(79 + Number(name.at(-1)));
  if (/^VT_F(?:1[3-9]|20)$/.test(name)) return '\x1b[' + [25, 26, 28, 29, 31, 32, 33, 34][Number(name.slice(4)) - 13] + '~';
}

export function TerminalPane({ id, title, visible, focused, appearance, highlights, keyboard, serverBackspace, telnet, deferInitialResize, ssh, terminalSettings, m, keepAlive, scriptRunning, setActions, onActivate, onEnd, onControl, onError, onPaste, keyMap, onMappedAction, logging, onLogError }: {
  id: number; title: string; visible: boolean; focused: boolean; appearance: ITheme; highlights: HighlightRule[];
  keyboard: TerminalKeyboard; serverBackspace?: ServerBackspace; telnet: boolean;
  deferInitialResize: boolean; ssh: boolean; m: Messages;
  terminalSettings?: TerminalSettings;
  keepAlive?: KeepAlive;
  scriptRunning?: boolean;
  keyMap?: KeyMap;
  logging?: boolean;
  onMappedAction: (action: Extract<MappedAction, { kind: 'function' | 'script' }>) => void;
  onLogError: (id: number) => void;
  setActions: (id: number, actions?: TerminalActions) => void;
  onActivate: () => void; onEnd: (id: number, error?: string) => void;
  onControl: (id: number, control: TerminalControl) => void;
  onError: (error: unknown) => void; onPaste: (text: string, paste: (text: string) => void) => void;
}) {
  const shell = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const clearHighlights = useRef<() => void>(undefined);
  const searchAddon = useRef<SearchAddon | null>(null);
  const pulse = useRef<(config: KeepAlive) => void>(undefined);
  const keySettings = useRef({ keyboard, serverBackspace, telnet, keyMap });
  keySettings.current = { keyboard, serverBackspace, telnet, keyMap };
  const logEnabled = useRef(logging);
  logEnabled.current = logging;
  const callbacks = useRef({ setActions, onEnd, onControl, onError, onPaste, onMappedAction, onLogError });
  callbacks.current = { setActions, onEnd, onControl, onError, onPaste, onMappedAction, onLogError };
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [regex, setRegex] = useState(false);
  const [matched, setMatched] = useState(true);
  const [invalidRegex, setInvalidRegex] = useState(false);
  const [results, setResults] = useState<ISearchResultChangeEvent>();
  const { cols = 80, rows = 24, scrollback = DEFAULT_SCROLLBACK } = terminalSettings ?? {};

  useEffect(() => {
    const host = shell.current;
    if (!host) return;
    const model = new Terminal({
      fontFamily: 'Cascadia Mono, SFMono-Regular, Consolas, monospace', fontSize: 14,
      cols, rows, scrollback, cursorStyle: 'bar', cursorBlink: true, allowProposedApi: true,
      screenReaderMode: true,
    });
    const fit = new FitAddon();
    const search = new SearchAddon();
    terminal.current = model;
    searchAddon.current = search;
    model.loadAddon(fit);
    model.loadAddon(search);
    const resultsSubscription = search.onDidChangeResults(setResults);
    model.open(host);
    const clipboardGuard = model.parser.registerOscHandler(52, () => true);
    const linkGuard = model.parser.registerOscHandler(8, () => true);
    let backarrowSendsBS: boolean | undefined;
    const backarrowMode = (params: (number | number[])[], sendBS: boolean) => {
      if (params.includes(67)) backarrowSendsBS = sendBS;
      return false;
    };
    const keyModes = [
      model.parser.registerCsiHandler({ prefix: '?', final: 'h' }, params => backarrowMode(params, true)),
      model.parser.registerCsiHandler({ prefix: '?', final: 'l' }, params => backarrowMode(params, false)),
      model.parser.registerEscHandler({ final: 'c' }, () => { backarrowSendsBS = undefined; return false; }),
    ];
    model.attachCustomKeyEventHandler(event => {
      if (event.type !== 'keydown' || event.isComposing) return true;
      const mapped = mappedKey(keySettings.current.keyMap, event);
      if (mapped && !(event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'c' && !model.hasSelection())) {
        event.preventDefault();
        if (mapped.kind === 'send') { if (!event.repeat) enqueue(parseSendString(mapped.value)); }
        else if (mapped.kind === 'script') {
          if (!event.repeat && !ended && inputReady) callbacks.current.onMappedAction(mapped);
        } else {
          const name = mapped.name;
          if (name === 'SB_PAGE_UP' || name === 'SB_PAGE_DOWN') model.scrollPages(name === 'SB_PAGE_UP' ? -1 : 1);
          else if (name === 'SB_LINE_UP' || name === 'SB_LINE_DOWN') model.scrollLines(name === 'SB_LINE_UP' ? -1 : 1);
          else if (name === 'SB_BEGIN' || name === 'SB_HOME') model.scrollToTop();
          else if (name === 'SB_END') model.scrollToBottom();
          else if (name.startsWith('MENU_TAB_') && !event.repeat) callbacks.current.onMappedAction(mapped);
          else {
            const sequence = vtSequence(model, name);
            if (sequence) enqueue([sequence]);
          }
        }
        return false;
      }
      if (event.ctrlKey || event.altKey || event.metaKey) return true;
      const { keyboard, serverBackspace, telnet } = keySettings.current;
      let mode: 'standard' | Exclude<ServerBackspace, 'auto'> = 'standard';
      if (event.key === 'Backspace') {
        if (event.shiftKey && !ssh && !telnet) return true;
        const setting = serverBackspace ?? keyboard.backspace;
        const automatic = (backarrowSendsBS ?? telnet) ? 'bs' : 'standard';
        mode = setting === 'auto' ? automatic : setting;
        if (mode === 'telnet-erase' && !telnet) mode = 'del';
        if (event.shiftKey && (ssh || telnet)) mode = mode === 'bs' ? 'del' : 'bs';
      } else if (event.key === 'Delete' && !event.shiftKey) {
        mode = keyboard.delete;
      }
      if (mode === 'standard') return true;
      event.preventDefault();
      if (mode === 'telnet-erase') enqueue([{ kind: 'telnetErase' }]);
      else model.input(mode === 'bs' ? '\x08' : '\x7f', true);
      return false;
    });
    let disposed = false;
    let ended = false;
    let writing = false;
    let parsingOutput = false;
    let inputReady = !ssh;
    let resizeReady = !ssh && !deferInitialResize;
    let flushTimer: number | undefined;
    let queuedSize: { cols: number; rows: number } | undefined;
    const queue: TerminalInput[] = [];
    let queuedCost = 0;
    let lastInput = performance.now();
    const output = new TerminalOutput();
    const lifetime = new AbortController();
    let outputPosition = output.position;

    function scheduleFlush() {
      if (writing || flushTimer !== undefined) return;
      flushTimer = window.setTimeout(() => { flushTimer = undefined; void flush(); }, 8);
    }

    async function flush() {
      if (writing) return;
      writing = true;
      try {
        while (!disposed && !ended) {
          const nextPause = queue.findIndex(value => typeof value !== 'string');
          const batch = queue.splice(0, nextPause < 0 ? queue.length : nextPause).join('');
          queuedCost -= batch.length;
          for (const data of inputChunks(batch)) {
            if (ended || disposed) return;
            await desktop.write(id, data);
          }
          const change = resizeReady ? queuedSize : undefined;
          if (change) {
            queuedSize = undefined;
            await desktop.resize(id, change);
          }
          const step = queue[0];
          if (step !== undefined && typeof step !== 'string') {
            queue.shift();
            queuedCost--;
            if (typeof step === 'number') await new Promise(resolve => window.setTimeout(resolve, step));
            else if (step.kind === 'start') outputPosition = output.position;
            else if (step.kind === 'telnetErase') await desktop.telnetErase(id);
            else {
              const prompts = step.refuse ? [step.prompt, step.refuse] : [step.prompt];
              const match = await output.wait(outputPosition, prompts, 30000, lifetime.signal);
              if (!match.index) throw 'sendPromptTimeout';
              if (match.index === 2) throw 'telnetLoginRepeated';
              outputPosition = match.position;
            }
          } else if (!batch && !change) break;
        }
      } catch (error) {
        queue.length = 0;
        queuedCost = 0;
        if (!disposed && !ended && error !== 'sessionClosed') callbacks.current.onError(error);
      } finally { writing = false; }
    }

    function enqueue(steps: TerminalInput[]) {
      if (ended || disposed || !inputReady) return;
      const cost = steps.reduce<number>((sum, step) => sum + (typeof step === 'string' ? step.length : 1), 0);
      if (queuedCost + cost > 128000) {
        callbacks.current.onError('terminalBusy');
        return;
      }
      queue.push(...steps);
      queuedCost += cost;
      mascotSignal('activity');
      lastInput = performance.now();
      scheduleFlush();
    }
    pulse.current = config => {
      if (!writing && !queue.length && performance.now() - lastInput >= config.seconds * 1000 - 100) enqueue([config.character]);
    };
    const input = model.onData(value => {
      // Cursor and terminal-attribute replies can unblock a program whose prompt the macro is waiting for.
      if (parsingOutput && inputReady && /^\x1b\[(?:\??\d+;\d+R|[?>=]?[\d;]*[cn])$/.test(value)) {
        void desktop.write(id, value).catch(error => { if (!disposed && !ended) callbacks.current.onError(error); });
      } else enqueue([value]);
    });
    const resize = model.onResize(dimensions => { queuedSize = dimensions; scheduleFlush(); });
    const bell = model.onBell(() => mascotSignal('surprised'));
    const observer = new ResizeObserver(() => {
      if (host.clientWidth > 35 && host.clientHeight > 35) fit.fit();
    });
    observer.observe(host);
    const paste = (text: string) => { if (!ended && !disposed) { model.focus(); model.paste(text); } };
    const onPaste = (event: ClipboardEvent) => {
      if (!event.clipboardData) return;
      event.preventDefault();
      event.stopPropagation();
      callbacks.current.onPaste(event.clipboardData.getData('text/plain'), paste);
    };
    host.addEventListener('paste', onPaste, true);
    // Copy on select: xterm finishes a drag selection in its document-level mouseup handler, so read it from window,
    // which runs after it, and only for a press that started in this terminal.
    let selecting = false;
    const onMouseDown = (event: MouseEvent) => { if (event.button === 0) selecting = true; };
    const onMouseUp = (event: MouseEvent) => {
      if (!selecting || event.button !== 0) return;
      selecting = false;
      const text = keySettings.current.keyboard.copyOnSelect ? model.getSelection() : '';
      if (text && !disposed) void navigator.clipboard?.writeText(text).catch(() => undefined);
    };
    // Right-click paste: the capture listener runs before xterm's own context menu handling.
    const onContextMenu = (event: MouseEvent) => {
      if (!keySettings.current.keyboard.rightClickPaste) return;
      event.preventDefault();
      event.stopPropagation();
      if (ended || disposed) return;
      void Promise.resolve(navigator.clipboard?.readText()).then(text => {
        if (text && !ended && !disposed) callbacks.current.onPaste(text, paste);
      }).catch(() => { if (!disposed) callbacks.current.onError('clipboard'); });
    };
    host.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    host.addEventListener('contextmenu', onContextMenu, true);
    callbacks.current.setActions(id, {
      focus: () => model.focus(), search: () => { setSearching(true); requestAnimationFrame(() => searchField.current?.focus()); },
      selection: () => model.getSelection(), paste, send: enqueue, transcript: () => transcript(model), snapshot: () => captureTerminal(model),
      output,
      clear: () => { model.clear(); model.write('\x1b[2J\x1b[H'); },
      screenSize: () => ({ row: model.buffer.active.cursorY + 1, columns: model.cols, rows: model.rows }),
      getScreen: (top, left, bottom, right) => {
        const buffer = model.buffer.active;
        const lines: string[] = [];
        for (let row = Math.max(top, 1); row <= Math.min(bottom, model.rows); row++) {
          lines.push(buffer.getLine(buffer.baseY + row - 1)?.translateToString(false, Math.max(0, left - 1), Math.min(right, model.cols)) ?? '');
        }
        return lines.join('\r\n');
      },
    });

    async function drain() {
      try {
        while (!disposed) {
          const message = new Uint8Array(await desktop.read(id));
          if (disposed) return;
          if (message[0] === 3) continue;
          if (message[0] === 4) {
            const control = JSON.parse(new TextDecoder().decode(message.subarray(1))) as TerminalControl;
            if (control.kind === 'ready') {
              inputReady = true;
              resizeReady = true;
              scheduleFlush();
            }
            callbacks.current.onControl(id, control);
            continue;
          }
          if (message[0] !== 0) {
            ended = true;
            lifetime.abort();
            callbacks.current.onEnd(id, message[0] === 2 ? new TextDecoder().decode(message.subarray(1)) : undefined);
            return;
          }
          parsingOutput = true;
          mascotSignal('activity');
          await new Promise<void>(resolve => model.write(message.subarray(1), resolve));
          parsingOutput = false;
          const plainText = output.push(message.subarray(1));
          if (plainText && logEnabled.current) {
            try { await desktop.appendLog(id, plainText); }
            catch {
              logEnabled.current = false;
              if (!disposed) callbacks.current.onLogError(id);
            }
          }
          // ConPTY can ask for the cursor position before consuming resize requests.
          if (!ssh && !resizeReady) { resizeReady = true; scheduleFlush(); }
        }
      } catch (error) {
        if (!disposed) {
          ended = true;
          lifetime.abort();
          void desktop.close(id).catch(() => undefined);
          callbacks.current.onEnd(id, typeof error === 'string' ? error : 'terminalIo');
        }
      }
    }
    void drain();
    return () => {
      disposed = true;
      lifetime.abort();
      pulse.current = undefined;
      if (flushTimer !== undefined) window.clearTimeout(flushTimer);
      callbacks.current.setActions(id);
      host.removeEventListener('paste', onPaste, true);
      host.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      host.removeEventListener('contextmenu', onContextMenu, true);
      observer.disconnect();
      clearHighlights.current?.();
      clearHighlights.current = undefined;
      for (const mode of keyModes) mode.dispose();
      clipboardGuard.dispose(); linkGuard.dispose(); input.dispose(); resize.dispose(); bell.dispose(); resultsSubscription.dispose(); model.dispose();
      terminal.current = null;
      searchAddon.current = null;
    };
  }, [id, deferInitialResize, ssh, cols, rows, scrollback]);

  useEffect(() => {
    if (!keepAlive || scriptRunning) return;
    const started = performance.now();
    const interval = keepAlive.seconds * 1000;
    const timer = window.setInterval(() => {
      if (performance.now() - started >= interval - 100) pulse.current?.(keepAlive);
    }, Math.min(interval, 500));
    return () => window.clearInterval(timer);
  }, [keepAlive, scriptRunning]);

  useEffect(() => {
    if (terminal.current) terminal.current.options.theme = appearance;
  }, [appearance, id, deferInitialResize, ssh, cols, rows, scrollback]);

  useEffect(() => {
    const model = terminal.current;
    if (!model || !visible || !highlights.length) return;
    const clear = highlightTerminal(model, highlights);
    clearHighlights.current = clear;
    return () => {
      if (clearHighlights.current !== clear) return;
      clear();
      clearHighlights.current = undefined;
    };
  }, [visible, highlights, id, deferInitialResize, ssh, cols, rows, scrollback]);

  useEffect(() => { if (focused && visible) terminal.current?.focus(); }, [focused, visible]);

  function find(value: string, useRegex: boolean, backwards = false, incremental = false) {
    setInvalidRegex(false);
    if (!value) { searchAddon.current?.clearDecorations(); setMatched(true); setResults(undefined); return; }
    try {
      if (useRegex) new RegExp(value);
      const options = { regex: useRegex, incremental, decorations: searchDecorations };
      const result = backwards ? searchAddon.current?.findPrevious(value, options)
        : searchAddon.current?.findNext(value, options);
      setMatched(Boolean(result));
    } catch { setMatched(false); setInvalidRegex(true); searchAddon.current?.clearDecorations(); }
  }

  function closeSearch() { setSearching(false); setQuery(''); find('', regex); terminal.current?.focus(); }

  const resultStatus = !query ? '' : invalidRegex ? m.invalidRegex : !matched ? m.noSearchResults
    : results?.resultCount ? results.resultIndex >= 0 ? `${results.resultIndex + 1} / ${results.resultCount}` : `${results.resultCount} ${m.matches}` : '';

  return <section className="terminal-pane" hidden={!visible} aria-label={title} onPointerDown={onActivate} onFocus={onActivate}>
    {searching && <form className="terminal-search" onSubmit={event => { event.preventDefault(); find(query, regex); }}>
      <input ref={searchField} aria-label={m.search} placeholder={m.findPlaceholder} value={query} aria-invalid={!matched}
        onKeyDown={event => {
          if (event.key === 'Escape') { event.preventDefault(); closeSearch(); }
          if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); find(query, regex, true); }
        }}
        onChange={event => { setQuery(event.target.value); find(event.target.value, regex, false, true); }} />
      {resultStatus && <span className="search-results" role="status">{resultStatus}</span>}
      <button type="button" className="icon-button" aria-label={m.regex} aria-pressed={regex} onClick={() => { setRegex(!regex); find(query, !regex); }}><Regex size={16} /></button>
      <button type="button" className="icon-button" aria-label={m.previous} onClick={() => find(query, regex, true)}><ArrowUp size={16} /></button>
      <button className="icon-button" aria-label={m.next}><ArrowDown size={16} /></button>
      <button type="button" className="icon-button" aria-label={m.close} onClick={closeSearch}><X size={16} /></button>
    </form>}
    <div ref={shell} className="terminal-mount" />
  </section>;
}
