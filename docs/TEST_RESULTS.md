# Resultados de testes

Execução inicial em **7 de dezembro de 2026**, Windows 10 x64, build 19045. Node 26.14.0, npm 11.21.3, Rust 1.100.1 MSVC, Git 2.56.1.windows.2 e WebView2 158.0.4370.61. O host não tinha Visual Studio Build Tools. A compilação usou Clang/LLD 23.1.7, import libraries do SDK 10.0.26100 e CRT MSVC obtidos localmente com xwin.

| Verificação | Resultado observado |
|---|---|
| `npm run build` | Passou. Bundle inicial e terminal xterm.js em chunks separados. |
| `npm test` | 2 testes passaram. Verificaram UTF-8 e limite de entrada IPC. |
| `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` | 2 testes passaram no Edge. Verificaram aviso de preview, temas, idioma e painéis. |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | 6 testes passaram. Verificaram domínio, banco/pinagem, filas/cancelamento, CMD real em ConPTY, Telnet loopback e SSH2 loopback. |
| SSH2 loopback | Senha e chave Ed25519, terminal de sessão, resize, recusa de primeiro acesso sem aprovação e bloqueio de chave alterada. O servidor de teste usa a biblioteca Russh. |
| Telnet loopback | IAC fragmentado, negociação de echo, CRLF e EOF sobre TCP. |
| `npm audit --audit-level=low` | Registro retornou zero vulnerabilidades. |
| `osv-scanner scan source --lockfile=src-tauri/Cargo.lock` | Indicou o alerta informativo de descontinuação de `chrono 0.4.45`, via recurso opcional de `serde_with`. A inspeção do grafo ativo com `cargo tree -i chrono` não encontrou dependentes. O SBOM conservador inclui a ocorrência. |
| Build desktop Windows x64 | Binário debug com assets embutidos gerado. |
| Build otimizado Windows x64 | Tauri produziu NSIS e MSI para `x86_64-pc-windows-msvc`. A compilação local usou o perfil release com `CARGO_PROFILE_RELEASE_LTO=false`. |
| Teste desktop em WebView2 | PowerShell real executou uma expressão e produziu o resultado esperado. Busca, divisão em linhas/colunas, encerramento de abas e CRUD de perfil passaram, incluindo leitura após recarregar a janela. |
| Instalador NSIS | Instalação por usuário em diretório de teste, execução da suíte desktop no executável instalado e desinstalação do teste passaram. |
| Instalador MSI | A extração administrativa via `msiexec /a` passou. O executável extraído declarou versão 0.1.0, abriu e passou na mesma suíte desktop. A instalação padrão por máquina fica pendente. |
| Integridade e assinatura | `Get-FileHash` confirmou os quatro SHA-256 do manifesto. `Get-AuthenticodeSignature` retornou `NotSigned` para os dois instaladores. |
| Rustfmt, Clippy e actionlint | Formatação, análise estática Rust com `-D warnings` e validação estática do workflow passaram. |
| macOS Intel e Apple Silicon, Windows ARM64 | Pendentes de execução em host correspondente. |

O teste de CMD inicialmente expirou. O fixture passou a responder ao pedido de posição do cursor do ConPTY antes do comando. No WebView2, o aplicativo usa a resposta do xterm.js e adia o primeiro resize até processar a saída inicial. O backend local processa a entrada e o redimensionamento de forma independente. Nos builds com a toolchain portátil, o LLD emitiu LNK4099 sobre símbolos PDB ausentes da CRT. A vinculação, os testes e o empacotamento terminaram com sucesso.

