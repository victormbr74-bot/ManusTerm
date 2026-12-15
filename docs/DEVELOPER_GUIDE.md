# Guia de desenvolvimento

- `src/` contém a aplicação React, o componente xterm, idiomas, estilos e o adaptador IPC.
- `src-tauri/src/` contém domínio, armazenamento, registro de sessões, adaptadores e comandos.
- `src-tauri/migrations/` contém migrações SQLite versionadas.
- `tests/` contém testes de navegador. Os testes Rust usam sockets e PTY locais.
- `.github/workflows/` contém CI e geração de artefatos de validação.

Antes de alterar um transporte, teste fechamento sob saída intensa e com escrita pendente. Para adaptar a UI, verifique temas e atalhos. Gerencie dependências com lockfiles e confirme o estado na [documentação de dependências](DEPENDENCIES.md).

Instale o Chromium do Playwright com `npx playwright install chromium` antes do teste de navegador. No Windows, `node tests/native-windows.mjs src-tauri/target/debug/manusterm.exe` testa o executável com assets embutidos, gerado com `cargo build --locked --features custom-protocol --manifest-path src-tauri/Cargo.toml`. O teste usa um perfil temporário do WebView2 e depuração em loopback apenas durante a execução.
