import { expect, test } from '@playwright/test';

test('identifies the browser preview and persists accessible appearance settings', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Nenhum terminal aberto' })).toBeVisible();
  await expect(page.locator('.app')).toHaveCSS('--terminal-background', '#000000');
  await page.getByRole('button', { name: 'Abrir terminal' }).click();
  await expect(page.getByRole('alert')).toContainText('Abra o aplicativo desktop');
  await page.getByRole('button', { name: 'Configurações' }).click();
  const settings = page.getByRole('dialog');
  await settings.getByLabel('Idioma').selectOption('en');
  await settings.getByLabel('Appearance').selectOption('light');
  await settings.getByLabel('Text color').fill('#8dffc7');
  await settings.getByLabel('Background color').fill('#162022');
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No terminal open' })).toBeVisible();
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('.app')).toHaveCSS('--terminal-background', '#162022');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(settings.getByLabel('Text color')).toHaveValue('#8dffc7');
  await settings.getByRole('button', { name: 'Reset theme colors' }).click();
  await expect(settings.getByLabel('Background color')).toHaveValue('#ffffff');
});

test('loads and saves macOS portable preferences through the desktop store', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { __MANUSTERM_PORTABLE_PREFS__: true });
    const read = () => JSON.parse(localStorage.getItem('fixture-portable') ?? '{"manusterm.theme":"light"}');
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string, args: { key: string; value: string | null }) {
        if (command === 'portable_preferences_read') return Promise.resolve(read());
        if (command === 'portable_preferences_write') {
          const updated = read();
          if (args.value === null) delete updated[args.key];
          else updated[args.key] = args.value;
          localStorage.setItem('fixture-portable', JSON.stringify(updated));
        }
        return Promise.resolve([]);
      },
    } });
  });
  await page.goto('/');
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByText('ManusTerm 0.1.13', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Aparência').selectOption('dark');
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem('fixture-portable') ?? '{}')['manusterm.theme'])).toBe('dark');
  expect(await page.evaluate(() => localStorage.getItem('manusterm.theme'))).toBeNull();
  await page.reload();
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'dark');
});

test('uses the side navigation, top menus and bottom shortcuts', async ({ page }) => {
  await page.goto('/');
  const sessions = page.getByRole('complementary', { name: 'Sessões' });
  const navigation = page.getByRole('navigation', { name: 'Navegação do espaço de trabalho' });
  await expect(sessions).toBeVisible();
  await navigation.getByRole('button', { name: 'Sessões', exact: true }).click();
  await expect(sessions).toBeHidden();
  const view = page.getByRole('navigation', { name: 'Menu principal' }).getByRole('button', { name: 'Exibir' });
  await view.click();
  await page.getByRole('button', { name: 'Mostrar painel de sessões' }).click();
  await expect(sessions).toBeVisible();
  await view.click();
  await page.getByRole('button', { name: 'Tema claro' }).click();
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'light');
  await view.click();
  await page.keyboard.press('Escape');
  await expect(view).toHaveAttribute('aria-expanded', 'false');
  await expect(navigation.getByRole('button', { name: 'Buscar no terminal' })).toBeDisabled();
});

