# Limitações conhecidas

- Serial, cofre, SFTP, protocolos legados adicionais, automação e monitoramento aguardam as fases correspondentes.
- A verificação SSH mantém um fingerprint por host e porta. A administração de rotações e algoritmos paralelos aguarda a interface de confiança.
- O histórico exportado é um snapshot textual do buffer. Rotação, mascaramento e auditoria de eventos continuam no roadmap.
- O cliente Telnet implementa o conjunto inicial de negociação NVT, ECHO, SGA e NAWS. Interoperabilidade em equipamentos de fabricantes e opções adicionais exigem testes específicos.
- Perfis em pastas são organizados por caminho textual. O gerenciador avançado de pastas, importação e arranjo restaurável ainda está no roadmap.
- WSL, macOS, Windows ARM64, aplicações TUI e benchmarks devem ser avaliados conforme as evidências do relatório. [Resultados](TEST_RESULTS.md)
