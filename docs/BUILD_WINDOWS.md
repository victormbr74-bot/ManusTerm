# Build no Windows

Pré-requisitos para o fluxo padrão. Windows 10/11 x64, Node.js LTS 24 ou 26, Git, Rust MSVC estável, WebView2 e C++ Build Tools com MSVC e Windows SDK. Para ARM64, adicione o compilador ARM64 e o alvo Rust `aarch64-pc-windows-msvc`. Para MSI, o WiX do Tauri utiliza ferramentas legadas que podem depender do VBScript disponível no host de build. [Pré-requisitos](https://v2.tauri.app/start/prerequisites/) · [Empacotamento Windows](https://v2.tauri.app/distribute/windows-installer/)

```powershell
npm ci
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --target x86_64-pc-windows-msvc --bundles nsis,msi
```

O diretório padrão de saída é `src-tauri/target/<alvo>/release/bundle`. ARM64 tem empacotamento NSIS previsto no workflow. Use a CI para builds reprodutíveis com ferramentas oficiais. Confira quais alvos foram executados no registro de testes. [Resultados](TEST_RESULTS.md)

## Executáveis portáteis x86 e x64

Instale os componentes MSVC x86/x64 e o SDK do Windows nos Build Tools. Execute os comandos na raiz do projeto.

```powershell
rustup target add i686-pc-windows-msvc x86_64-pc-windows-msvc
npm ci
npm run build:portable
```

O comando valida o cabeçalho PE de cada executável e grava os arquivos EXE, ZIP e SHA-256 em `artifacts/`. Para gerar apenas a edição de 32 bits, execute `npm run build:portable -- x86`. Use `-- x64` para gerar apenas a de 64 bits. O workflow inclui um job dedicado às duas edições.

Defina `MANUSTERM_PORTABLE_OUTPUT` para gravar uma entrega em outra pasta. Isso permite gerar uma edição enquanto um executável anterior está aberto.
