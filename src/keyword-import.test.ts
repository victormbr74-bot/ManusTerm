import { expect, test } from 'vitest';
import { decodeKeywordList, parseKeywordList } from './keyword-import';

test('converts SecureCRT colors from BGR and retains regular expressions and list options', () => {
  const list = 'D:"Match Case"=00000001\r\nZ:"Keyword List V2"=00000003\r\n'
    + ' "UP",0000ff00,00000000\r\n "DOWN",000000ff,00000000\r\n ".*",00808080,00000001\r\n';
  expect(parseKeywordList(list)).toEqual({ skipped: 0, rules: [
    { text: 'UP', foreground: '#00ff00', caseSensitive: true, wholeWord: true, regex: false, regexLineMode: false },
    { text: 'DOWN', foreground: '#ff0000', caseSensitive: true, wholeWord: true, regex: false, regexLineMode: false },
    { text: '.*', foreground: '#808080', caseSensitive: true, wholeWord: false, regex: true, regexLineMode: false },
  ] });
  expect(() => parseKeywordList('not a keyword file')).toThrow();
});

test('detects an unflagged anchored pattern and honors line mode and ANSI encoding', () => {
  const header = 'D:"Regex Line Mode"=00000001\nZ:"Keyword List V2"=00000003\n';
  const parsed = parseKeywordList(header + ' "^\\w+[>#]",000000ff,00000000\n "rack-01",00ff0000,00000000\n ".*|set-as-regex",00808080,00000000');
  expect(parsed.rules.map(rule => [rule.regex, rule.regexLineMode])).toEqual([[true, true], [false, true], [false, true]]);
  expect(decodeKeywordList(Uint8Array.of(0x61, 0xe7, 0xe3, 0x6f))).toBe('ação');
});