test('edits toolbar buttons through the context menu and preserves live sessions', async ({ page }) => {
  await page.addInitScript(() => {
    let next = 0;
    const ready = new Set<number>();
    const encoder = new TextEncoder();
    const calls: { command: string; id?: number; data?: string }[] = [];
    Object.assign(window, { toolbarCalls: calls });
    localStorage.setItem('manusterm.buttons', JSON.stringify([{
      kind: 'text', id: 'test-button', label: 'Consultar', visible: true, action: 'send',
      text: 'linha antiga', shortcut: 'F6', color: '#52abfa', group: 'general',
    }]));
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string, { id, data }: { id?: number; data?: string } = {}) {
        if (command === 'profiles_list') return Promise.resolve([]);
        if (command === 'terminal_start') return Promise.resolve({ kind: 'opened', id: ++next });
        if (command === 'terminal_read' && id !== undefined) {
          if (ready.has(id)) return new Promise(() => {});
          ready.add(id);
          return Promise.resolve(new Uint8Array([0, ...encoder.encode('Histórico ' + id + '\r\n')]).buffer);
        }
        if (command === 'terminal_write' || command === 'terminal_close') calls.push({ command, id, data });
        return Promise.resolve();
      },
    } });
  });
  await page.goto('/');
  const toolbar = page.getByRole('navigation', { name: 'Atalhos do terminal' });
  const menu = page.getByRole('group', { name: 'Ações do botão' });
  const original = toolbar.getByRole('button', { name: 'Consultar' });
  await expect(original).toBeDisabled();
  await original.click({ button: 'right', force: true });
  await expect(menu.getByRole('button', { name: 'Editar botão' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(original).toBeFocused();

  await page.getByRole('button', { name: 'Abrir terminal' }).click();
  await page.locator('.new-tab').click();
  const rows = page.locator('.terminal-pane:visible .xterm-rows');
  await expect(rows).toContainText('Histórico 2');
  await original.click({ button: 'right' });
  await menu.getByRole('button', { name: 'Editar botão' }).click();
  const editor = page.getByRole('dialog', { name: 'Editar botão' });
  await expect(editor.getByLabel('Nome do botão')).toHaveValue('Consultar');
  await expect(editor.getByLabel('Ação do botão')).toHaveValue('send');
  await expect(editor.getByLabel('String para enviar')).toHaveValue('linha antiga');
  await expect(editor.getByLabel('Cor do ícone')).toHaveValue('#52abfa');
  const shortcut = editor.getByRole('button', { name: 'Combinação de teclas' });
  await expect(shortcut).toHaveText('F6');
  await shortcut.click();
  await shortcut.press('F6');
  await editor.getByLabel('Nome do botão').fill('Consulta editada');
  await editor.getByLabel('String para enviar').fill('linha nova');
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect(rows).toContainText('Histórico 2');
  await page.keyboard.press('F6');

  const edited = toolbar.getByRole('button', { name: 'Consulta editada' });
  await edited.click({ button: 'right' });
  await menu.getByRole('button', { name: 'Adicionar botão' }).click();
  const create = page.getByRole('dialog', { name: 'Adicionar botão' });
  await expect(create.getByLabel('Nome do botão')).toBeEmpty();
  await create.getByLabel('Nome do botão').fill('Novo comando');
  await create.getByLabel('String para enviar').fill('texto do novo botão');
  await create.getByRole('button', { name: 'Salvar' }).click();
  await expect(toolbar.locator('.custom-command').first()).toHaveAccessibleName('Novo comando');

  await edited.click({ button: 'right' });
  await menu.getByRole('button', { name: 'Excluir botão' }).click();
  const confirm = page.getByRole('dialog', { name: 'Excluir botão' });
  await confirm.getByRole('button', { name: 'Cancelar' }).click();
  await expect(edited).toBeVisible();
  await edited.click({ button: 'right' });
  await menu.getByRole('button', { name: 'Excluir botão' }).click();
  await confirm.getByRole('button', { name: 'Excluir botão' }).click();
  await expect(edited).toHaveCount(0);
  await expect(page.locator('.tab')).toHaveCount(2);
  await expect(rows).toContainText('Histórico 2');
  await page.locator('.tab-main').first().click();
  await expect(rows).toContainText('Histórico 1');
  const writes = () => page.evaluate(() => (window as Window & { toolbarCalls: unknown[] }).toolbarCalls);
  await expect.poll(writes).toEqual([{ command: 'terminal_write', id: 2, data: 'linha nova' }]);
});

test('uses a serial console, imported keys, a saved command, logs and a comparison file', async ({ page, context }) => {
  await context.addInitScript(() => {
    const captured = { writes: [] as string[], logs: [] as string[], uart: null as unknown };
    Object.assign(window, { workspaceFixture: captured });
    const encoder = new TextEncoder();
    let initial = true;
    let emit: ((value: ArrayBuffer) => void) | undefined;
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string, args: { request?: unknown; data?: string; text?: string; snapshot?: string } = {}) {
        switch (command) {
          case 'profiles_list': return Promise.resolve([]);
          case 'serial_ports': return Promise.resolve(['COM8']);
          case 'terminal_start': captured.uart = args.request; return Promise.resolve({ kind: 'opened', id: 1 });
          case 'terminal_read':
            if (initial) {
              initial = false;
              return Promise.resolve(new Uint8Array([0, ...encoder.encode('switch>show\r\nUP\r\nswitch>')]).buffer);
            }
            return new Promise<ArrayBuffer>(resolve => { emit = resolve; });
          case 'terminal_write':
            captured.writes.push(args.data ?? '');
            emit?.(new Uint8Array([0, ...encoder.encode('\r\n\x1b[32mRESULTADO\x1b[0m\r\n')]).buffer);
            return Promise.resolve();
          case 'terminal_log_start': return Promise.resolve(true);
          case 'terminal_log_append': captured.logs.push(args.text ?? ''); return Promise.resolve();
          case 'comparison_open': localStorage.setItem('comparisonFixture', args.snapshot ?? ''); return Promise.resolve();
          case 'comparison_read': return Promise.resolve(encoder.encode(localStorage.getItem('comparisonFixture') ?? '').buffer);
          default: return Promise.resolve();
        }
      },
    } });
  });
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Menu principal' });
  const select = async (category: string, item: string) => {
    await menu.getByRole('button', { name: category, exact: true }).click();
    await menu.getByRole('button', { name: item, exact: true }).click();
  };
  await select('Terminal', 'Console serial');
  const serial = page.getByRole('dialog', { name: 'Console serial' });
  await expect(serial.locator('datalist option')).toHaveAttribute('value', 'COM8');
  await serial.getByLabel('Porta serial').fill('COM8');
  await serial.getByLabel('Velocidade (baud)').fill('115200');
  await serial.getByLabel('Paridade').selectOption('even');
  await serial.getByRole('button', { name: 'Conectar', exact: true }).click();
  const rows = page.locator('.xterm-rows');
  await expect(rows).toContainText('switch>');
  const fixture = () => page.evaluate(() => (window as Window & { workspaceFixture: {
    uart: unknown; writes: string[]; logs: string[];
  } }).workspaceFixture);
  expect((await fixture()).uart).toMatchObject({ protocol: 'serial', settings: { port: 'COM8', baud: 115200, parity: 'even' } });

  await select('Terminal', 'Teclado do terminal');
  const settings = page.getByRole('dialog', { name: 'Configurações' });
  await settings.getByLabel('Importar mapa .key').setInputFiles({
    name: 'fixture.key', mimeType: 'text/plain', buffer: Buffer.from('Version = 1\r\nN VK_F6 "teste\\r"\r\n'),
  });
  await expect(settings.getByText(/1 mapeamentos compatíveis/)).toBeVisible();
  await settings.getByRole('button', { name: 'Ativar mapa' }).click();
  await settings.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.locator('.xterm-helper-textarea').focus();
  await page.keyboard.press('F6');
  await expect.poll(async () => (await fixture()).writes).toContain('teste\r');

  await select('Arquivo', 'Iniciar log da sessão');
  await page.getByRole('dialog', { name: 'Iniciar log da sessão' })
    .getByRole('button', { name: 'Iniciar log da sessão' }).click();
  await expect(page.getByText('Log ativo')).toBeVisible();
  await select('Scripts', 'Biblioteca de scripts e comandos');
  const library = page.getByRole('dialog', { name: 'Biblioteca de scripts e comandos' });
  await library.getByRole('button', { name: 'Novo item' }).click();
  await library.getByLabel('Nome', { exact: true }).fill('Consultar estado');
  await library.getByLabel('String para enviar').fill('status\\r');
  await library.getByRole('button', { name: 'Salvar' }).click();
  await library.getByRole('button', { name: 'Executar' }).click();
  await expect.poll(async () => (await fixture()).writes).toContain('status\r');
  await expect.poll(async () => (await fixture()).logs.join('')).toBe('\r\nRESULTADO\r\n');
  await select('Arquivo', 'Parar log da sessão');
  await expect(page.getByText('Log ativo')).toHaveCount(0);

  await select('Editar', 'Comparar texto');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('comparisonFixture') ?? '{}').left?.title)).toBe('COM8');
  const comparison = await context.newPage();
  await comparison.goto('/?comparison');
  await comparison.getByLabel('Cole o texto para comparar').fill('DOWN');
  await comparison.getByRole('button', { name: 'Comparar texto', exact: true }).click();
  await expect(comparison.getByRole('columnheader', { name: 'Texto colado' })).toBeVisible();
  await expect(comparison.locator('.diff-table')).toContainText('DOWN');
  await comparison.getByRole('button', { name: 'Texto ou arquivo' }).click();
  await comparison.locator('input[type=file]').setInputFiles({
    name: 'equipamento.log', mimeType: 'text/plain', buffer: Buffer.from('Porta alterada\r\n'),
  });
  await expect(comparison.getByRole('columnheader', { name: 'equipamento.log' })).toBeVisible();
  await expect(comparison.locator('.diff-table')).toContainText('Porta alterada');
  await expect(rows).toContainText('RESULTADO');
});