Sem dispositivos seriais enumerados no host. Benchmark, teste de dispositivos de fornecedores e assinaturas digitais permanecem pendentes. [RUSTSEC-2026-0543](https://rustsec.org/advisories/RUSTSEC-2026-0543.html)

## Interface e edições portáteis · 10 de dezembro de 2026

- Dois testes Vitest passaram. Dois testes Playwright no Edge verificaram navegação lateral, menus superiores, atalhos no rodapé e persistência e restauração de cores.
- O primeiro teste desktop x86 chegou à interface e encerrou ao abrir um shell. A cópia local do Portable-PTY passou a usar a convenção nativa do WinAPI para ConPTY. As novas sessões usam os sinalizadores padrão do Windows. [Ajuste no Portable-PTY](../src-tauri/vendor/portable-pty/PATCHES.md)
- O EXE x86 extraído do ZIP passou no teste desktop via WOW64 no Windows 10 x64. O teste verificou PowerShell real, busca, cores, divisão e fechamento de painéis e criação, recarga e exclusão de um perfil. O banco SQLite e o perfil WebView2 foram criados em `ManusTermData` ao lado do EXE, com o processo iniciado a partir de outra pasta. A execução em um Windows de 32 bits fica pendente.
- O EXE x64 extraído do ZIP passou na mesma suíte desktop no Windows 10 x64, também com o banco SQLite e o perfil WebView2 ao lado do executável.
- Os cabeçalhos PE foram identificados como I386 e AMD64. Em cada edição, o executável do ZIP é idêntico ao avulso. Os quatro arquivos portáteis têm SHA-256 verificado e os dois EXEs estão sem assinatura digital.

## Abertura de sessões SSH salvas · 10 de dezembro de 2026

- Seis testes Rust passaram, incluindo um servidor SSH em loopback que oferece apenas ECDH P-256 e AES-128-CTR. O teste confirmou a aprovação do fingerprint, aviso antes dos desafios, senha, duas etapas interativas, autenticação por chave, sessão sem pergunta quando o próprio servidor autoriza e bloqueio após troca da chave de host.
- Três testes Playwright no Edge passaram. O teste de SSH verificou a abertura direta da aba, a sequência de fingerprint, aviso, senha e OTP e a ausência das respostas na saída do terminal.
- O EXE portátil x86 extraído do ZIP passou no WebView2 via WOW64, conectando por ECDH P-384 e AES-128-CTR a um segundo servidor SSH de teste em loopback. O teste abriu um perfil salvo e confirmou a autenticação com senha e OTP, além das regressões de PowerShell, busca, painéis e SQLite.
- O EXE portátil x64 extraído do ZIP passou na mesma suíte, com a troca de chaves limitada a Diffie-Hellman grupo 18 com SHA-512 e a cifra AES-128-CTR. Os quatro arquivos portáteis atualizados passaram na verificação SHA-256. O servidor da captura de tela fica fora da validação em loopback.

## Emulação e algoritmos SSH2 por perfil · 10 de dezembro de 2026

- Oito testes Rust passaram. A migração preservou um perfil e sua chave de host num banco de versão 1. O servidor em loopback recebeu o tipo VT100 e as dimensões iniciais de 132 colunas por 30 linhas. A suíte verificou também as cinco cifras AES pedidas, as quatro variantes de MAC SHA-2 e os dois algoritmos de assinatura RSA com SHA-2.
- Três testes Playwright no Edge passaram. A interface exibiu o padrão Xterm de 256 cores, o tamanho inicial de 80 por 24, 500 linhas de histórico e a consulta da política SSH2. Para um perfil existente, o pedido de abertura usou o tipo e as dimensões salvos.
- O portátil x86 extraído do ZIP passou via WOW64 com um servidor de teste restrito a ECDH P-384, AES-128-GCM e chave de host RSA com SHA-256. O servidor recebeu `xterm-256color` com 80 colunas por 24 linhas. A saída usou a cor indexada ANSI 196, renderizada no WebView2. O teste também reabriu o perfil salvo e conferiu o limite de histórico editado.
- O portátil x64 extraído do ZIP passou com um servidor de teste restrito a Diffie-Hellman grupo 18 com SHA-512, AES-192-CTR, HMAC-SHA-512-EtM e chave de host RSA com SHA-512. O servidor recebeu `vt100` com 132 colunas por 30 linhas. As duas edições completaram os desafios de senha e OTP, e os quatro arquivos portáteis atualizados passaram na verificação SHA-256.

## Compatibilidade com OpenSSH legado · 10 de dezembro de 2026

- O diagnóstico com OpenSSH confirmou que o gateway informado usa OpenSSH 5.3 e oferece `ssh-rsa` e `ssh-dss` para assinar com a chave de host. As opções de integridade são `hmac-sha1` e `hmac-ripemd160`. Com RSA/SHA-1 e HMAC-SHA1, foi possível concluir a troca de chaves DH com SHA-256 usando AES-256-CTR.
- O portátil x64 negociou com o próprio gateway após confirmar a compatibilidade e mostrou o mesmo fingerprint SHA-256 observado no diagnóstico com OpenSSH. O teste foi encerrado nessa tela antes de autenticar.
- Nove testes Rust e três testes Playwright passaram. O teste Rust com um servidor legado verificou cancelamento, autorização, pinagem SHA-256, autenticação e recusa de uma chave divergente. Os quatro portáteis passaram na verificação SHA-256.
- Os executáveis extraídos dos ZIPs x86 e x64 completaram senha e OTP em um servidor de teste SSH restrito a `ssh-rsa`, `hmac-sha1` e AES-128-CTR. O x86 rodou via WOW64. Os testes também verificaram o terminal e os perfis SQLite.

## Personalização do terminal · 10 de dezembro de 2026

- Dois testes Vitest e três testes Playwright passaram. O teste da interface confirmou a paleta, o destaque de uma frase na saída, a ocultação e reordenação de botões, a inserção de texto, a recusa de atalhos duplicados e a persistência das preferências.
- O executável x86 extraído do ZIP passou via WOW64. A suíte conferiu a paleta creme, a cor personalizada, o destaque no resultado do PowerShell, a inserção de texto, a busca pelo novo atalho e a persistência após recarregar o WebView2.
- O executável x64 extraído do ZIP passou na mesma suíte e também completou uma conexão SSH local com a opção de compatibilidade, senha e OTP. As duas versões foram disponibilizadas em `artifacts/personalizacao/` e os quatro arquivos passaram na conferência SHA-256.

## Clonagem SSH, grupos de botões e importação de destaques · 10 de dezembro de 2026

- Nove testes Rust passaram. Um servidor SSH em loopback recebeu um segundo canal sem uma nova tentativa de autenticação. O canal clonado continuou trocando dados após o fechamento da sessão original.
- Três testes Vitest e três testes Playwright passaram. A validação confirmou grupos persistentes, troca de botões por grupo, criação direta no rodapé e aplicação de cores a palavras inteiras e a entradas importadas de INI.
- O portátil x86 extraído do ZIP passou via WOW64 com um servidor SSH legado local. A guia clonada abriu sem solicitar credenciais e continuou recebendo saída depois de fechar a guia original.
- O portátil x64 extraído do ZIP passou na mesma suíte. As duas arquiteturas também passaram na importação de entradas literais de `Cisco Words.ini` pelo diálogo nativo de destaques. Os quatro arquivos em `artifacts/guias-e-grupos/` passaram na conferência SHA-256.

## Botões Send String e scripts · 10 de dezembro de 2026

- Cinco testes Vitest, três testes Playwright e nove testes Rust passaram. A suíte cobriu interpretação de escapes, ordem das pausas, configuração do botão e regressões de transporte.
- Os portáteis x86 e x64 extraídos dos ZIPs passaram no Windows 10 x64. O x86 foi verificado via WOW64. O botão Send String enviou um Enter real ao PowerShell. Os botões Python e VBScript executaram arquivos com espaços no caminho e exibiram os resultados em guias locais separadas.
- Os SHA-256 dos dois executáveis e dos dois ZIPs foram verificados.

## Continuação de linhas no Send String · 10 de dezembro de 2026

- Oito testes Vitest e três testes Playwright passaram. Os testes do Send String reproduziram a regressão com quebras LF e CRLF e verificaram a preservação de barras invertidas escapadas.
- Os portáteis x86 (via WOW64) e x64 extraídos dos ZIPs enviaram dois valores fictícios na ordem esperada para prompts interativos do PowerShell. A execução local de VBScript e Python também passou.
- Os SHA-256 dos dois executáveis e dos dois ZIPs foram verificados.

## Comparar texto entre guias · 10 de dezembro de 2026

- Dez testes Vitest, três testes Playwright e nove testes Rust passaram. Os testes de comparação cobriram o alinhamento, alterações dentro da linha, ANSI RGB e de paleta e caracteres largos em linhas que quebram.
- Os portáteis x86 (via WOW64) e x64 abriram uma janela de comparação separada com duas sessões locais, inclusive uma guia oculta. A verificação cobriu a navegação entre diferenças, a cor do fundo, a paleta ANSI e o destaque por palavra. A captura continuou disponível após fechar as duas guias.
- Os SHA-256 dos dois executáveis e dos dois ZIPs foram verificados.

## Menu Janela e organização de sessões · 10 de dezembro de 2026

- Dez testes Vitest e quatro testes Playwright passaram. A verificação com três sessões cobriu a posição dos painéis nos mosaicos e na cascata, minimizar, maximizar, restaurar, ativar pela lista, reunir grupos e guardar o modo selecionado.
- Os portáteis x86 (via WOW64) e x64 alternaram entre guias, mosaicos e cascata com duas sessões PowerShell. Os históricos permaneceram acessíveis para comparação.
- Os SHA-256 dos dois executáveis e dos dois ZIPs foram verificados.

## Destaques, atalhos e automação da sessão · 11 de dezembro de 2026

- Doze testes Vitest passaram. As verificações Playwright cobriram os cinco cenários do aplicativo, incluindo a correspondência de nomes de interfaces, tecla mapeada com espera por saída e envio periódico de um espaço literal.
- O roteiro de monitoramento foi inspecionado para identificar as chamadas `crt` que usa. Os testes executaram roteiros fictícios em terminais locais.
- Os portáteis x86 via WOW64 e x64 passaram no teste Telnet em loopback. Ambos enviaram a segunda parte de um Send String após receber o prompt, executaram um VBScript mapeado na guia existente, gravaram a saída capturada e enviaram um espaço periódico. O x64 também passou no cancelamento de um script que aguardava saída.
- Os SHA-256 e a correspondência entre o executável direto e o conteúdo do ZIP foram verificados para as duas arquiteturas.

## Destaques no histórico e login por Send String · 11 de dezembro de 2026

- Quinze testes Vitest e seis Playwright passaram. A suíte cobriu a rolagem pela barra do terminal, a edição de regras recolhidas, a janela de configurações arrastável e a espera pelos prompts de login.
- A importação de `Cisco Words.ini` leu 84 regras, 75 delas como regex, sem descartar entradas.
- Os portáteis x64 e x86 (via WOW64) passaram em um teste nativo no WebView2. Ambos preservaram as cores após arrastar a barra de rolagem, aplicaram um padrão com lookbehind, mantiveram o botão de fechar visível após rolar as configurações e aguardaram dois prompts Telnet em loopback com 1,4 segundo de atraso por prompt e credenciais fictícias.
- Os quatro arquivos em `artifacts/destaques-e-rolagem/` passaram na conferência SHA-256. O executável de cada ZIP corresponde ao arquivo distribuído separadamente.

## Atalhos do terminal e scripts · 14 de dezembro de 2026

- Dezessete testes Vitest e sete Playwright passaram. A suíte verificou cópia por teclado, colagem com confirmação para várias linhas e o envio de Ctrl+C ao terminal sem seleção.
- O teste Telnet com dados fictícios verificou a espera pelos dois prompts e a interrupção da sequência quando o servidor voltou a pedir o usuário.
- As 33 rotinas de `Bloqueio_MAC_v1.5.2.vbs` passaram pela análise de sintaxe. A verificação compilou as declarações de procedimento sem executar nenhuma rotina do arquivo.
- Os executáveis portáteis x64 e x86 via WOW64 passaram nos testes nativos de botões VBScript e Python, em guias locais e na sessão ativa. Ambos enviaram a sequência Telnet em loopback sem Enters extras.
- Os SHA-256 dos quatro arquivos em `artifacts/atalhos-e-scripts/` passaram na conferência. Cada ZIP contém o mesmo executável distribuído separadamente.

## Teclado e destaques de prompts · 14 de dezembro de 2026

- Dezenove testes Vitest passaram, incluindo padrões importados com âncoras, rótulos de login em várias palavras e hostnames terminados em `>` e `]`.
- Oito testes Playwright passaram, incluindo a configuração das teclas, o retorno do foco ao terminal e as cores dos prompts na interface.
- Os portáteis x64 e x86 via WOW64 editaram e executaram um comando de teste no PowerShell usando Backspace, Delete, Home, End e setas. Em Telnet local, ambos enviaram os códigos esperados nos modos automático e configurável e responderam à troca de modo pedida pelo terminal.
- Os testes nativos importaram as 84 regras de `Cisco Words.ini` e verificaram as cores dos prompts de usuário, senha e hostname. Os quatro arquivos em `artifacts/teclado-e-prompts/` passaram na conferência SHA-256, e cada ZIP contém o mesmo executável distribuído separadamente.

## Preferências por servidor e recorte da comparação

- Vinte e um testes Vitest passaram, incluindo a seleção de até 700 linhas lógicas ao vivo e no histórico rolado, além da resolução de regras de destaque que disputam o mesmo trecho.
- Nove testes Playwright passaram, incluindo Backspace alternativo, persistência por endereço e porta, reativação do envio periódico após recarregar e remoção da configuração salva.
- Os portáteis x64 e x86 via WOW64 enviaram Telnet EC e Backspace alternativo a um servidor em loopback, restauraram o envio periódico na mesma porta e mantiveram uma segunda porta independente. A comparação exibiu exatamente 700 linhas e os destaques foram aplicados sem cores concorrentes. Os quatro arquivos de distribuição passaram na conferência SHA-256.

## Comparação entre prompts

- Vinte e cinco testes Vitest passaram. A cobertura incluiu prompts com `< >`, `[ ]` e `#`, prompts quebrados visualmente, cores do terminal, comandos colados ao prompt, recortes maiores que 700 linhas e o uso do histórico quando ele não contém o par de prompts.
- Dez testes Playwright passaram, incluindo a comparação de duas guias com prompts diferentes e o recorte independente em cada uma.
- Os portáteis x64 e x86 via WOW64 compararam 723 linhas entre prompts em sessões Telnet locais. Os testes confirmaram a preservação das cores ANSI e a exclusão da saída anterior ao início e posterior ao fim. Os quatro arquivos em `artifacts/comparacao-por-prompt/` passaram na conferência SHA-256.
