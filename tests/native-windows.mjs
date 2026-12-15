import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, copyFile, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';

const executable = process.argv[2];
const portable = process.argv[3] === '--portable';
const sshPort = process.env.MANUSTERM_TEST_SSH_PORT;
const sshTerm = process.env.MANUSTERM_TEST_SSH_TERM ?? 'xterm-256color';
const legacySsh = process.env.MANUSTERM_TEST_SSH_LEGACY === '1';
const keywordIni = process.env.MANUSTERM_TEST_KEYWORD_INI;
const testScripts = process.env.MANUSTERM_TEST_SCRIPTS === '1';
if (process.platform !== 'win32' || !executable) throw new Error('Usage on Windows: node tests/native-windows.mjs <desktop executable> [--portable]');
const probe = createServer();
await new Promise((ready, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', ready); });
const { port } = probe.address();
await new Promise(ready => probe.close(ready));
const debug = `http://127.0.0.1:${port}`;
const folder = await mkdtemp(join(tmpdir(), portable ? 'ManusTerm portatil ' : 'manusterm-native-'));
const program = portable ? join(folder, 'ManusTerm.exe') : resolve(executable);
if (portable) await copyFile(resolve(executable), program);
const environment = {
  ...process.env,
  MANUSTERM_SMOKE_DATA_DIR: folder,
  WEBVIEW2_USER_DATA_FOLDER: join(folder, 'webview'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-address=127.0.0.1 --remote-debugging-port=${port} --disable-renderer-backgrounding --disable-background-timer-throttling --disable-backgrounding-occluded-windows`,
};
if (portable) {
  delete environment.MANUSTERM_SMOKE_DATA_DIR;
  delete environment.WEBVIEW2_USER_DATA_FOLDER;
}
const app = spawn(program, [], {
  cwd: tmpdir(),
  windowsHide: true,
  stdio: 'ignore',
  env: environment,
});
let browser;
try {
  for (let attempts = 0; attempts < 80 && !browser; attempts++) {
    assert.equal(app.exitCode, null, 'ManusTerm exited during startup');
    try { browser = await chromium.connectOverCDP(debug, { timeout: 1000 }); }
    catch { await setTimeout(250); }
  }
  assert.ok(browser, 'Timed out waiting for WebView2');
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? await context.waitForEvent('page', { timeout: 30000 });
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(15000);
  await page.bringToFront();
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  await page.getByRole('button', { name: 'Abrir terminal' }).dispatchEvent('click', {}, { timeout: 20000 });
  await expect(page.getByRole('button', { name: 'PowerShell', exact: true })).toBeVisible({ timeout: 15000 });
  const terminal = page.locator('.terminal-pane:visible .xterm-helper-textarea').first();
  const rows = page.locator('.terminal-pane:visible .xterm-rows').first();
  await expect(rows).toContainText(/PS [^>]+>/, { timeout: 25000 });
  await terminal.focus();
  await page.keyboard.type('65*1001');
  await page.keyboard.press('Enter');
  await expect(rows).toContainText('65065', { timeout: 20000 });
  await page.getByRole('button', { name: 'Buscar no terminal', exact: true }).dispatchEvent('click');
  const search = page.getByRole('textbox', { name: 'Buscar no terminal' });
  await search.fill('65065');
  await expect(search).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('.search-results')).toHaveText('1 / 1');
  await search.fill('no-match-for-this-phrase');
  await expect(page.locator('.search-results')).toHaveText('Sem resultados');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Configurações', exact: true }).dispatchEvent('click');
  const settings = page.getByRole('dialog');
  await settings.getByLabel('Paleta do terminal').selectOption('floral');
  await expect(page.locator('.terminal-frame:visible')).toHaveCSS('background-color', 'rgb(250, 244, 228)');
  await settings.getByLabel('Cor do texto').fill('#b6ffcf');
  await settings.getByLabel('Cor do fundo').fill('#172124');
  await settings.getByRole('button', { name: 'Destaques', exact: true }).click();
  await settings.getByRole('button', { name: 'Adicionar destaque', exact: true }).click();
  await settings.getByLabel('Texto a destacar').fill('65065');
  await settings.getByLabel('Cor do texto').fill('#ff77bb');
  await settings.getByRole('button', { name: 'Botões e atalhos' }).click();
  await settings.getByRole('button', { name: 'Adicionar botão', exact: true }).click();
  await settings.getByLabel('Nome do botão').fill('Inserir exemplo');
  const continuation = '\\\n';
  await settings.getByLabel('String para enviar').fill([
    'Read-Host A\\r',
    '\\w{A:}',
    'valor-um\\r',
  ].join(continuation));
  const assign = settings.getByRole('button', { name: 'Definir atalho Buscar no terminal' });
  await assign.click();
  await assign.press('Control+Shift+Y');
  await expect(assign).toHaveText('Ctrl+Shift+Y');
  await page.keyboard.press('Escape');
  await expect(page.locator('.terminal-frame:visible')).toHaveCSS('background-color', 'rgb(23, 33, 36)');
  await expect.poll(() => rows.locator('span').evaluateAll(spans => spans
    .filter(span => getComputedStyle(span).color === 'rgb(255, 119, 187)').map(span => span.textContent).join('')))
    .toContain('65065');
  await page.getByRole('button', { name: 'Inserir exemplo' }).click();
  await expect(rows).toContainText(/valor-um.*valor-um/, { timeout: 45000 });
  console.log('Multiline Send String verified with an interactive PowerShell prompt.');
  await page.keyboard.press('Control+Shift+Y');
  await expect(search).toBeVisible();
  await page.keyboard.press('Escape');
  async function runAction(name) {
    await page.getByRole('button', { name: 'Ações', exact: true }).dispatchEvent('click');
    await page.locator('#menu-actions').getByRole('button', { name, exact: true }).dispatchEvent('click');
  }
  await runAction('Dividir em colunas');
  await expect(page.locator('.terminal-pane:visible')).toHaveCount(2, { timeout: 15000 });
  await runAction('Dividir em linhas');
  await expect(page.locator('.terminals')).toHaveClass(/\brows\b/);
  const secondRows = page.locator('.terminal-pane:visible .xterm-rows').last();
  await expect(secondRows).toContainText(/PS [^>]+>/, { timeout: 25000 });
  await page.locator('.terminal-pane:visible .xterm-helper-textarea').last().focus();
  await page.keyboard.type("Write-Host ('ANSI_'+'COLOR') -ForegroundColor DarkGreen");
  await page.keyboard.press('Enter');
  await expect(secondRows).toContainText('ANSI_COLOR', { timeout: 20000 });
  await runAction('Remover divisão');
  await expect(page.locator('.terminal-pane:visible')).toHaveCount(1);
  const windowMenu = page.getByRole('button', { name: 'Janela', exact: true });
  const windowOptions = page.locator('#menu-window');
  for (const [option, layout] of [['Mosaico vertical', 'columns'], ['Mosaico horizontal', 'rows'], ['Cascata', 'cascade']]) {
    await windowMenu.dispatchEvent('click');
    await windowOptions.getByRole('button', { name: option, exact: true }).dispatchEvent('click');
    await expect(page.locator('.terminals')).toHaveClass(new RegExp('\\b' + layout + '\\b'));
    await expect(page.locator('.terminal-panel-header:visible')).toHaveCount(2);
    await expect(secondRows).toContainText('ANSI_COLOR');
  }
  await windowMenu.dispatchEvent('click');
  await windowOptions.getByRole('button', { name: /^1 · / }).dispatchEvent('click');
  await expect(page.locator('.terminal-frame.is-active .xterm-rows')).toContainText('65065');
  await windowMenu.dispatchEvent('click');
  await windowOptions.getByRole('button', { name: 'Guias', exact: true }).dispatchEvent('click');
  await expect(page.locator('.terminal-pane:visible')).toHaveCount(1);
  console.log('Window menu tab, tile and cascade modes verified with both live terminal histories.');
  const comparisonPage = context.waitForEvent('page', { timeout: 20000 });
  await page.getByRole('button', { name: 'Comparar texto', exact: true }).dispatchEvent('click');
  const comparison = await comparisonPage;
  await expect(comparison.getByRole('heading', { name: 'Comparar texto' })).toBeVisible({ timeout: 20000 });
  await expect(comparison.getByRole('columnheader', { name: 'PowerShell' })).toHaveCount(2);
  await expect(comparison.locator('td:nth-child(1) code span').filter({ hasText: /^65065$/ }).last()).toHaveCSS('color', 'rgb(255, 119, 187)');
  await expect(comparison.locator('td:nth-child(2) code span').filter({ hasText: /^ANSI_COLOR$/ }).last()).toHaveCSS('color', 'rgb(36, 113, 56)');
  await expect(comparison.locator('.diff-scroll')).toHaveCSS('background-color', 'rgb(23, 33, 36)');
  await expect(comparison.locator('.diff-cell code').first()).toHaveCSS('color', 'rgb(182, 255, 207)');
  await comparison.getByRole('button', { name: 'Próxima diferença' }).dispatchEvent('click');
  await expect(comparison.locator('.diff-current')).toHaveCount(1);
  const close = page.getByRole('button', { name: 'Fechar aba PowerShell' });
  await close.first().dispatchEvent('click');
  await close.first().dispatchEvent('click');
  await expect(page.getByText('Nenhuma sessão ativa')).toBeVisible();
  await expect(comparison.locator('td:nth-child(2) code').filter({ hasText: /^ANSI_COLOR$/ }).last()).toBeVisible();
  console.log('Independent comparison window verified with hidden tabs, custom colors, ANSI colors and difference navigation.');

  await page.getByRole('button', { name: 'Novo perfil' }).dispatchEvent('click');
  const dialog = page.getByRole('dialog');
  const name = `Smoke local ${randomUUID()}`;
  const savedProfile = page.getByRole('button', { name: `${name} 127.0.0.1`, exact: true });
  await dialog.getByLabel('Nome do perfil').fill(name);
  await dialog.getByLabel('Pasta').fill('Validação/Loopback');
  await dialog.getByLabel('Endereço do servidor').fill('127.0.0.1');
  await dialog.getByLabel('Usuário').fill('fixture');
  if (sshPort) {
    await dialog.getByLabel('Porta', { exact: true }).fill(sshPort);
    await dialog.getByText('Emulação', { exact: true }).click();
    await expect(dialog.getByLabel('Linhas de histórico')).toHaveValue('500');
    await dialog.getByLabel('Tipo de terminal').selectOption(sshTerm);
    if (sshTerm === 'vt100') {
      await dialog.getByLabel('Colunas iniciais').fill('132');
      await dialog.getByLabel('Linhas iniciais').fill('30');
    }
    await dialog.getByLabel('Linhas de histórico').fill('650');
    await dialog.getByText('Emulação', { exact: true }).click();
    await dialog.getByText('Algoritmos SSH2', { exact: true }).click();
    const policy = dialog.locator('.algorithm-list');
    await expect(policy).toContainText('aes128-gcm@openssh.com');
    await expect(policy).toContainText('hmac-sha2-512-etm@openssh.com');
    await expect(policy).toContainText('rsa-sha2-256');
    await expect(policy).toContainText('rsa-sha2-512');
    await expect(policy).not.toContainText('ssh-rsa');
  }
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).dispatchEvent('click');
  await expect(savedProfile).toBeVisible({ timeout: 20000 });
  await page.reload();
  await expect(savedProfile).toBeVisible({ timeout: 20000 });
  const toolbar = page.getByRole('navigation', { name: 'Atalhos do terminal' });
  const sidebar = page.getByRole('navigation', { name: 'Navegação do espaço de trabalho' });
  await expect(toolbar.getByRole('button', { name: 'Inserir exemplo' })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Buscar no terminal' })).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+Y');
  await expect(page.locator('.app')).toHaveCSS('--terminal-background', '#172124');
  if (keywordIni) {
    await sidebar.getByRole('button', { name: 'Destaques', exact: true }).click();
    await dialog.locator('input[type=file]').setInputFiles(keywordIni);
    await expect(dialog.getByRole('status')).toContainText(/Regras importadas [1-9]\d*/);
    await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
    console.log('SecureCRT keyword INI verified in the native dialog.');
  }
  if (sshPort) {
    await page.getByRole('button', { name: `Editar perfil ${name}`, exact: true }).click();
    await dialog.getByText('Emulação', { exact: true }).click();
    await expect(dialog.getByLabel('Tipo de terminal')).toHaveValue(sshTerm);
    await expect(dialog.getByLabel('Linhas de histórico')).toHaveValue('650');
    await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await savedProfile.dispatchEvent('click');
    if (legacySsh) {
      const compatibility = page.getByRole('dialog', { name: 'Compatibilidade SSH' });
      await expect(compatibility).toContainText('HMAC-SHA1', { timeout: 15000 });
      await expect(compatibility.locator('input[type="password"]')).toHaveCount(0);
      await compatibility.getByRole('button', { name: 'Permitir nesta conexão' }).dispatchEvent('click');
    }
    const trust = page.getByRole('dialog', { name: 'Verificar identidade do servidor' });
    await expect(trust).toBeVisible({ timeout: 15000 });
    await trust.getByRole('button', { name: 'Confio neste fingerprint' }).dispatchEvent('click');
    const auth = page.getByRole('dialog', { name: 'Autenticação SSH' });
    const remoteOutput = page.locator('.terminal-pane:visible .xterm-rows');
    await expect(auth.getByLabel('Senha do servidor')).toBeVisible({ timeout: 15000 });
    await expect(remoteOutput).toContainText('AVISO DO SERVIDOR SSH DE TESTE');
    await auth.getByLabel('Senha do servidor').fill('password-fixture');
    await auth.getByRole('button', { name: 'Continuar' }).dispatchEvent('click');
    await expect(auth.getByLabel('Código OTP')).toHaveAttribute('type', 'password');
    await auth.getByLabel('Código OTP').fill('123456');
    await auth.getByRole('button', { name: 'Continuar' }).dispatchEvent('click');
    await expect(auth).toBeHidden();
    await expect(remoteOutput).toContainText('shell ssh do teste>');
    const size = sshTerm === 'vt100' ? '132x30' : '80x24';
    await expect(remoteOutput).toContainText(`PTY ${sshTerm} ${size}`);
    if (sshTerm === 'xterm-256color') {
      await expect(remoteOutput.locator('.xterm-fg-196')).toContainText('ANSI 256');
    }
    await expect(remoteOutput).not.toContainText('password-fixture');
    await page.getByRole('button', { name, exact: true }).click({ button: 'right' });
    await page.getByRole('button', { name: 'Clonar sessão em nova guia', exact: true }).click();
    await expect(page.getByRole('button', { name: `${name} · clone`, exact: true })).toBeVisible();
    await expect(remoteOutput).toContainText('shell ssh do teste>');
    await expect(page.getByRole('dialog', { name: 'Autenticação SSH' })).toHaveCount(0);
    await page.getByRole('button', { name: `Fechar aba ${name}`, exact: true }).dispatchEvent('click');
    await page.locator('.terminal-pane:visible .xterm-helper-textarea').focus();
    await page.keyboard.type('clone remains open');
    await expect(remoteOutput).toContainText('clone remains open');
    await page.getByRole('button', { name: `Fechar aba ${name} · clone`, exact: true }).dispatchEvent('click');
    console.log('Real SSH verified with banner, password, OTP and a cloned shell that survived closing the source tab.');
  }
  await page.getByRole('button', { name: `Excluir perfil ${name}`, exact: true }).dispatchEvent('click');
  await dialog.getByRole('button', { name: 'Excluir perfil' }).dispatchEvent('click');
  await expect(savedProfile).toHaveCount(0, { timeout: 20000 });
  if (testScripts) {
    for (const fixture of [
      { type: 'py', name: 'Teste Python', source: 'print("PY_CHECK", 17 * 19)\n', output: 'PY_CHECK 323' },
      { type: 'vbs', name: 'Teste VBScript', source: 'WScript.Echo "VBS_CHECK " & (19 * 23)\r\n', output: 'VBS_CHECK 437' },
    ]) {
      const path = join(folder, `script de teste.${fixture.type}`);
      await writeFile(path, fixture.source, 'utf8');
      await toolbar.getByRole('button', { name: 'Adicionar botão', exact: true }).click();
      const editor = page.getByRole('dialog', { name: 'Adicionar botão' });
      await editor.getByLabel('Nome do botão').fill(fixture.name);
      await editor.getByLabel('Ação do botão').selectOption(fixture.type);
      await editor.getByLabel('Caminho do script').fill(path);
      await editor.getByRole('button', { name: 'Salvar' }).click();
      await toolbar.getByRole('button', { name: fixture.name, exact: true }).click();
      await expect(page.locator('.terminal-pane:visible .xterm-rows')).toContainText(fixture.output, { timeout: 30000 });
      await page.getByRole('button', { name: `Fechar aba ${fixture.name}`, exact: true }).click();
    }
    await page.getByRole('button', { name: 'Abrir terminal' }).dispatchEvent('click');
    await expect(rows).toContainText(/PS [^>]+>/, { timeout: 25000 });
    const fixturePath = join(folder, 'script CRT de teste.vbs');
    await writeFile(fixturePath, [
      'Option Explicit',
      'Sub Main',
      '  Dim output',
      '  crt.Session.LogFileName = crt.ScriptFullName & ".log"',
      '  crt.Session.Log True',
      '  crt.Screen.Clear',
      '  crt.Screen.Send "121*121" & vbCr',
      '  If crt.Screen.WaitForStrings( _',
      '      "not expected", "14641", 10) <> 2 Then WScript.Quit 3',
      '  crt.Screen.Send "619*19" & vbCr',
      '  crt.Screen.WaitForStrings _',
      '      "11761", "not expected", 10',
      '  If crt.Screen.CurrentRow < 1 Then WScript.Quit 2',
      '  output = crt.Screen.Get(1, 1, crt.Screen.CurrentRow, crt.Screen.Columns)',
      '  If InStr(output, "11761") = 0 Then WScript.Quit 4',
      '  crt.Session.Log False',
      '  crt.Session.SetStatusText "VBS bridge fixture completed"',
      'End Sub',
    ].join('\r\n'), 'utf8');
    await runAction('Mapear tecla');
    const mapping = page.getByRole('dialog', { name: 'Mapear tecla' });
    const key = mapping.getByRole('button', { name: 'Combinação de teclas' });
    await key.click();
    await key.press('F7');
    await mapping.getByLabel('Ação do botão').selectOption('vbs');
    await mapping.getByLabel('Caminho do script').fill(fixturePath);
    await mapping.getByRole('button', { name: 'Salvar', exact: true }).click();
    await page.keyboard.press('F7');
    await expect(rows).toContainText('11761', { timeout: 45000 });
    await expect(page.getByText('VBS bridge fixture completed', { exact: true })).toBeVisible();
    await expect(page.locator('.tab')).toHaveCount(1);
    assert.match(await readFile(fixturePath + '.log', 'utf8'), /11761/);
    const pythonPath = join(folder, 'script CRT de teste.py');
    await writeFile(pythonPath, [
      '# $language = "Python3"',
      '# $interface = "1.0"',
      'crt.Screen.Send("123*27\\r")',
      'assert crt.Screen.WaitForStrings(["not expected", "3321"], 10) == 2',
      'assert "3321" in crt.Screen.Get(1, 1, crt.Screen.CurrentRow, crt.Screen.Columns)',
      'crt.Session.SetStatusText("Python bridge fixture completed")',
    ].join('\n'), 'utf8');
    await toolbar.getByRole('button', { name: 'Adicionar botão', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Adicionar botão' });
    await editor.getByLabel('Nome do botão').fill('Python na sessão');
    await editor.getByLabel('Ação do botão').selectOption('py');
    await editor.getByLabel('Caminho do script').fill(pythonPath);
    await editor.getByRole('button', { name: 'Salvar' }).click();
    await toolbar.getByRole('button', { name: 'Python na sessão', exact: true }).click();
    await expect(page.getByText('Python bridge fixture completed', { exact: true })).toBeVisible();
    await expect(page.locator('.tab')).toHaveCount(1);
    console.log('Local Python and VBScript buttons and both languages in the existing terminal passed.');

    const sockets = new Set();
    const input = [];
    const telnet = createServer(socket => {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
      socket.setEncoding('utf8');
      socket.write('TELNET_FIXTURE_READY\r\n');
      let pending = '';
      socket.on('data', value => {
        pending += value.replaceAll('\0', '');
        const lines = pending.split(/\r\n|\r|\n/);
        pending = lines.pop();
        for (const line of lines) {
          input.push(line);
          if (line === 'telnet fixture.invalid') {
            globalThis.setTimeout(() => socket.write('\r\nUsername: '), 1300);
          } else if (line === 'fixture-user') {
            globalThis.setTimeout(() => socket.write('\r\nPassword: '), 1300);
          } else if (line === 'fixture-value' && input.length === 3) {
            socket.write('\r\nTELNET_FIXTURE_OK\r\n');
          }
        }
      });
    });
    await new Promise((ready, reject) => { telnet.once('error', reject); telnet.listen(0, '127.0.0.1', ready); });
    try {
      await page.getByRole('button', { name: /^Conexão rápida/ }).dispatchEvent('click');
      const quick = page.getByRole('dialog', { name: 'Conexão rápida' });
      await quick.getByLabel('Protocolo').selectOption('telnet');
      await quick.getByLabel('Endereço do servidor').fill('127.0.0.1');
      await quick.getByLabel('Porta', { exact: true }).fill(String(telnet.address().port));
      await quick.getByRole('checkbox').check();
      await quick.getByRole('button', { name: 'Conectar', exact: true }).dispatchEvent('click');
      await expect(rows).toContainText('TELNET_FIXTURE_READY');
      await toolbar.getByRole('button', { name: 'Adicionar botão', exact: true }).click();
      await editor.getByLabel('Nome do botão').fill('Telnet de teste');
      await editor.getByLabel('String para enviar').fill([
        'telnet fixture.invalid\\r', '\\p', 'fixture-user\\r', '\\p', 'fixture-value\\r', '\\p',
      ].join('\n'));
      await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
      await toolbar.getByRole('button', { name: 'Telnet de teste', exact: true }).click();
      await expect(rows).toContainText('TELNET_FIXTURE_OK');
      assert.deepEqual(input, ['telnet fixture.invalid', 'fixture-user', 'fixture-value']);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise(ready => telnet.close(ready));
    }
    console.log('Multiline Telnet button verified without extra Enter characters.');
  }
  assert.deepEqual(failures, []);
  if (portable) {
    const data = join(folder, 'ManusTermData');
    await access(join(data, 'manusterm.sqlite'));
    assert.ok((await readdir(join(data, 'webview'))).length > 0);
    console.log('Portable database and WebView2 profile verified beside the executable.');
  }
  console.log('WebView2, PowerShell/ConPTY, IPC, search, split and SQLite passed.');
} finally {
  if (browser) await browser.close();
  app.kill();
}
