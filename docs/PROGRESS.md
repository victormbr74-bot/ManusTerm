# Progresso

**10 de dezembro de 2026 · ManusTerm 0.1.0**

## Implementação

- Repositório independente iniciado em uma subpasta. A pesquisa clean room usa documentação pública do SecureCRT 9.7.4.
- Interface desktop Tauri e React com xterm.js, abas, dois painéis, busca, histórico, perfis SQLite, preferências de idioma e tema.
- Backend com shell local em PTY, SSH2 com senha, chave e desafios interativos com verificação de identidade, e Telnet com confirmação explícita.
- Configuração de CI para Windows x64/ARM64 e macOS Intel/ARM64 e documentação de validação.
- Instaladores Windows x64 e SBOMs CycloneDX em `artifacts/`, com manifesto SHA-256.
- Edições portáteis Windows x86 e x64 em EXE e ZIP, com dados ao lado do executável.
- Interface compacta com menus superiores, navegação lateral e atalhos no rodapé. Tema escuro com terminal preto, cores personalizáveis e busca com contador na sessão ativa.

## Evidências

Os 6 testes Rust, 2 testes Vitest e 2 testes Playwright passaram no ambiente Windows 10 x64. SSH2 e Telnet usaram conexões reais em loopback. No aplicativo instalado via NSIS, o teste desktop executou uma expressão PowerShell via ConPTY e validou busca, divisão de terminais e persistência de perfis. O relatório contém as versões e o alerta de manutenção sinalizado pelo scanner. [Resultados](TEST_RESULTS.md)

Os executáveis portáteis x86 e x64 extraídos dos ZIPs passaram nos testes desktop em Windows 10 x64, com a edição x86 rodando via WOW64. A execução em Windows de 32 bits fica pendente. [Resultados das edições portáteis](TEST_RESULTS.md#interface-e-edições-portáteis--10-de-dezembro-de-2026)

## Arquivos e decisões

- `src/`, `src-tauri/` e `tests/` contêm a aplicação e os testes.
- `.github/workflows/desktop.yml` e `scripts/checksums.mjs` preparam empacotamento e verificação de artefatos.
- `docs/` contém paridade, projeto, contratos, segurança e documentação de operação. [ADRs](adr)

## Pendências e retomada

Validação macOS e Windows ARM64, implementação e verificação de serial e cofre nativo, assinatura e notarização. O host atual é Windows x64. Instalação assinada e atualização exigem as credenciais de distribuição da organização.

**Próxima tarefa** — executar a matriz em runners Windows ARM64 e macOS x64/ARM64, publicar evidências em `TEST_RESULTS.md` e seguir com adaptador serial parametrizado e teste de loopback. [Tarefas](TASKS.md)
