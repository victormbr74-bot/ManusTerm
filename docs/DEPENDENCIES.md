# Dependências

As versões diretas foram conferidas nos registros npm e crates.io em 7 de dezembro de 2026. `package-lock.json` e `src-tauri/Cargo.lock` registram o grafo resolvido. Use npm com Node LTS e Rust estável. Configuração e execução por arquitetura ficam nas páginas de build.

| Pacote | Versão inicial | Uso e manutenção |
|---|---|---|
| Tauri e API/CLI | 2.13.0 | Desktop WebView2/WebKit e IPC |
| React / ReactDOM | 19.3.1 | Apresentação |
| Vite / TypeScript | 8.4.1 / 7.0.2 | Build e tipos |
| xterm.js / Fit / Search | 6.0.0 / 0.11.0 / 0.16.0 | Terminal e addons |
| Lucide | 1.88.0 | Ícones de ação |
| Tokio | 1.54.1 | Filas, TCP, cancelamento |
| Russh | 0.66.1 | SSH sem criptografia própria |
| Portable-PTY | 0.9.0 com ajuste local | ConPTY/PTY e convenção de chamada correta no Windows x86 |
| Rusqlite | 0.43.0 | SQLite embarcado |
| Dialog | 2.9.0 | Exportação nativa |
| Vitest / Playwright | 5.1.2 / 1.65.2 | Teste de frontend |

A escolha de Russh 0.66.1 considera alertas recentes de verificação e alocação, com correções publicadas nas versões de referência. A auditoria do grafo e validação por alvo devem acompanhar cada atualização. [Advisories do Russh](https://github.com/Eugeny/russh/security/advisories) · [CVE-2026-128087](https://github.com/advisories/GHSA-9264-jvgf-6w2f)

A arquitetura evita dependências antecipadas para arquivos, automação, IA e UI adicional. Medições de CPU, memória, latência e throughput ficam planejadas para 1, 10, 25, 50 e 100 sessões. O limite atual é 32, portanto os cenários de 50 e 100 exigem um perfil de benchmark próprio.

O Portable-PTY usa uma cópia local com licença MIT. O adaptador Windows chama as APIs ConPTY por meio das declarações `extern "system"` do WinAPI e abre uma área de terminal nova com os sinalizadores padrão. O ZIP portátil inclui a licença do componente. [Detalhes do ajuste local](../src-tauri/vendor/portable-pty/PATCHES.md)