test('arranges and restores open sessions through the Window menu', async ({ page }) => {
  await page.addInitScript(() => {
    let next = 0;
    const sent = new Set<number>();
    const encoder = new TextEncoder();
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string, { id }: { id?: number } = {}) {
        if (command === 'profiles_list') return Promise.resolve([]);
        if (command === 'terminal_start') return Promise.resolve({ kind: 'opened', id: ++next });
        if (command === 'terminal_read' && id !== undefined) {
          if (sent.has(id)) return new Promise(() => {});
          sent.add(id);
          return Promise.resolve(new Uint8Array([0, ...encoder.encode('Saída da sessão ' + id + '\r\n')]).buffer);
        }
        return Promise.resolve();
      },
    } });
  });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Janela', exact: true });
  const dropdown = page.locator('#menu-window');
  const frames = page.locator('.terminal-frame:visible');
  const panel = (id: number) => page.locator('[data-pane-id="' + id + '"]');
  const choice = (label: string) => dropdown.getByRole('button', { name: label, exact: true });
  const entry = (number: number) => dropdown.getByRole('button', { name: new RegExp('^' + number + ' · ') });

  async function layout(label: string) {
    await menu.click();
    await choice(label).click();
  }

  await page.getByRole('button', { name: 'Abrir terminal' }).click();
  await expect(panel(1).locator('.xterm-rows')).toContainText('Saída da sessão 1');
  await page.locator('.new-tab').click();
  await expect(panel(2).locator('.xterm-rows')).toContainText('Saída da sessão 2');
  await layout('Mosaico vertical');
  await expect(frames).toHaveCount(2);
  await page.locator('.new-tab').click();
  await expect(frames).toHaveCount(3);
  await expect(panel(3).locator('.xterm-rows')).toContainText('Saída da sessão 3');
  const first = (await panel(1).boundingBox())!;
  const second = (await panel(2).boundingBox())!;
  expect(second.x).toBeGreaterThan(first.x);
  expect(second.y).toBe(first.y);

  await layout('Mosaico horizontal');
  const upper = (await panel(1).boundingBox())!;
  const lower = (await panel(2).boundingBox())!;
  expect(lower.x).toBe(upper.x);
  expect(lower.y).toBeGreaterThan(upper.y);

  await layout('Cascata');
  const back = (await panel(1).boundingBox())!;
  const front = (await panel(2).boundingBox())!;
  expect(front.x).toBeGreaterThan(back.x);
  expect(front.y).toBeGreaterThan(back.y);
  expect(front.x).toBeLessThan(back.x + back.width);
  await menu.click();
  await expect(choice('Cascata')).toHaveAttribute('aria-pressed', 'true');
  await expect(entry(3)).toHaveAttribute('aria-current', 'true');
  await entry(1).click();
  await expect(panel(1)).toHaveCSS('z-index', '4');

  await panel(1).getByRole('button', { name: /^Maximizar painel/ }).click();
  await expect(frames).toHaveCount(1);
  await panel(1).getByRole('button', { name: /^Restaurar painel/ }).click();
  await expect(frames).toHaveCount(3);
  await layout('Mosaico vertical');
  await panel(1).getByRole('button', { name: /^Minimizar painel/ }).click();
  await expect(frames).toHaveCount(2);
  await menu.click();
  await entry(1).click();
  await expect(frames).toHaveCount(3);
  await expect(panel(1).locator('.xterm-rows')).toContainText('Saída da sessão 1');

  await layout('Guias');
  await expect(frames).toHaveCount(1);
  await expect(page.locator('.tab')).toHaveCount(3);
  await page.getByRole('button', { name: 'Ações', exact: true }).click();
  await page.getByRole('button', { name: 'Dividir em colunas' }).click();
  await expect(frames).toHaveCount(2);
  await layout('Grupo único de guias');
  await expect(frames).toHaveCount(1);
  await menu.click();
  await entry(2).click();
  await expect(panel(2).locator('.xterm-rows')).toContainText('Saída da sessão 2');
  await layout('Cascata');
  await page.reload();
  await menu.click();
  await expect(choice('Cascata')).toHaveAttribute('aria-pressed', 'true');
});

