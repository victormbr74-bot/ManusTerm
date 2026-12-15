export type SendStep = string | number | { kind: 'start' } | { kind: 'wait'; prompt: string | RegExp; refuse?: RegExp };

const escapes: Record<string, string> = { '\\': '\\', r: '\r', n: '\n', t: '\t', b: '\b', e: '\x1b' };
const telnetCommand = /^[ \t]*telnet[ \t]+[\w.:%[\]-]+(?:[ \t]+\d+)?[ \t]*\r$/i;
const loginPrompt = /(?:^|[\r\n])[ \t]*(?:user(?:[ \t]*name)?|login|usu[aá]rio)[ \t]*:[ \t]*(?=$|[\r\n])/iu;
const passwordPrompt = /(?:^|[\r\n])[ \t]*(?:password|senha)[ \t]*:[ \t]*(?=$|[\r\n])/iu;

function withTelnetPrompts(steps: SendStep[]) {
  if (typeof steps[0] !== 'string' || !telnetCommand.test(steps[0])) return steps;
  const prompts = [loginPrompt, passwordPrompt];
  const guarded = [steps[0]] as SendStep[];
  let index = 1;
  for (const prompt of prompts) {
    const beforePause = index;
    while (typeof steps[index] === 'number') index++;
    const input = steps[index];
    if (index === beforePause || typeof input !== 'string' || !/^[^\r\n]+\r$/.test(input)) return steps;
    guarded.push(prompt === passwordPrompt ? { kind: 'wait', prompt, refuse: loginPrompt } : { kind: 'wait', prompt }, input);
    index++;
  }
  return [...guarded, ...steps.slice(index)];
}

export function parseSendString(source: string): SendStep[] {
  // Accept a login copied as one escape or value per line even if the editor omitted continuation slashes.
  if (/^[ \t]*telnet[ \t]/i.test(source)) {
    const lines = source.split(/\r\n?|\n/).map(line => line.replace(/(\\(?:r|p(?:\{\d{1,6}\})?))\\[ \t]*$/, '$1'));
    if (lines.length >= 5 && lines.length <= 6 && lines[0].endsWith('\\r') &&
      /^\\p(?:\{\d{1,6}\})?$/.test(lines[1]) && /^\\p(?:\{\d{1,6}\})?$/.test(lines[3]) &&
      lines[2].endsWith('\\r') && lines[4].endsWith('\\r') &&
      (lines.length === 5 || /^\\p(?:\{\d{1,6}\})?$/.test(lines[5]))) source = lines.join('');
  }
  const result: SendStep[] = [];
  let offset = 0;
  let text = '';
  for (const match of source.matchAll(/\\(?:\r?\n|w\{([^}\r\n]{1,120})\}|p\{(\d{1,6})\}|([0-3][0-7]{2})|([\\rntbep]))|(\r\n?|\n)/g)) {
    text += source.slice(offset, match.index);
    offset = match.index + match[0].length;
    const [, prompt, delay, octal, escape, newline] = match;
    if (prompt || delay || escape === 'p') {
      if (text) result.push(text);
      result.push(prompt ? { kind: 'wait', prompt } : delay ? Math.max(1, Math.min(Number(delay), 120000)) : 1000);
      text = '';
    } else if (octal) text += String.fromCharCode(parseInt(octal, 8));
    else if (escape) text += escapes[escape];
    else if (newline) text += '\r';
  }
  text += source.slice(offset);
  if (text) result.push(text);
  const steps = withTelnetPrompts(result);
  return steps.some(step => typeof step === 'object') ? [{ kind: 'start' }, ...steps] : steps;
}
