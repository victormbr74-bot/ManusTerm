# Banco de dados

Na edição instalada, o Tauri resolve o diretório de dados do aplicativo. Na edição portátil para Windows, o banco `manusterm.sqlite` fica em `ManusTermData`, ao lado do executável. A migração `001_profiles.sql` cria `folders`, `profiles` e `known_hosts`. A migração `002_terminal_settings.sql` adiciona as preferências de terminal e registra `user_version=2` na mesma transação. Versões futuras do esquema provocam falha de inicialização em binários antigos.

- `folders.path` é um caminho lógico, separado por barras. A interface projeta os componentes na árvore. Pastas vazias independentes ficam previstas para próxima migração.
- `profiles` armazena nome, pasta, protocolo, endereço, porta, usuário e preferências de emulação. Perfis migrados conservam o padrão anterior de 4.000 linhas de histórico. Exclusão de perfil preserva a confiança SSH do mesmo endpoint.
- `known_hosts` armazena exatamente um fingerprint por host normalizado e porta. As transações de pinagem rejeitam qualquer valor concorrente divergente.

Consultas usam parâmetros. Segredos ficam limitados à autenticação em memória. Para backup manual, encerre todas as instâncias e copie o banco inteiro. Para recuperação, preserve primeiro uma cópia do arquivo com problema. O reparo automático de corrupção ainda está no roadmap.