test('compares each session from its own previous matching prompt', async ({ page }) => {
  await page.addInitScript(() => {
    let next = 0;
    const sent = new Set<number>();
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string, { id, snapshot }: { id?: number; snapshot?: string } = {}) {
        if (command === 'profiles_list') return Promise.resolve([]);
        if (command === 'terminal_start') return Promise.resolve({ kind: 'opened', id: ++next });
        if (command === 'terminal_read' && id !== undefined && !sent.has(id)) {
          sent.add(id);
          const prompt = id === 1 ? '<SW-LAB1>' : '[SW-LAB2]';
          const text = [prompt + 'older', 'old output', prompt + 'display', 'result ' + id, prompt].join('\r\n');
          return Promise.resolve(new Uint8Array([0, ...new TextEncoder().encode(text)]).buffer);
        }
        if (command === 'terminal_read') return new Promise(() => {});
        if (command === 'comparison_open' && snapshot) Object.assign(window, { comparisonFixture: JSON.parse(snapshot) });
        return Promise.resolve();
      },
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir terminal' }).click();
  await expect(page.locator('.terminal-pane:visible .xterm-rows')).toContainText('result 1');
  await page.locator('.new-tab').click();
  await expect(page.locator('.terminal-pane:visible .xterm-rows')).toContainText('result 2');
  await page.getByRole('navigation', { name: 'Navegação do espaço de trabalho' })
    .getByRole('button', { name: 'Comparar texto', exact: true }).click();
  const captured = () => page.evaluate(() => {
    type Capture = { scope: string; lines: { text: string }[] };
    const result = (window as Window & { comparisonFixture?: { left: Capture; right: Capture } }).comparisonFixture;
    return result && [result.left, result.right].map(({ scope, lines }) => ({ scope, lines: lines.map(line => line.text) }));
  });
  await expect.poll(captured).toEqual([
    { scope: 'prompt', lines: ['<SW-LAB1>display', 'result 1', '<SW-LAB1>'] },
    { scope: 'prompt', lines: ['[SW-LAB2]display', 'result 2', '[SW-LAB2]'] },
  ]);
});

test('copies and pastes from the terminal keyboard while keeping Ctrl+C as an interrupt without a selection', async ({ page }) => {
  await page.addInitScript(() => {
    const fixture = { copied: '', received: [] as string[], pasted: 'texto da área de transferência' };
    Object.assign(window, { clipboardFixture: fixture });
    Object.defineProperty(navigator, 'clipboard', { value: {
      readText: async () => fixture.pasted,
      writeText: async (selection: string) => { fixture.copied = selection; },
    } });
    let started = false;
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string, args: { data?: string } = {}) {
        if (command === 'profiles_list') return Promise.resolve([]);
        if (command === 'terminal_start') return Promise.resolve({ kind: 'opened', id: 1 });
        if (command === 'terminal_read') {
          if (started) return new Promise(() => {});
          started = true;
          return Promise.resolve(new Uint8Array([0, ...new TextEncoder().encode('SELECAO_TESTE\r\n')]).buffer);
        }
        if (command === 'terminal_write' && args.data) fixture.received.push(args.data);
        return Promise.resolve();
      },
    } });
  });
  const clipboard = () => page.evaluate(() => (window as Window & {
    clipboardFixture: { copied: string; received: string[]; pasted: string };
  }).clipboardFixture);
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir terminal' }).click();
  const terminal = page.locator('.xterm-helper-textarea');
  const line = page.locator('.xterm-rows > div').filter({ hasText: 'SELECAO_TESTE' });
  await expect(line).toBeVisible();
  await terminal.focus();
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard()).received).toEqual(['\x03']);
  const word = await line.locator('span').first().boundingBox();
  expect(word).not.toBeNull();
  await page.mouse.dblclick(word!.x + 4, word!.y + 5);
  // Copy on select fills the clipboard before any shortcut.
  await expect.poll(async () => (await clipboard()).copied).toBe('SELECAO_TESTE');
  await page.evaluate(() => { (window as Window & { clipboardFixture: { copied: string } }).clipboardFixture.copied = ''; });
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard()).copied).toBe('SELECAO_TESTE');
  await page.keyboard.press('Control+v');
  await expect.poll(async () => (await clipboard()).received).toEqual(['\x03', (await clipboard()).pasted]);
  await page.evaluate(() => {
    (window as Window & { clipboardFixture: { pasted: string } }).clipboardFixture.pasted = 'uma\nduas';
  });
  await page.keyboard.press('Control+Shift+V');
  const confirmation = page.getByRole('dialog');
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: 'Colar no terminal', exact: true }).click();
  await expect.poll(async () => (await clipboard()).received.at(-1)).toBe('uma\rduas');
  await page.evaluate(() => {
    (window as Window & { clipboardFixture: { pasted: string } }).clipboardFixture.pasted = 'botao direito';
  });
  // xterm layers sit over the rows, so click by coordinates as the double-click above does.
  await page.mouse.click(word!.x + 4, word!.y + 5, { button: 'right' });
  await expect.poll(async () => (await clipboard()).received.at(-1)).toBe('botao direito');
});

test('forwards editing keys with the terminal settings and applies prompt highlights to live output', async ({ page }) => {
  await page.addInitScript(() => {
    const frame = (text: string) => new Uint8Array([0, ...new TextEncoder().encode(text)]).buffer;
    const queue = [frame('User Name:  \r\n\x1b[35mPassword:\x1b[0m \r\nSW-01>display\r\n[~SW-01-Eth0/1]display\r\n')];
    let pending: ((value: ArrayBuffer) => void) | undefined;
    const fixture = {
      sent: '',
      emit(text: string) {
        if (pending) { const reply = pending; pending = undefined; reply(frame(text)); }
        else queue.push(frame(text));
      },
    };
    Object.assign(window, { keyboardFixture: fixture });
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string, { data }: { data?: string } = {}) {
        if (command === 'profiles_list') return Promise.resolve([]);
        if (command === 'terminal_start') return Promise.resolve({ kind: 'opened', id: 1 });
        if (command === 'terminal_read') return queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => { pending = resolve; });
        if (command === 'terminal_write' && data) fixture.sent += data;
        return Promise.resolve();
      },
    } });
  });
  const sent = () => page.evaluate(() => (window as Window & { keyboardFixture: { sent: string } }).keyboardFixture.sent);
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir terminal' }).click();
  const terminal = page.locator('.xterm-helper-textarea');
  const rows = page.locator('.xterm-rows');
  await expect(rows).toContainText('Password:');
  await terminal.focus();
  for (const key of ['Backspace', 'Delete', 'Home', 'End', 'ArrowLeft', 'Tab', 'F2']) await page.keyboard.press(key);
  await expect.poll(sent).toBe('\x7f\x1b[3~\x1b[H\x1b[F\x1b[D\t\x1bOQ');

  await page.evaluate(() => (window as Window & { keyboardFixture: { emit: (text: string) => void } })
    .keyboardFixture.emit('\x1b[?67hCONFIG_OK\r\n'));
  await expect(rows).toContainText('CONFIG_OK');
  await page.keyboard.press('Backspace');
  await expect.poll(sent).toMatch(/\x08$/);

  await page.getByRole('navigation', { name: 'Menu principal' }).getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByRole('button', { name: 'Teclado do terminal' }).click();
  const settings = page.getByRole('dialog', { name: 'Configurações' });
  await settings.getByLabel('Tecla Backspace').selectOption('del');
  await settings.getByLabel('Tecla Delete').selectOption('bs');
  await settings.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(terminal).toBeFocused();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Delete');
  await expect.poll(sent).toMatch(/\x08\x7f\x08$/);

  const sidebar = page.getByRole('navigation', { name: 'Navegação do espaço de trabalho' });
  await sidebar.getByRole('button', { name: 'Destaques', exact: true }).click();
  await settings.getByRole('button', { name: 'Adicionar destaques de prompts' }).click();
  await settings.locator('input[type=file]').setInputFiles({
    name: 'prompts.ini', mimeType: 'text/plain',
    buffer: Buffer.from('D:"Regex Line Mode"=00000000\r\nZ:"Keyword List V2"=00000001\r\n "^User[ ]+Name:",006633aa,00000001\r\n'),
  });
  await expect(settings.getByRole('status')).toContainText('Regras importadas 1');
  await page.keyboard.press('Escape');
  const color = (rgb: string) => expect.poll(() => rows.locator('span').evaluateAll((spans, rgb) => spans
    .filter(span => getComputedStyle(span).color === rgb).map(span => span.textContent).join(''), rgb));
  await color('rgb(170, 51, 102)').toBe('User Name:');
  await color('rgb(255, 173, 102)').toBe('Password:');
  await color('rgb(83, 217, 164)').toBe('SW-01>[~SW-01-Eth0/1]');
  await page.reload();
  await page.getByRole('navigation', { name: 'Menu principal' }).getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByRole('button', { name: 'Teclado do terminal' }).click();
  await expect(settings.getByLabel('Tecla Delete')).toHaveValue('bs');
});

