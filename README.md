# ManusTerm

Terminal desktop para sessões SSH2, Telnet e shells locais. Organize conexões em guias, automatize comandos com botões e atalhos e compare a saída entre dois prompts.

![ManusTerm com uma sessão de laboratório, destaques de interface, botão personalizado e envio periódico ativo](docs/imagens/07-terminal.png)

## Baixar para Windows

Na versão mais recente, escolha x64 para Windows de 64 bits ou x86 para Windows de 32 bits. Extraia o ZIP em uma pasta gravável e abra `ManusTerm.exe`. O aplicativo usa o WebView2 Runtime e salva os perfis e as preferências em `ManusTermData`, ao lado do executável. [Versões para baixar](https://github.com/victormbr74-bot/ManusTerm/releases) · [Guia de instalação](docs/INSTALLATION.md)

## Baixar para macOS

Escolha ARM64 para Apple Silicon ou x64 para Mac Intel. A versão em DMG usa a pasta de dados do macOS. O ZIP portátil traz o aplicativo pronto para extrair e abrir em uma pasta gravável, com perfis e preferências em `ManusTermData` ao lado do aplicativo. [Versões para baixar](https://github.com/victormbr74-bot/ManusTerm/releases) · [Guia de instalação](docs/INSTALLATION.md)

## Passo a passo

Os exemplos das telas usam uma sessão de laboratório com dados fictícios.

### 1. Criar e abrir uma sessão

1. Clique no **+ (Novo perfil)** no painel **Sessões**.
2. Dê um nome ao perfil, escolha **SSH2** ou **Telnet** e informe o endereço e a porta. Em SSH2, informe também o usuário. No exemplo, o perfil **Switch de laboratório** usa `switch-lab.example`, porta `22` e usuário `operador`.
3. Se quiser organizar os perfis em pastas, informe um caminho como `Laboratório/Switches`. Em **Emulação**, você pode ajustar o tipo de terminal, o tamanho e o histórico.
4. Clique em **Salvar** e abra o perfil na barra lateral. No primeiro acesso SSH, confira o fingerprint com o administrador do servidor antes de aceitar a chave. Informe a senha e o OTP se o servidor solicitar.

![Formulário Novo perfil com nome, pasta, protocolo SSH2, endereço, porta, usuário e opções de emulação](docs/imagens/01-sessao.png)

### 2. Configurar botões e atalhos

1. No rodapé, selecione um grupo ou use **Criar grupo**. Clique em **Adicionar botão** e informe o nome.
2. Escolha **Enviar string** para mandar um comando à guia ativa. O exemplo `display interface brief\r` envia o comando seguido de Enter. Também é possível escolher **Inserir texto literal**, **Executar Python** ou **Executar VBScript**.
3. Para usar uma tecla com o botão, clique em **Combinação de teclas**, pressione a tecla desejada, por exemplo **F6**, e salve.
4. Para criar uma ação acessível só pelo teclado, use **Ações → Mapear tecla**. Para editar as ações existentes e mudar a ordem dos botões, abra **Configurações → Botões e atalhos**.

![Criação do botão Consultar interfaces com a ação Enviar string e o atalho F6](docs/imagens/02-botao.png)

![Janela Mapear tecla com F7 configurada para enviar o comando display version](docs/imagens/03-atalho.png)

### 3. Destacar palavras e expressões

1. Abra **Destaques** na barra lateral. Clique em **Adicionar UP e DOWN** para criar regras prontas ou em **Adicionar destaque** para criar uma regra própria.
2. Abra a regra, informe o texto e escolha **Cor do texto**. Use **Palavra inteira** para colorir `UP` como termo isolado.
3. Para um padrão como `GigabitEthernet\d+(?:/\d+)+`, marque **Expressão regular (regex)**. Para trazer regras de outra instalação, use **Importar lista .ini** para arquivos de palavras-chave do SecureCRT.

![Configuração do destaque UP com cor verde e a opção Palavra inteira selecionada](docs/imagens/04-destaques.png)

### 4. Iniciar um script

1. Se o script usa as chamadas `crt` compatíveis, selecione a sessão em que ele deve rodar.
2. Abra **Scripts → Executar Python (.py)** ou **Scripts → Executar VBScript (.vbs)**. Selecione o arquivo na janela do sistema.
3. Um script independente mostra a saída em uma guia local. O ambiente precisa ter Python 3 ou o mecanismo VBScript e as dependências do script.
4. Para reusar um script com um clique ou uma tecla, selecione a ação de script ao criar um botão ou mapear um atalho. Para interromper uma execução em andamento, use **Scripts → Cancelar script**.

![Menu Scripts com as opções Executar VBScript, Executar Python e Cancelar script](docs/imagens/05-scripts.png)

### 5. Manter a sessão ativa

1. Com a sessão conectada, abra **Ações → Manter sessão ativa**.
2. Digite um caractere, por exemplo um espaço, e informe o **Intervalo em segundos**. O exemplo usa `60`.
3. Clique em **Salvar**. O rodapé mostra **Envio periódico ativo**. Em SSH e Telnet, o ajuste fica salvo por endereço, protocolo e porta e volta a valer ao reconectar.
4. Para desligar e remover o ajuste salvo, abra a mesma janela e clique em **Desativar envio periódico**.

![Janela Manter sessão ativa com um espaço e intervalo de 60 segundos](docs/imagens/06-sessao-ativa.png)

## Desenvolvimento

Com Node.js compatível, Rust estável e os pré-requisitos do Tauri instalados, execute na raiz do projeto.

~~~sh
npm ci
npm run tauri -- dev
~~~

- Uso do terminal, personalização e comparação entre prompts. [Guia do usuário](docs/USER_GUIDE.md)
- Pré-requisitos e empacotamento. [Windows](docs/BUILD_WINDOWS.md) · [macOS](docs/BUILD_MACOS.md)
- Arquitetura e validações. [Arquitetura](docs/ARCHITECTURE.md) · [Resultados dos testes](docs/TEST_RESULTS.md)
- Licença. [MIT](LICENSE)
