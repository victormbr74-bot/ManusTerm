import { expect, test } from 'vitest';
import { highlightNeedsLine, highlightPatterns, promptPatterns, resolveHighlights, validHighlightRegex } from './terminal-highlights';

test('matches interface variants using the renderable UTF-16 offsets', () => {
  const rule = { id: 'interface', text: '\\b(?:Gigabit(?:Ethernet)?|Gi|Ge)[0-9]+(?:/[0-9]+)*(?:\\.[0-9]+)?',
    regex: true, foreground: '#0000ff', caseSensitive: false };
  const line = '😀 GigabitEthernet0/0/1 gi0/0.100 ge0/2 Eth0/1 UP';
  const [pattern] = highlightPatterns([rule]);
  expect([...pattern.matches(line)].map(({ start, end }) => line.slice(start, end)))
    .toEqual(['GigabitEthernet0/0/1', 'gi0/0.100', 'ge0/2']);
  expect(validHighlightRegex('[')).toBe(false);
  expect(highlightPatterns([{ ...rule, text: '[' }])).toHaveLength(0);
});

test('supports PCRE lookbehind and backreferences as well as INI token matching', () => {
  const rule = { id: 'interface', text: '(?<=PORT )(Gi[0-9]+)/\\1',
    regex: true, foreground: '#0000ff', caseSensitive: false };
  const text = '😀 PORT Gi0/Gi0 no Gi0/Gi3';
  const [line] = highlightPatterns([rule]);
  expect([...line.matches(text)].map(({ start, end }) => text.slice(start, end))).toEqual(['Gi0/Gi0']);
  const [token] = highlightPatterns([{ ...rule, text: '.*thernet', regexLineMode: false }]);
  const output = 'port GigabitEthernet0/1 active';
  expect([...token.matches(output)].map(({ start, end }) => output.slice(start, end))).toEqual(['GigabitEthernet']);
});

test('uses the full logical line for imported prompt expressions even in token mode', () => {
  const rule = { id: 'prompt', regex: true, regexLineMode: false, foreground: '#0000ff', caseSensitive: false };
  const matched = (text: string, value: string) => {
    const [pattern] = highlightPatterns([{ ...rule, text }]);
    return [...pattern.matches(value)].map(({ start, end }) => value.slice(start, end));
  };
  expect(matched('^User[ \\t]+Name:', 'User Name:  ')).toEqual(['User Name:']);
  expect(matched('^User[ \\t]+Name:', 'Log says User Name:')).toEqual([]);
  expect(matched('^\\w+\\]$', 'router-17] CORE1] ignored')).toEqual([]);
  expect(matched('^\\w+\\]$', 'CORE1]')).toEqual(['CORE1]']);
  expect(highlightNeedsLine('[^>#\\]]+')).toBe(false);
  expect(highlightNeedsLine('\\^example\\$')).toBe(false);
});

test('prompt presets highlight labels and hostnames including closing punctuation', () => {
  const rule = { id: 'prompt', regex: true, foreground: '#00ff66', caseSensitive: false };
  for (const [text, value, expected] of [
    [promptPatterns.user, 'USUÁRIO: example', 'USUÁRIO:'],
    [promptPatterns.user, 'User Name: ', 'User Name:'],
    [promptPatterns.password, 'Password for operator: ', 'Password for operator:'],
    [promptPatterns.password, ' Senha: ******', ' Senha:'],
    [promptPatterns.host, 'SW-01>display', 'SW-01>'],
    [promptPatterns.host, '[~SW-01-GigabitEthernet0/0/1]display', '[~SW-01-GigabitEthernet0/0/1]'],
    [promptPatterns.host, '<SW-01> display', '<SW-01>'],
    [promptPatterns.host, 'SW-01]', 'SW-01]'],
  ]) {
    const [pattern] = highlightPatterns([{ ...rule, text }]);
    expect([...pattern.matches(value)].map(({ start, end }) => value.slice(start, end))).toEqual([expected]);
  }
});

test('keeps regex keywords whole by default and resolves competing colors as one match', () => {
  const text = 'normal administrador no adm Access denied denied';
  const rules = [
    { id: 'short', text: 'no|adm|denied', foreground: '#ff0000', background: '#111111', caseSensitive: false, regex: true },
    { id: 'phrase', text: 'Access denied', foreground: '#00cc00', caseSensitive: false, regex: true },
    { id: 'duplicate', text: 'no', foreground: '#ffee11', caseSensitive: false, regex: true },
  ];
  const matches = resolveHighlights(text, highlightPatterns(rules));
  expect(matches.map(({ start, end, foreground, background }) => [text.slice(start, end), foreground, background])).toEqual([
    ['no', '#ff0000', '#111111'], ['adm', '#ff0000', '#111111'],
    ['Access denied', '#00cc00', undefined], ['denied', '#ff0000', '#111111'],
  ]);
  const [match] = resolveHighlights('normal', highlightPatterns([{ ...rules[0], regexSubstrings: true }]));
  expect(match).toMatchObject({ start: 0, end: 2 });
});