test('remembers erase and idle settings for the same server after reconnecting', async ({ page }) => {
  await page.addInitScript(() => {
    const sent: string[] = [];
    Object.assign(window, { terminalTestInput: sent });
    let next = 0;
    const started = new Set<number>();
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string, { data, id }: { data?: string; id?: number } = {}) {
        if (command === 'profiles_list') return Promise.resolve([]);
        if (command === 'terminal_start') return Promise.resolve({ kind: 'opened', id: ++next });
        if (command === 'terminal_read' && id !== undefined) {
          if (started.has(id)) return new Promise(() => {});
          started.add(id);
          return Promise.resolve(new Uint8Array([0, ...new TextEncoder().encode('Fixture>\r\n')]).buffer);
        }
        if (command === 'terminal_write' && data) sent.push(data);
        if (command === 'terminal_telnet_erase') sent.push('EC');
        return Promise.resolve();
      },
    } });
  });
  const sent = () => page.evaluate(() => (window as Window & { terminalTestInput: string[] }).terminalTestInput);
  const terminal = page.locator('.terminal-pane:visible .xterm-helper-textarea');
  const settings = page.getByRole('dialog', { name: 'Configurações' });
  const keepAlive = page.getByRole('dialog', { name: 'Manter sessão ativa' });
  const openKeyboard = async () => {
    await page.getByRole('navigation', { name: 'Menu principal' }).getByRole('button', { name: 'Terminal', exact: true }).click();
    await page.getByRole('button', { name: 'Teclado do terminal' }).click();
  };
  const openKeepAlive = async () => {
    await page.getByRole('button', { name: 'Ações', exact: true }).click();
    await page.getByRole('button', { name: 'Manter sessão ativa', exact: true }).click();
  };
  const connect = async (host: string, port = '23') => {
    await page.getByRole('button', { name: /^Conexão rápida/ }).click();
    const form = page.getByRole('dialog', { name: 'Conexão rápida' });
    await form.getByLabel('Protocolo').selectOption('telnet');
    await form.getByLabel('Endereço do servidor').fill(host);
    await form.getByLabel('Porta', { exact: true }).fill(port);
    await form.getByRole('checkbox').check();
    await form.getByRole('button', { name: 'Conectar', exact: true }).click();
    await expect(page.locator('.terminal-pane:visible .xterm-rows')).toContainText('Fixture>');
  };

  await page.goto('/');
  await connect('Switch.example');
  await openKeyboard();
  await settings.getByLabel('Backspace neste servidor').selectOption('telnet-erase');
  await settings.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(terminal).toBeFocused();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Shift+Backspace');
  await expect.poll(sent).toEqual(['EC', '\x08']);
  await openKeepAlive();
  await keepAlive.getByLabel('Caractere para enviar').fill('~');
  await keepAlive.getByLabel('Intervalo em segundos').fill('1');
  await keepAlive.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(sent).toContain('~');

  await page.reload();
  await connect('switch.example.');
  await expect(page.getByText('Envio periódico ativo', { exact: true })).toBeVisible();
  await expect(terminal).toBeFocused();
  await page.keyboard.press('Backspace');
  await expect.poll(sent).toContain('EC');
  await expect.poll(sent).toContain('~');
  await openKeepAlive();
  await expect(keepAlive.getByLabel('Caractere para enviar')).toHaveValue('~');
  await keepAlive.getByRole('button', { name: 'Desativar envio periódico' }).click();
  await expect(page.getByText('Envio periódico ativo', { exact: true })).toHaveCount(0);

  await page.reload();
  await connect('switch.example', '2323');
  await expect(page.getByText('Envio periódico ativo', { exact: true })).toHaveCount(0);
  await openKeyboard();
  await expect(settings.getByLabel('Backspace neste servidor')).toHaveValue('');
  await settings.getByRole('button', { name: 'Fechar', exact: true }).click();
  await connect('switch.example');
  await expect(page.getByText('Envio periódico ativo', { exact: true })).toHaveCount(0);
});

