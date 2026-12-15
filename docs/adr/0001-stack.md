# ADR 0001 · Base desktop e protocolos

**Aceita em 7 de dezembro de 2026.**

Tauri 2, React, TypeScript e xterm.js sustentam a interface desktop. Portable-PTY abstrai ConPTY e PTY. Russh oferece controle do fingerprint antes da autenticação com transportes assíncronos. Rusqlite com SQLite embarcado permite persistência local e migrações transacionais com um único banco. A interface usa CSS e estado React para o escopo atual.

As contrapartidas são toolchain nativa para empacotamento e validação específica de WebView2/WebKit. A escolha de rusqlite em lugar de SQLx evita um runtime de banco adicional. Consultas de perfil usam tarefas bloqueantes curtas. A UI usa CSS próprio para aproveitar a densidade de um terminal desktop sem adicionar componentes que o checkpoint ainda não usa.

[Pré-requisitos Tauri](https://v2.tauri.app/start/prerequisites/) · [Russh](https://docs.rs/russh/) · [Portable-PTY](https://docs.rs/portable-pty/) · [Rusqlite](https://docs.rs/rusqlite/)
