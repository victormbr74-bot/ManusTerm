# Modelo de ameaças

Ativos incluem senhas em trânsito, chaves privadas, identidade do servidor, comandos digitados, saída do terminal e metadados de perfis. As fronteiras principais separam servidor remoto, backend Rust, WebView local, arquivos selecionados e processos locais.

| Ameaça | Controle no checkpoint | Evidência ou risco residual |
|---|---|---|
| Servidor SSH falsificado | Pin SHA-256, confirmação antes de autenticar, bloqueio de alteração | A primeira conexão depende de comparar com canal confiável |
| Captura de Telnet | Consentimento obrigatório | Texto claro para o observador de rede |
| Abuso de IPC e navegação | Capabilities, origens locais allowlisted, CSP e validação de entrada | O renderer local é uma fronteira privilegiada |
| Sequências remotas que alteram clipboard/links | Bloqueio OSC 52 e OSC 8 | Parser VT permanece superfície de dependência |
| Sobrescrita de arquivo | Diálogo nativo, criação exclusiva | Falha de escrita pode deixar arquivo parcial |
| Exaustão por processos ou volume de saída | Filas limitadas, controle de fluxo, limite de sessões, cancelamento | Benchmarks e soak test ainda pendentes |
| Alteração indevida do banco local | Permissões do usuário, SQL parametrizado | Um ator com acesso à conta local pode editar o arquivo |
| Vazamento de saída ou credenciais | Exportação deliberada, mensagens de erro estruturadas | Um host pode ecoar segredos no histórico |
| Dependências comprometidas | Lockfiles, auditoria e análise de distribuição | Exige revisão a cada atualização |
