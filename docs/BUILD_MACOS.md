# Build no macOS

Use um Mac com Xcode Command Line Tools, Node.js LTS e Rust instalado. Prepare o alvo nativo `aarch64-apple-darwin` para Apple Silicon ou `x86_64-apple-darwin` para Intel. [Pré-requisitos](https://v2.tauri.app/start/prerequisites/) · [DMG](https://v2.tauri.app/distribute/dmg/)

```sh
xcode-select --install
npm ci
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --bundles app,dmg
```

A variante universal depende de verificação dos dois alvos na mesma máquina de build. Compilação, teste de PTY, empacotamento, assinatura e notarização devem ser registrados por arquitetura. [Assinatura macOS no Tauri](https://v2.tauri.app/distribute/sign/macos/)
