# Arquitetura

```mermaid
flowchart LR
  UI[React e xterm.js] --> IPC[Comandos Tauri]
  IPC --> Sessions[Gerenciador de sessões]
  IPC --> DB[(SQLite)]
  Sessions --> Local[ConPTY ou PTY]
  Sessions --> SSH[Cliente SSH2]
  Sessions --> Telnet[Cliente Telnet]
  SSH --> DB
```

A apresentação controla abas, layout, busca e preferências. O domínio Rust valida endpoint, dimensões, tipos de sessão e campos de perfil. A camada de aplicação cria sessões e aplica permissões de IPC. Cada adaptador possui seu transporte. A infraestrutura contém persistência SQLite, o diálogo nativo e os adaptadores de plataforma via portable-pty.

A aplicação reserva até 32 sessões em memória. Cada sessão tem duas filas limitadas de 16 itens. O consumo é orientado por leitura pendente. Uma resposta de IPC agrupa até quatro blocos e envia bytes diretamente, preservando UTF-8 entre blocos. xterm.js requisita a próxima resposta depois de aplicar a atual. Cancelamento sinaliza o transporte e retira a sessão do registro.

Shell local usa subprocessos e os adaptadores de PTY. Em Windows, o executável padrão é Windows PowerShell, com CMD ou WSL sob seleção. Em macOS, Zsh e Bash são os alvos. SSH e Telnet são sockets do backend. O objetivo do desenho é manter todas as operações remotas no Rust.

| Módulos de produto | Responsabilidade no código e no roadmap |
|---|---|
| ManusCore e ManusConnection | Domínio, comandos Tauri e ciclo de vida de transportes em `src-tauri/src/` |
| ManusTerminal | Emulação, busca, scrollback e operações de terminal em `TerminalPane.tsx` |
| ManusSession, ManusWorkspace e ManusSettings | Perfis SQLite, abas, divisões e preferências da interface. Restauração de layout prevista na fase 3. |
| ManusLocal, ManusSSH e ManusTelnet | Adaptadores de PTY, SSH2 e Telnet em `protocols/` |
| ManusSerial, ManusVault e ManusAudit | Serial, cofre nativo e trilhas de auditoria nas fases 2, 4 e 5 |
| ManusCommands e ManusFiles | Biblioteca de comandos e transferência nas fases 5 e 6 |
| ManusScripts e ManusAutomation | Scripts e fluxos administrativos na fase 7 |
| ManusNetwork, ManusMonitor e ManusBackup | Diagnóstico, monitoramento e backup na fase 8 |
| ManusAI, ManusPlugins, ManusRDP e ManusUpdate | IA opcional, extensibilidade, desktop remoto e atualização assinada nas fases 9 e 10 |

[IPC](IPC_CONTRACTS.md) · [Banco](DATABASE.md) · [Segurança](SECURITY_ARCHITECTURE.md) · [ADR 0001](adr/0001-stack.md)
