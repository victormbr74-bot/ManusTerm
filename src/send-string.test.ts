import { expect, test } from 'vitest';
import { parseSendString } from './send-string';

test('expands terminal escapes and preserves the order of pauses', () => {
  expect(parseSendString(String.raw`alpha\r\p\pbravo\tcharlie\n\e\b`))
    .toEqual(['alpha\r', 1000, 1000, 'bravo\tcharlie\n\x1b\b']);
});

test('preserves escaped backslashes and unknown escapes', () => {
  const slash = '\\';
  expect(parseSendString(String.raw`C:\\temp\xfoo` + slash)).toEqual([String.raw`C:\temp\xfoo` + slash]);
});

test.each(['\n', '\r\n'])('continues wrapped sequences with line ending %j', lineEnding => {
  const continuation = '\\' + lineEnding;
  const source = [String.raw`echo start\r`, String.raw`\p`, String.raw`first\r`, String.raw`\p`, String.raw`second\r`].join(continuation);
  expect(parseSendString(source)).toEqual(['echo start\r', 1000, 'first\r', 1000, 'second\r']);
});

test('converts physical line breaks to Enter and preserves escaped backslashes', () => {
  expect(parseSendString('first\nsecond\\\\\r\nthird')).toEqual(['first\rsecond\\\rthird']);
});

test('waits for output and handles custom delays and octal escapes', () => {
  expect(parseSendString(String.raw`request\r\w{Value:}\p{1500}\033[17~`))
    .toEqual([{ kind: 'start' }, 'request\r', { kind: 'wait', prompt: 'Value:' }, 1500, '\x1b[17~']);
});
test('recognizes the login gates of a legacy Telnet macro without changing ordinary macros', () => {
  const macro = ['telnet lab.example\\r', '\\p', 'sample-user\\r', '\\p', 'sample-value\\r', '\\p'].join('\\\n');
  const steps = parseSendString(macro);
  expect(steps).toEqual([
    { kind: 'start' }, 'telnet lab.example\r', { kind: 'wait', prompt: expect.any(RegExp) }, 'sample-user\r',
    { kind: 'wait', prompt: expect.any(RegExp), refuse: expect.any(RegExp) }, 'sample-value\r', 1000,
  ]);
  const user = steps[2];
  const secret = steps[4];
  expect(typeof user === 'object' && user.kind === 'wait' && String('User Name: ').match(user.prompt)).toBeTruthy();
  expect(typeof secret === 'object' && secret.kind === 'wait' && String('Banner says change your Password: soon').match(secret.prompt)).toBeNull();
  expect(typeof secret === 'object' && secret.kind === 'wait' && secret.refuse?.test('\r\nUsername: ')).toBe(true);
  expect(parseSendString('show\\r\\psector\\r\\pvalue\\r')).toEqual(['show\r', 1000, 'sector\r', 1000, 'value\r']);
});

test.each(['\n', '\\ \t\r\n'])('does not add Enter between the Telnet login rows with separator %j', separator => {
  const macro = ['telnet lab.example\\r', '\\p', 'sample-user\\r', '\\p', 'sample-value\\r', '\\p'].join(separator);
  expect(parseSendString(macro).filter(step => typeof step === 'string'))
    .toEqual(['telnet lab.example\r', 'sample-user\r', 'sample-value\r']);
});
