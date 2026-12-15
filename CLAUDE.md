# Continuidade do ManusTerm

1. Leia [PROGRESS](docs/PROGRESS.md), [TASKS](docs/TASKS.md), [ROADMAP](docs/ROADMAP.md) e [TEST_RESULTS](docs/TEST_RESULTS.md).
2. Rode `git status --short --branch`. O repositório fica em `manusterm/`. Preserve os arquivos da pasta pai.
3. Comece pela próxima tarefa registrada. Rode os testes afetados, depois a suíte e os checks pertinentes.
4. Registre decisões em `docs/adr/` e evidências por plataforma. Atualize matriz, progresso e tarefa exata antes de encerrar, com commits locais focados.
5. Use exclusivamente informações públicas para comparações com SecureCRT. Preserve a confirmação e a pinagem SSH, o consentimento Telnet, os limites de IPC e a ausência de segredos em persistência e logs.
6. Use loopback ou equipamentos autorizados para testes reais. Exija autorização explícita para publicação externa, acessos a credenciais externas, despesas ou operações destrutivas.
