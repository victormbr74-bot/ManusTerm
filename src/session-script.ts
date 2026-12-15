import type { TerminalActions } from './components/TerminalPane';
import { desktop } from './services/desktop';

function encode(text: string) {
  const result: string[] = [];
  for (let index = 0; index < text.length; index++) result.push(text.charCodeAt(index).toString(16).padStart(4, '0'));
  return result.join('');
}

function decode(text: string) {
  return text.replace(/[\da-f]{4}/gi, unit => String.fromCharCode(parseInt(unit, 16)));
}

export async function runSessionScript(id: number, terminal: TerminalActions, signal: AbortSignal, status: (value: string) => void) {
  let position = terminal.output.position;
  while (!signal.aborted) {
    const response = await desktop.pollSessionScript(id);
    if (!response.startsWith('MT\t')) continue;
    const [, action, encoded = ''] = response.split('\t');
    const value = decode(encoded);
    let reply = '';
    if (action === 'done') return;
    if (action === 'error') throw { scriptError: value };
    if (action === 'send') terminal.send([value]);
    else if (action === 'status') status(value);
    else if (action === 'clear') {
      position = terminal.output.position;
      terminal.clear();
    } else if (action === 'read') {
      const [seconds, ...choices] = value.split('\t');
      const timeout = Math.min(86400, Math.max(0, Number(seconds) || 0)) * 1000;
      const prompts = choices.map(decode);
      if (!prompts.length || prompts.some(prompt => !prompt)) throw 'scriptFailed';
      const result = await terminal.output.wait(position, prompts, timeout, signal);
      reply = result.index + '\t' + result.text;
      position = result.position;
    } else if (action === 'screen') {
      const [top, left, bottom, right] = value.split('\t').map(Number);
      reply = terminal.getScreen(top, left, bottom, right);
    } else if (action === 'row' || action === 'columns' || action === 'rows') {
      reply = String(terminal.screenSize()[action]);
    } else throw 'scriptFailed';
    if (!signal.aborted) await desktop.replySessionScript(id, encode(reply));
  }
}
