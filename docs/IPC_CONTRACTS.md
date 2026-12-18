# Contratos IPC

A capability `main` autoriza apenas os comandos abaixo para a janela principal. O cliente TypeScript encapsula `invoke`.

| Comando | Entrada | Saída |
|---|---|---|
| `comparison_open` | Título, tema claro ou escuro e captura JSON das duas guias | Janela nativa independente |
| `terminal_start` | `request` discriminado por protocolo, `dimensions` | `{kind:"opened",id}` |
| `terminal_clone` | `id` de uma sessão SSH autenticada, `dimensions` | `{kind:"opened",id}` para a nova guia |
| `terminal_script_pick` | `scriptKind` igual a `py` ou `vbs` | Caminho selecionado ou nulo |
| `terminal_script_start` | `scriptKind`, `path` absoluto, `dimensions` | `{kind:"opened",id}` para uma guia local do script |
| `session_vbs_start` | `id` da sessão e caminho absoluto de VBScript | Booleano que indica se um script com API `crt` foi iniciado na sessão |
| `session_vbs_poll`, `session_vbs_reply`, `session_vbs_stop` | `id` da sessão e, na resposta, `reply` | Requisição do processo, confirmação ou encerramento |
| `ssh_algorithms` | Vazio | Cifras, MACs, chaves de host, troca de chaves e compressão oferecidas pelo backend SSH |
| `terminal_read` | `id` | ArrayBuffer. Byte inicial 0 dados, 1 fim, 2 erro UTF-8, 3 ocioso, 4 controle SSH em JSON UTF-8 |
| `terminal_respond` | `id`, `round`, `answers` | Confirma a compatibilidade, o fingerprint ou a etapa ativa da autenticação SSH |
| `terminal_write` | `id`, `data` UTF-8, máximo de 16 KiB | Vazio ou código de erro |
| `terminal_resize` | `id`, `dimensions` | Vazio ou código de erro |
| `terminal_close` | `id` | Vazio, idempotente |
| `profiles_list` | Vazio | Lista de perfis |
| `profile_save` | `profile` com id opcional | Perfil normalizado e id |
| `profile_delete` | `id` | Vazio |
| `securecrt_sessions_pick` | Vazio. Abre o seletor nativo de pasta | `{files:[{path,text}],limited}` com até 2000 `.ini` de 1 MiB (32 MiB no total, 16 níveis, sem seguir links) ou nulo se cancelado |
| `update_check` | Vazio. Consulta `releases/latest` do repositório no GitHub | `{current,latest,available,installable,edition,notes,page}` |
| `update_check_web` | `release`: JSON da API do GitHub obtido pela interface (rede do navegador) | Mesmo formato de `update_check` |
| `update_check` (sem API) | Se a API do GitHub recusar, lê a tag pelo redirecionamento de `releases/latest` e a lista de arquivos pelo `SHA256SUMS.txt` | Mesmo formato, com `notes` vazio |
| `update_install` | `version` igual à mais recente e maior que a atual; `when` = `now` ou `exit` | Vazio. Baixa o pacote da edição em uso e confere o SHA-256 com `SHA256SUMS.txt`. `now` aplica e encerra o app; `exit` guarda e aplica quando o app fecha, sem encerrar as sessões |
| `transcript_save` | `transcript` UTF-8, máximo de 4 MiB | `true` salvo, `false` cancelado |

`dimensions` aceita 2–1000 colunas e 2–500 linhas. `terminal_start` aceita `local` com `shell`, `ssh` com `endpoint`, `username`, `auth` e o tipo `term`, ou `telnet` com `endpoint` e `acknowledged`. O modo SSH pode ser `auto` ou `key` com caminho e senha da chave. Um perfil contém `terminal` com tipo, dimensões iniciais e o tamanho do histórico em linhas.

O fluxo SSH começa na própria aba. Os controles em `terminal_read` trazem um `round` e o tipo `legacyCompatibility`, `trust`, `challenge` ou `ready`. Envie uma lista vazia para confirmar a compatibilidade da tentativa ou a chave exibida. Envie uma resposta por campo do desafio de autenticação. A sessão recusa respostas com número de etapa diferente. As respostas não integram o fluxo de dados do terminal.

Use somente uma leitura pendente por sessão. O tipo ocioso pede uma nova leitura e preserva a conexão. O frontend deve encerrar sessões cuja resposta chega depois de o usuário dispensar o diálogo.

A capability da janela de comparação autoriza apenas `comparison_read`. O comando devolve um ArrayBuffer com o JSON UTF-8 da captura associada àquela janela. O mapa de capturas fica em memória e a entrada é removida ao fechar a janela.
