import { describe, expect, it } from 'vitest';
import { isSessionSkip, mergeButtonGroups, parseButtonBar, parseSession, toSendString } from './securecrt-import';
import { defaultButtons } from './preferences';

// Fictitious data in the ButtonBarV5.ini layout: INI escapes (\\r, \r\n) and SecureCRT send escapes (\r, \p).
const v5 = [
  'D:"Sort Alphabetically"=00000000',
  'S:"Button Bar List"="Lab","Default","Empty"',
  'Z:"Default"=00000002',
  ' SEND,ping -c 100 -s 1472 -q ,PING,,,0,10,',
  ' RUN,${VDS_USER_DATA_PATH}\\\\scripts\\\\shut.vbs,Shut,,,0,1,',
  'Z:"Lab"=00000003',
  ' SEND,dis ip int brief\\\\r\\r\\n\\\\p\\r\\ndis version\\\\r\\r\\n,Check,,,0,3,',
  ' SEND,telnet 192.0.2.10\\\\r\\r\\n\\\\p\\r\\noperator\\\\r\\r\\n\\\\p\\r\\nexample-secret\\\\r\\r\\n\\\\p,Router,,,0,9,',
  ' MENU,MENU_TAB_NEXT,Next,,,0,1,',
  'Z:"Empty"=00000000',
].join('\r\n');

// ButtonBarV3.ini allows short entries, unindented lines and a repeated group header.
const v3 = [
  'Z:"Default"=00000001',
  ' SEND,telnet ,TELNET,,,',
  'Z:"Lab"=00000000',
  'SEND,show clock\\\\r,Clock,,,0,9,',
  'Z:"Default"=0000000c',
].join('\n');

describe('SecureCRT button bar import', () => {
  it('reads groups in list order and converts send strings', () => {
    const result = parseButtonBar(v5);
    expect(result.groups.map(group => group.name)).toEqual(['Lab', 'Default', 'Empty']);
    const [lab] = result.groups;
    expect(lab.buttons[0]).toEqual({ label: 'Check', action: 'send', text: 'dis ip int brief\\r\\pdis version\\r' });
    expect(lab.buttons[1].text).toBe('telnet 192.0.2.10\\r\\poperator\\r\\pexample-secret\\r\\p');
    expect(result.skipped).toBe(2); // MENU and the script with an unresolved variable
    expect(result.variables).toEqual(['VDS_USER_DATA_PATH']);
  });

  it('resolves ${VDS_USER_DATA_PATH} for script buttons', () => {
    const result = parseButtonBar(v5, { VDS_USER_DATA_PATH: 'C:\\Data\\' });
    expect(result.groups[1].buttons[1]).toEqual({ label: 'Shut', action: 'vbs', text: 'C:\\Data\\scripts\\shut.vbs' });
    expect(result.variables).toEqual([]);
  });

  it('accepts the V3 layout and merges repeated groups', () => {
    const result = parseButtonBar(v3);
    expect(result.groups.map(group => [group.name, group.buttons.map(button => button.text)])).toEqual([
      ['Default', ['telnet ']], ['Lab', ['show clock\\r']],
    ]);
  });

  it('rejects unrelated files', () => {
    expect(() => parseButtonBar('hello')).toThrow();
  });

  it('keeps bare line breaks that are not preceded by an escape', () => {
    expect(toSendString('conf t\nexit\\r\r\n')).toBe('conf t\nexit\\r');
  });

  it('merges into groups with the same name without duplicating buttons', () => {
    const parsed = parseButtonBar(v5).groups;
    let next = 0;
    const id = () => `id-${next++}`;
    const first = mergeButtonGroups(parsed, defaultButtons(false), [], id);
    expect(first.groups.map(group => group.name)).toEqual(['Lab', 'Default']);
    expect(first.added).toBe(3);
    const second = mergeButtonGroups(parsed, first.buttons, first.groups, id);
    expect(second.added).toBe(0);
    expect(second.duplicates).toBe(3);
  });
});

describe('SecureCRT session import', () => {
  const ssh = [
    'S:"Username"=operator', 'S:"Password V2"=', 'D:"Is Session"=00000001', 'S:"Protocol Name"=SSH2',
    'S:"Hostname"=192.0.2.20', 'D:"[SSH2] Port"=00000016', 'S:"Emulation"=Xterm', 'D:"Enable Xterm-256color"=00000001',
    'D:"Scrollback"=0001f400', 'D:"Rows"=0000002a', 'D:"Cols"=0000004e', 'D:"User Button Bar"=00000002',
    'S:"User Button Bar Name"=Lab', 'Z:"Description"=00000000',
  ].join('\r\n');

  it('converts an SSH2 session with folder, terminal and button bar', () => {
    const result = parseSession(ssh, 'Config/Sessions/Core/Switches/192.0.2.20.ini');
    expect(result).toEqual({
      profile: { name: '192.0.2.20', folder: 'Core/Switches', protocol: 'ssh', username: 'operator',
        endpoint: { host: '192.0.2.20', port: 22 }, terminal: { term: 'xterm-256color', cols: 78, rows: 42, scrollback: 128000 } },
      buttonGroup: 'Lab',
    });
  });

  it('converts Telnet sessions and skips templates and unsupported protocols', () => {
    const telnet = parseSession('S:"Protocol Name"=Telnet\nS:"Hostname"=router.example\nD:"Port"=00000017\nS:"Emulation"=VT100', 'r1.ini');
    expect(!isSessionSkip(telnet) && telnet.profile).toMatchObject({ protocol: 'telnet', endpoint: { port: 23 }, terminal: { term: 'vt100' } });
    expect(parseSession(ssh, 'Sessions/Default.ini')).toMatchObject({ reason: 'template' });
    expect(parseSession(ssh, 'Sessions/__FolderData__.ini')).toMatchObject({ reason: 'template' });
    expect(parseSession('S:"Protocol Name"=Serial', 'com.ini')).toMatchObject({ reason: 'protocol' });
    expect(parseSession(ssh.replace('S:"Username"=operator', 'S:"Username"='), 'x.ini')).toMatchObject({ reason: 'username' });
  });
});