test('maps Send String, highlights interfaces and schedules literal idle input', async ({ page }) => {
  await page.addInitScript(() => {
    const encoder = new TextEncoder();
    const frame = (text: string) => new Uint8Array([0, ...encoder.encode(text)]).buffer;
    const queue = [frame('GigabitEthernet0/0/1 Gi0/0.100 ge0/2 Eth0/1\r\n')];
    let pending: ((value: ArrayBuffer) => void) | undefined;
    let loginReady = false;
    let passwordReady = false;
    let repeatLogin = false;
    const emit = (text: string) => {
      if (pending) { const wake = pending; pending = undefined; wake(frame(text)); }
      else queue.push(frame(text));
    };
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string, { data }: { data?: string } = {}) {
        if (command === 'profiles_list') return Promise.resolve([]);
        if (command === 'terminal_start') return Promise.resolve({ kind: 'opened', id: 1 });
        if (command === 'terminal_read') return queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => { pending = resolve; });
        if (command === 'terminal_write' && data === 'begin\r') {
          setTimeout(() => emit('\x1b[32mNome:\x1b[0m'), 180);
        }
        if (command === 'terminal_write' && data === 'sample\r') emit('\r\nMACRO_OK\r\n');
        if (command === 'terminal_write' && data === 'telnet fixture.invalid\r') {
          loginReady = false;
          passwordReady = false;
          setTimeout(() => { loginReady = true; emit('\r\nUsername: '); }, 1400);
        }
        if (command === 'terminal_write' && data === 'fixture-user\r' && loginReady) {
          if (repeatLogin) emit('\r\nUsername: ');
          else {
            repeatLogin = true;
            setTimeout(() => { passwordReady = true; emit('\r\nPassword: '); }, 1400);
          }
        }
        if (command === 'terminal_write' && data === 'fixture-value\r' && passwordReady) emit('\r\nTELNET_MACRO_OK\r\n');
        if (command === 'terminal_write' && data === ' ') emit('\r\nLITERAL_SPACE_OK\r\n');
        return Promise.resolve();
      },
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir terminal' }).click();
  const rows = page.locator('.xterm-rows');
  await expect(rows).toContainText('GigabitEthernet0/0/1');
  const sidebar = page.getByRole('navigation', { name: 'Navegação do espaço de trabalho' });
  await sidebar.getByRole('button', { name: 'Destaques' }).click();
  const settings = page.getByRole('dialog');
  await settings.getByRole('button', { name: 'Adicionar destaque', exact: true }).click();
  await settings.getByLabel('Expressão regular (regex)', { exact: true }).check();
  await settings.getByLabel('Texto a destacar').fill('\\b(?:GigabitEthernet|Gi|Ge)[0-9]+(?:/[0-9]+)*(?:\\.[0-9]+)?');
  await settings.getByLabel('Cor do texto').fill('#2266ee');
  await page.keyboard.press('Escape');
  await expect.poll(() => rows.locator('span').evaluateAll(spans => spans
    .filter(span => getComputedStyle(span).color === 'rgb(34, 102, 238)').map(span => span.textContent).join('')))
    .toBe('GigabitEthernet0/0/1Gi0/0.100ge0/2');

  const actions = page.getByRole('button', { name: 'Ações', exact: true });
  await actions.click();
  await page.getByRole('button', { name: 'Mapear tecla', exact: true }).click();
  const mapping = page.getByRole('dialog', { name: 'Mapear tecla' });
  await mapping.getByRole('button', { name: 'Combinação de teclas' }).click();
  await page.keyboard.press('F6');
  await mapping.getByLabel('String para enviar').fill('begin\\r\\w{Nome:}sample\\r');
  await mapping.getByRole('button', { name: 'Salvar' }).click();
  await page.keyboard.press('F6');
  await expect(rows).toContainText('MACRO_OK');

  await actions.click();
  await page.getByRole('button', { name: 'Mapear tecla', exact: true }).click();
  await mapping.getByRole('button', { name: 'Combinação de teclas' }).click();
  await page.keyboard.press('F7');
  await mapping.getByLabel('String para enviar').fill([
    'telnet fixture.invalid\\r', '\\p', 'fixture-user\\r', '\\p', 'fixture-value\\r', '\\p',
  ].join('\\\n'));
  await mapping.getByRole('button', { name: 'Salvar' }).click();
  await page.keyboard.press('F7');
  await expect(rows).toContainText('TELNET_MACRO_OK', { timeout: 9000 });
  await page.keyboard.press('F7');
  await expect(page.getByRole('alert')).toContainText('pediu o usuário novamente');

  await actions.click();
  await page.getByRole('button', { name: 'Manter sessão ativa', exact: true }).click();
  const keepAlive = page.getByRole('dialog', { name: 'Manter sessão ativa' });
  await keepAlive.getByLabel('Caractere para enviar').fill(' ');
  await keepAlive.getByLabel('Intervalo em segundos').fill('1');
  await keepAlive.getByRole('button', { name: 'Salvar' }).click();
  await expect(rows).toContainText('LITERAL_SPACE_OK');
  await actions.click();
  await page.getByRole('button', { name: 'Manter sessão ativa', exact: true }).click();
  await keepAlive.getByRole('button', { name: 'Desativar envio periódico' }).click();
  await expect(page.getByText('Envio periódico ativo')).toHaveCount(0);
});

