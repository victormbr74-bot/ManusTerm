# Plano de testes

| Área | Estratégia | Critério |
|---|---|---|
| Domínio e SQLite | Testes Rust de normalização, criação, busca, exclusão e pin | Estado consistente mesmo após entrada inválida |
| Terminal local | ConPTY/PTY executando comando determinístico, com resize e saída | O comando produz marcador que não aparece literalmente no comando |
| SSH2 | Servidor local com chaves efêmeras e autenticação de teste | Aprovação autoriza a chave desconhecida e uma alteração posterior bloqueia a autenticação |
| Telnet | Servidor TCP em loopback com IAC fragmentado | Negociação, entrada NVT e EOF |
| IPC | Filas, agrupamento e cancelamento | Saída preservada, leitura pendente termina ao fechar |
| Interface | Vitest e Playwright | Unicode, filtro, ações, temas, idioma, abas e divisão |
| Distribuição | Instalação e abertura dos pacotes no SO e arquitetura alvo | Executável carrega WebView e abre um shell |
| Segurança | Testes de entrada, CSP, chaves divergentes e auditoria de dependências | Controles aplicados desde o início |
| Desempenho | Sessões controladas concorrentes e saída repetível | Métricas reais registradas com recursos do host |

Para o MVP, estenda os testes a serial com cabo de loopback ou equipamento autorizado, credenciais em cofre nativo e editor/TUI reais. [Resultados](TEST_RESULTS.md)
