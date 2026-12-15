# Arquitetura de segurança

- A janela WebView carrega recursos locais e recebe permissões explícitas. Em desenvolvimento, a origem Vite fica em loopback. A CSP permite os estilos gerados pelo xterm.js e delimita script, frame, objeto, conexão e formulários.
- SSH negocia com o Russh. O handler verifica a chave antes de autenticar. Um endpoint novo exige comparação e confirmação do fingerprint SHA-256. O backend exige correspondência exata na segunda negociação e mantém o pin ao cadastrar uma conexão. Uma chave divergente interrompe a conexão.
- Senhas e passphrases ficam no formulário e no fluxo de autenticação. Rust limpa buffers de senha e o texto lido da chave quando possível. O transporte e o WebView podem manter outras cópias temporárias. SQLite guarda metadados e fingerprints.
- Telnet exige consentimento explícito no frontend e no backend. Os dados e as credenciais enviados via terminal trafegam em texto claro.
- O shell local escolhe executáveis fixos por plataforma. O renderer recebe dados como bytes de terminal, com OSC 52 e OSC 8 bloqueados. Colagem multilinha exige confirmação. Exportação manual usa diálogo nativo com criação exclusiva de arquivo.
- Limites de filas, dimensões e tempo reduzem exaustão de recursos. A execução local usa os privilégios do usuário atual. Avaliação FIPS, cofre nativo, atualização assinada e assinatura de código aguardam implementação e teste.
