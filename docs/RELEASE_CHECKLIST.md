# Checklist de release

- [ ] Validar builds e instalação em Windows x64/ARM64 e macOS Intel/Apple Silicon.
- [ ] Aprovar testes de shell, SSH, Telnet, RS-232, cofre, concorrência e TUI com evidência por plataforma.
- [ ] Revisar dependências, vulnerabilidades e licenças e gerar SBOM e hashes SHA-256.
- [ ] Configurar assinatura Authenticode, Developer ID, notarização e teste do Gatekeeper.
- [ ] Referenciar artefatos revisados, executar atualização assinada em ambiente controlado e aprovar comunicação externa.
- [ ] Obter autorização de publicação.

O workflow atual se limita a validação e artefatos de CI. Assinatura e atualização aguardam credenciais e o processo de release.
