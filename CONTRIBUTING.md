# Contribuição

Use os lockfiles existentes com `npm ci` e `cargo test --locked --manifest-path src-tauri/Cargo.toml`. Confira `npm run build`, `npm test`, `npm run test:e2e`, `cargo fmt --check --manifest-path src-tauri/Cargo.toml` e `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`.

Escreva mensagens de commit descritivas e mantenha as alterações focadas. Atualize os contratos de IPC, as ADRs e os resultados quando o comportamento mudar. Adicione um teste de regressão a mudanças que afetem confiança SSH, persistência ou cancelamento. [Guia de desenvolvimento](docs/DEVELOPER_GUIDE.md)