test('imports and renames collapsed regex rules and preserves scrollback colors', async ({ page }) => {
  await page.addInitScript(() => {
    let written = false;
    const lines = Array.from({ length: 180 }, (_, i) => 'row-' + i.toString().padStart(3, '0') + ' PORT ' + (i < 60 ? 'Gi1/1' : 'Gi9/9'));
    const frame = new Uint8Array([0, ...new TextEncoder().encode(lines.join('\r\n'))]).buffer;
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string) {
        if (command === 'profiles_list') return Promise.resolve([]);
        if (command === 'terminal_start') return Promise.resolve({ kind: 'opened', id: 1 });
        if (command === 'terminal_read') {
          if (written) return new Promise(() => {});
          written = true;
          return Promise.resolve(frame);
        }
        return Promise.resolve();
      },
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir terminal' }).click();
  const rows = page.locator('.xterm-rows');
  await expect(rows).toContainText('row-179');
  const side = page.getByRole('navigation', { name: 'Navegação do espaço de trabalho' });
  await side.getByRole('button', { name: 'Destaques', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Configurações' });
  const ini = [
    'D:"Regex Line Mode"=00000001',
    'Z:"Keyword List V2"=00000029',
    ' "(?<=PORT )Gi\\d+/\\d+",00ee6622,00000001',
    ...Array.from({ length: 40 }, (_, i) => ' "fixture ' + i + '",000000ff,00000000'),
  ].join('\r\n');
  await settings.locator('input[type=file]').setInputFiles({ name: 'fixture.ini', mimeType: 'text/plain', buffer: Buffer.from(ini) });
  await expect(settings.getByRole('status')).toContainText('Regras importadas 41');
  await expect(settings.getByLabel('Texto a destacar')).toHaveCount(0);
  const regex = settings.locator('.highlight-summary').first();
  await expect(regex).toContainText('Regex');
  await regex.click();
  await expect(settings.getByLabel('Expressão regular (regex)')).toBeChecked();
  await settings.getByLabel('Nome da regra').fill('Interfaces de teste');
  await regex.click();
  await expect(regex).toContainText('Interfaces de teste');
  const header = settings.locator('.dialog-header');
  const before = (await header.boundingBox())!;
  await page.mouse.move(before.x + 30, before.y + 20);
  await page.mouse.down();
  await page.mouse.move(before.x + 110, before.y + 20, { steps: 3 });
  await page.mouse.up();
  expect((await header.boundingBox())!.x).toBeGreaterThan(before.x + 40);
  await settings.locator('.dialog-body').evaluate(body => { body.scrollTop = body.scrollHeight; });
  const close = settings.getByRole('button', { name: 'Fechar', exact: true });
  await expect(close).toBeInViewport();
  await close.click();
  const colored = (text: string) => expect.poll(() => rows.locator('span').evaluateAll((spans) =>
    spans.filter(span => getComputedStyle(span).color === 'rgb(34, 102, 238)').map(span => span.textContent).join(''))).toContain(text);
  await colored('Gi9/9');
  const scrollbar = page.locator('.xterm .scrollbar.vertical .slider');
  const thumb = (await scrollbar.boundingBox())!;
  const track = (await page.locator('.xterm .scrollbar.vertical').boundingBox())!;
  await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
  await page.mouse.down();
  await page.mouse.move(thumb.x + thumb.width / 2, track.y + 2, { steps: 6 });
  await page.mouse.up();
  await expect(rows).toContainText('row-000');
  await colored('Gi1/1');
});

test('opens a saved SSH tab before prompting for server credentials', async ({ page }) => {
  await page.addInitScript(() => {
    const encoder = new TextEncoder();
    const frame = (type: number, value: string) => new Uint8Array([type, ...encoder.encode(value)]).buffer;
    const control = (value: object) => frame(4, JSON.stringify(value));
    const queue: ArrayBuffer[] = [];
    let send: ((message: ArrayBuffer) => void) | undefined;
    const push = (message: ArrayBuffer) => {
      if (send) { const resolve = send; send = undefined; resolve(message); }
      else queue.push(message);
    };
    const endpoint = { host: '127.0.0.1', port: 2222 };
    const profile = { id: 4, name: 'Gateway de teste', protocol: 'ssh', endpoint, username: 'fixture', folder: '',
      terminal: { term: 'vt100', cols: 132, rows: 30, scrollback: 500 } };
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke(command: string, args: { request?: { auth?: { method: string }; term?: string }; dimensions?: { cols: number; rows: number };
        round?: number; answers?: string[]; data?: string; path?: string; id?: number }) {
        if (command === 'profiles_list') return Promise.resolve([profile]);
        if (command === 'sftp_list' && args.id === 1) return Promise.resolve(args.path === '.'
          ? { path: '/home/fixture', entries: [{ name: 'configs', directory: true, file: false }], limited: false }
          : { path: '/home/fixture/configs', entries: [{ name: 'state.txt', directory: false, file: true, size: 12 }], limited: false });
        if (command === 'sftp_download') return Promise.resolve(args.id === 1 && args.path === '/home/fixture/configs/state.txt');
        if (command === 'ssh_algorithms') return Promise.resolve({
          ciphers: ['aes128-gcm@openssh.com'], macs: ['hmac-sha2-256-etm@openssh.com'], hostKeys: ['rsa-sha2-512'],
          keyExchange: ['curve25519-sha256'], compression: ['none'],
        });
        if (command === 'terminal_start') {
          if (args.request?.auth?.method !== 'auto') return Promise.reject('sshAuth');
          if (args.request.term !== 'vt100' || args.dimensions?.cols !== 132 || args.dimensions.rows !== 30) {
            return Promise.reject('invalidDimensions');
          }
          push(control({ kind: 'trust', round: 1, fingerprint: 'SHA256:fixture', legacy: true }));
          return Promise.resolve({ kind: 'opened', id: 1 });
        }
        if (command === 'terminal_read') {
          return queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => { send = resolve; });
        }
        if (command === 'terminal_write' && args.data) push(frame(0, args.data));
        if (command === 'terminal_respond') {
          if (args.round === 1 && args.answers?.length === 0) {
            push(frame(0, 'AVISO DO SERVIDOR DE TESTE\r\n'));
            push(control({ kind: 'challenge', round: 2, password: false, name: '', instructions: '',
              prompts: [{ label: 'Senha do servidor', echo: false }] }));
          } else if (args.round === 2 && args.answers?.[0] === 'password-fixture') {
            push(control({ kind: 'challenge', round: 3, password: false, name: '', instructions: '',
              prompts: [{ label: 'Código OTP', echo: false }] }));
          } else if (args.round === 3 && args.answers?.[0] === '123456') {
            push(control({ kind: 'ready', round: 0 }));
            push(frame(0, 'UP DOWN BACKUP\r\nshell do teste> '));
          } else {
            return Promise.reject('sshResponse');
          }
        }
        return Promise.resolve();
      },
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Conexão rápida' }).click();
  const quick = page.getByRole('dialog', { name: 'Conexão rápida' });
  await expect(quick.getByLabel('Autenticação')).toHaveValue('auto');
  await expect(quick.locator('input[type="password"]')).toHaveCount(0);
  await quick.getByText('Emulação', { exact: true }).click();
  await expect(quick.getByLabel('Tipo de terminal')).toHaveValue('xterm-256color');
  await expect(quick.getByLabel('Linhas iniciais')).toHaveValue('24');
  await expect(quick.getByLabel('Colunas iniciais')).toHaveValue('80');
  await expect(quick.getByLabel('Linhas de histórico')).toHaveValue('100000');
  await quick.getByText('Algoritmos SSH2', { exact: true }).click();
  await expect(quick.getByText('aes128-gcm@openssh.com')).toBeVisible();
  await quick.getByRole('button', { name: 'Cancelar' }).click();

  await page.getByRole('button', { name: 'Editar perfil Gateway de teste' }).click();
  const edit = page.getByRole('dialog', { name: 'Editar perfil' });
  await edit.getByText('Emulação', { exact: true }).click();
  await expect(edit.getByLabel('Tipo de terminal')).toHaveValue('vt100');
  await expect(edit.getByLabel('Colunas iniciais')).toHaveValue('132');
  await edit.getByRole('button', { name: 'Cancelar' }).click();

  await page.getByRole('button', { name: 'Gateway de teste 127.0.0.1' }).click();
  const trust = page.getByRole('dialog', { name: 'Verificar identidade do servidor' });
  await expect(trust).toBeVisible();
  await expect(trust).toContainText('HMAC-SHA1');
  await expect(trust.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.locator('.terminal-pane')).toBeVisible();
  await trust.getByRole('button', { name: 'Confio neste fingerprint' }).click();

  const auth = page.getByRole('dialog', { name: 'Autenticação SSH' });
  const rows = page.locator('.xterm-rows');
  await expect(auth).toBeVisible();
  await expect(rows).toContainText('AVISO DO SERVIDOR DE TESTE');
  await expect(auth.getByLabel('Senha do servidor')).toBeFocused();
  await auth.getByLabel('Senha do servidor').fill('password-fixture');
  await auth.getByRole('button', { name: 'Continuar' }).click();
  await expect(auth.getByLabel('Código OTP')).toHaveAttribute('type', 'password');
  await auth.getByLabel('Código OTP').fill('123456');
  await auth.getByRole('button', { name: 'Continuar' }).click();
  await expect(auth).toBeHidden();
  await expect(rows).toContainText('shell do teste>');
  await expect(page.getByText('SSH · vt100 · UTF-8')).toBeVisible();
  await expect(rows).not.toContainText('password-fixture');
  const menu = page.getByRole('navigation', { name: 'Menu principal' });
  await menu.getByRole('button', { name: 'Arquivo', exact: true }).click();
  await menu.getByRole('button', { name: 'Transferência SFTP' }).click();
  const transfer = page.getByRole('dialog', { name: 'Transferência SFTP' });
  await transfer.getByRole('button', { name: 'configs', exact: true }).click();
  await expect(transfer.getByLabel('Pasta remota')).toHaveValue('/home/fixture/configs');
  await transfer.getByRole('button', { name: 'Baixar', exact: true }).click();
  await expect(transfer.getByRole('status')).toHaveText('Arquivo baixado.');
  await transfer.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(rows).toContainText('shell do teste>');

  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Configurações' });
  await settings.getByLabel('Paleta do terminal').selectOption('floral');
  await expect(page.locator('.app')).toHaveCSS('--terminal-background', '#faf4e4');
  await settings.getByRole('button', { name: 'Destaques', exact: true }).click();
  await settings.getByRole('button', { name: 'Adicionar destaque', exact: true }).click();
  await settings.getByLabel('Texto a destacar').fill('aviso do servidor');
  await settings.getByLabel('Cor do texto').fill('#286bc0');
  await settings.getByRole('button', { name: 'Botões e atalhos' }).click();
  const copy = settings.getByRole('group', { name: 'Copiar seleção' });
  await copy.getByLabel('Mostrar na barra').uncheck();
  const searchKey = settings.getByRole('button', { name: 'Definir atalho Buscar no terminal' });
  await searchKey.click();
  await searchKey.press('Control+Shift+Y');
  await expect(searchKey).toHaveText('Ctrl+Shift+Y');
  const copyKey = copy.getByRole('button', { name: 'Definir atalho Copiar seleção' });
  await copyKey.click();
  await copyKey.press('Control+Shift+Y');
  await expect(copy.getByRole('alert')).toContainText('Já existe uma ação');
  await copyKey.press('Escape');
  await settings.getByRole('button', { name: 'Adicionar botão', exact: true }).click();
  await settings.getByLabel('Nome do botão').fill('Inserir exemplo');
  await settings.getByLabel('String para enviar').fill('texto do botão');
  await page.keyboard.press('Escape');

  const toolbar = page.getByRole('navigation', { name: 'Atalhos do terminal' });
  const sidebar = page.getByRole('navigation', { name: 'Navegação do espaço de trabalho' });
  await expect(toolbar.getByRole('button', { name: 'Copiar seleção' })).toHaveCount(0);
  await expect(sidebar.getByRole('button', { name: 'Buscar no terminal' })).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+Y');
  await expect.poll(() => rows.locator('span').evaluateAll(spans => spans
    .filter(span => getComputedStyle(span).color === 'rgb(40, 107, 192)').map(span => span.textContent).join('')))
    .toBe('AVISO DO SERVIDOR');
  await toolbar.getByRole('button', { name: 'Inserir exemplo' }).click();
  await expect(rows).toContainText('texto do botão');
  await toolbar.getByRole('button', { name: 'Criar grupo' }).click();
  const groupDialog = page.getByRole('dialog', { name: 'Criar grupo' });
  await groupDialog.getByLabel('Nome do grupo').fill('Concentradores');
  await groupDialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(toolbar.getByRole('button', { name: 'Inserir exemplo' })).toHaveCount(0);
  await toolbar.getByRole('button', { name: 'Adicionar botão', exact: true }).click();
  const buttonDialog = page.getByRole('dialog', { name: 'Adicionar botão' });
  await buttonDialog.getByLabel('Nome do botão').fill('Conferir');
  await buttonDialog.getByLabel('String para enviar').fill('texto do grupo');
  await buttonDialog.getByRole('button', { name: 'Salvar' }).click();
  await toolbar.getByRole('button', { name: 'Conferir', exact: true }).click();
  await expect(rows).toContainText('texto do grupo');
  await sidebar.getByRole('button', { name: 'Destaques', exact: true }).click();
  await expect(settings.locator('.highlight-summary').first()).toContainText('aviso do servidor');
  await settings.getByRole('button', { name: 'Adicionar UP e DOWN' }).click();
  await settings.locator('input[type=file]').setInputFiles({
    name: 'fixture.ini', mimeType: 'text/plain', buffer: Buffer.from('Z:"Keyword List V2"=00000001\r\n "shell",00ff7700,00000000\r\n'),
  });
  await expect(settings.locator('.highlight-summary').first()).toContainText('shell');
  await page.keyboard.press('Escape');
  const colored = (color: string) => expect.poll(() => rows.locator('span').evaluateAll((spans, expected) => spans
    .filter(span => getComputedStyle(span).color === expected).map(span => span.textContent).join(''), color));
  await colored('rgb(64, 199, 116)').toBe('UP');
  await colored('rgb(237, 98, 98)').toBe('DOWN');
  await colored('rgb(0, 119, 255)').toBe('shell');
  await page.keyboard.press('Control+Shift+Y');
  await expect(page.getByRole('textbox', { name: 'Buscar no terminal' })).toBeVisible();
  await page.reload();
  await expect(page.locator('.app')).toHaveCSS('--terminal-background', '#faf4e4');
  await expect(toolbar.getByRole('button', { name: 'Conferir', exact: true })).toBeVisible();
  await toolbar.getByRole('combobox', { name: 'Grupo de botões' }).selectOption('general');
  await expect(toolbar.getByRole('button', { name: 'Inserir exemplo' })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Buscar no terminal' })).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+Y');
  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  await settings.getByRole('button', { name: 'Destaques', exact: true }).click();
  await expect(settings.locator('.highlight-summary').last()).toContainText('aviso do servidor');
});
