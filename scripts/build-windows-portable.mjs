import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const targets = new Map([
  ['x86', { triple: 'i686-pc-windows-msvc', machine: 0x014c }],
  ['x64', { triple: 'x86_64-pc-windows-msvc', machine: 0x8664 }],
]);
const requested = process.argv.slice(2);
const architectures = requested.length ? [...new Set(requested)] : [...targets.keys()];
if (process.platform !== 'win32' || architectures.some(arch => !targets.has(arch)) || !process.env.npm_execpath) {
  throw new Error('On Windows, run npm run build:portable -- [x86] [x64].');
}

const project = fileURLToPath(new URL('../', import.meta.url));
const targetDir = join(project, 'src-tauri', 'target');
const output = resolve(project, process.env.MANUSTERM_PORTABLE_OUTPUT || 'artifacts');

function run(command, args) {
  const process = spawnSync(command, args, { cwd: project, stdio: 'inherit' });
  if (process.error) throw process.error;
  if (process.status !== 0) throw new Error(`${command} failed with status ${process.status ?? process.signal}.`);
}

run(process.execPath, [process.env.npm_execpath, 'run', 'build']);
await mkdir(output, { recursive: true });

for (const arch of architectures) {
  const { triple, machine } = targets.get(arch);
  run('cargo', ['build', '--locked', '--release', '--target', triple, '--target-dir', targetDir,
    '--manifest-path', 'src-tauri/Cargo.toml', '--features', 'custom-protocol,portable']);

  const release = join(targetDir, triple, 'release');
  const binary = join(release, 'manusterm.exe');
  const bytes = await readFile(binary);
  const header = bytes.readUInt32LE(0x3c);
  if (bytes.readUInt16LE(0) !== 0x5a4d || bytes.readUInt32LE(header) !== 0x00004550 || bytes.readUInt16LE(header + 4) !== machine) {
    throw new Error(`Unexpected executable architecture for ${arch}.`);
  }

  const staging = join(release, 'portable-archive');
  await mkdir(staging, { recursive: true });
  const executable = 'ManusTerm.exe';
  const guide = 'LEIA-ME.txt';
  const license = 'LICENSE.txt';
  const ptyLicense = 'LICENSE-portable-pty.txt';
  const frontendLicenses = 'LICENSES-frontend.md';
  const pcreNotice = 'NOTICE-pcre2.txt';
  await copyFile(binary, join(staging, executable));
  await copyFile(join(project, 'LICENSE'), join(staging, license));
  await copyFile(join(project, 'src-tauri', 'vendor', 'portable-pty', 'LICENSE.md'), join(staging, ptyLicense));
  await copyFile(join(project, 'dist', frontendLicenses), join(staging, frontendLicenses));
  await copyFile(join(project, 'dist', pcreNotice), join(staging, pcreNotice));
  await writeFile(join(staging, guide), `ManusTerm Portátil - Windows ${arch}

Extraia todos os arquivos para uma pasta gravável e abra ManusTerm.exe.
O aplicativo armazena perfis, preferências e fingerprints de servidores na
pasta ManusTermData, criada ao lado do executável. Feche o ManusTerm antes
de mover a pasta inteira para outro computador.

Use Windows 10 22H2 ou Windows 11 na arquitetura aplicável, com o Microsoft
Edge WebView2 Evergreen Runtime disponível.
https://developer.microsoft.com/microsoft-edge/webview2/

A edição x86 também funciona no Windows x64 via WOW64.
`, 'utf8');

  const name = `ManusTerm-Portatil-${arch}`;
  await copyFile(binary, join(output, `${name}.exe`));
  run('tar.exe', ['-a', '-cf', join(output, `${name}.zip`), '-C', staging, executable, guide, license, ptyLicense, frontendLicenses, pcreNotice]);
}

run(process.execPath, ['scripts/checksums.mjs', output]);
