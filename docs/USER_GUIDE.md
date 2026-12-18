# Guia do usuário

## Terminal e sessões

- Abra **Terminal local** ou escolha um shell no menu ao lado do botão de nova aba.
- Use **Conexão rápida** para SSH2 ou Telnet. Para SSH2, informe host (IPv4, IPv6 literal ou DNS), porta e usuário. A opção **Automática** abre o terminal, mostra o aviso do servidor quando houver e apresenta os campos solicitados por ele, incluindo senha e OTP. Se a sua conta usa chave pública, selecione **Chave SSH** e informe o caminho absoluto da chave.
- No primeiro acesso SSH, compare o SHA-256 mostrado com um valor confiável obtido fora do aplicativo e confirme somente se forem iguais. Um fingerprint alterado interrompe a conexão.
- Para Telnet, confirme conscientemente o uso de texto claro. O servidor pode ecoar a entrada e controlar a sessão de login.
- Para salvar metadados, use **Novo perfil** e indique a pasta como `Laboratório/Switches`. Um clique no perfil SSH abre a aba com o host, a porta e o usuário do perfil. Ações de editar e excluir ficam junto ao item. A senha e o OTP são enviados apenas na resposta ao servidor e ficam fora do perfil e do histórico do terminal.
- Em **Editar perfil → Emulação**, selecione **Xterm · ANSI de 256 cores** para anunciar `xterm-256color`. Também é possível anunciar `xterm` ou `vt100` para compatibilidade com o servidor. Os três perfis usam o renderizador xterm.js. Defina linhas, colunas e tamanho do histórico. Novos perfis SSH começam em 24 linhas por 80 colunas e têm 100.000 linhas de histórico; o máximo é 200.000 (o SecureCRT vai até 128.000). Históricos grandes usam mais memória por guia. A sessão acompanha o tamanho da aba após conectar. [Sequências suportadas pelo xterm.js](https://xtermjs.org/docs/api/vtfeatures/)
- **Algoritmos SSH2** mostra a política padrão do cliente, incluindo AES-CTR de 128, 192 e 256 bits, AES-GCM de 128 e 256 bits, integridade HMAC-SHA-256 e HMAC-SHA-512 com as variantes EtM, além de Ed25519, ECDSA e RSA com SHA-256 ou SHA-512 para chaves do servidor. A compressão fica desativada. [Especificações SSH do OpenSSH](https://www.openssh.org/specs.html)
- O ManusTerm tenta negociar com os algoritmos modernos primeiro. Se o servidor exigir RSA com SHA-1 ou HMAC-SHA1, o primeiro acesso informa isso na confirmação do fingerprint. Com o fingerprint já salvo e correspondente à chave recebida, o ManusTerm segue para a autenticação solicitada pelo servidor. [Compatibilidade com servidores SSH legados](https://www.openssh.org/legacy.html)
- Selecione outra aba ou use **Dividir em colunas** ou **Dividir em linhas**. O app mostra um segundo terminal existente quando possível e abre o shell padrão quando necessário.
- Em uma sessão SSH conectada, clique com o botão direito na guia ou abra o menu **Terminal** e selecione **Clonar sessão em nova guia**. O servidor abre um shell independente na mesma conexão autenticada. Cada guia pode ser fechada separadamente. O servidor precisa permitir mais de um canal na mesma conexão. [Protocolo de conexão SSH](https://www.rfc-editor.org/rfc/rfc4254.html)

- Para renomear uma guia, dê um clique duplo no nome, pressione **F2** com a guia selecionada ou clique com o botão direito e escolha **Renomear guia**. **Enter** confirma e **Esc** cancela. Nos modos de mosaico e cascata, dê um clique duplo no título do painel. **Reconectar** mantém o nome escolhido.

### Importar do SecureCRT

Abra **Arquivo → Importar do SecureCRT…** ou o ícone de importação no painel **Sessões**.

- **Botões**: selecione `ButtonBarV5.ini` ou `ButtonBarV3.ini` da pasta `VanDyke\Config`. Cada barra vira um grupo de botões com o mesmo nome; desmarque as barras que não quiser trazer. Botões **SEND** viram **Enviar string** com `\r`, `\p` e as quebras de linha convertidas. Botões **RUN** com `.vbs` ou `.py` viram ações de script; se o caminho usa `${VDS_USER_DATA_PATH}`, informe a pasta correspondente para gerar o caminho absoluto. Funções de menu e scripts de outros tipos aparecem como ignorados. Importar o mesmo arquivo de novo não duplica botões.
- **Sessões**: selecione a pasta `Config\Sessions` para manter as subpastas, ou arquivos `.ini` avulsos. SSH2 e Telnet viram perfis com endereço, porta, usuário, emulação, linhas, colunas e histórico (mantido como no SecureCRT, até 200.000 linhas). `Default.ini`, `__FolderData__.ini`, outros protocolos e perfis já existentes ficam de fora. Senhas salvas não são importadas.
- Com **selecionar o grupo de botões definido no SecureCRT** marcado, abrir a sessão seleciona o grupo da barra configurada nela (`User Button Bar Name`).
- Os textos dos botões ficam sem criptografia nas preferências, como no SecureCRT. Use a opção que ignora botões com "senha" ou "password" no nome se não quiser trazê-los.

## Ferramentas

### Mapas de teclado, biblioteca e sessões

- Em **Terminal → Teclado do terminal**, selecione o arquivo **.key** e confira a contagem de mapeamentos antes de ativar. O mapa é aplicado às guias do terminal e pode ser desativado na mesma tela. A importação aceita strings, funções de teclado VT, rolagem e navegação entre guias compatíveis. Funções exclusivas de outro programa aparecem na contagem de itens ignorados.
- Abaixo do mapa importado fica a lista de mapeamentos. Clique no lápis para trocar a tecla (clique no campo **Tecla** e pressione a combinação) ou a ação (**Enviar string**, **Executar VBScript**, **Executar Python** ou uma **Função do terminal**), e na lixeira para excluir. **Adicionar mapeamento** cria um novo, e a busca filtra mapas grandes. Sem arquivo `.key`, use **Criar mapa de teclado vazio** para montar um mapa do zero.
- Em **Scripts → Biblioteca de scripts e comandos**, adicione um item com nome, ação e conteúdo. Escolha **Enviar string**, **Inserir texto literal**, **Executar Python** ou **Executar VBScript**. A biblioteca mostra o nome da guia ativa para os comandos que usam o terminal.
- Em **Terminal → Console serial**, selecione ou digite a porta e ajuste velocidade, bits, paridade e controle de fluxo conforme o equipamento.
- Em uma sessão SSH autenticada, abra **Arquivo → Transferência SFTP**. Navegue pela pasta remota e escolha **Enviar arquivo** ou **Baixar**. A transferência usa um canal da conexão SSH da guia selecionada. Escolha nomes livres no destino.
- Em **Arquivo → Iniciar log da sessão**, escolha o arquivo .log ou .txt. O ManusTerm grava a saída exibida a partir desse ponto até **Parar log da sessão** ou até encerrar a guia. O texto recebido pode conter dados mostrados pelo equipamento.
- Em **Editar → Comparar texto**, o ManusTerm abre a janela de comparação com a saída da guia. Se houver só uma guia, cole o segundo texto ou use **Abrir arquivo de texto**. Quando a comparação abrir com duas guias, **Texto ou arquivo** permite usar um arquivo salvo, inclusive um log, no lado direito.

### Aparência e atalhos

Os menus **Arquivo**, **Editar**, **Exibir** e **Terminal** dão acesso às ações principais. A barra lateral abre o painel de sessões, um terminal local ou as configurações. Os botões de busca, copiar, colar, dividir e exportar ficam no rodapé.

Os atalhos padrão são **Ctrl/Cmd+K** para conectar, **Ctrl/Cmd+Shift+T** para shell local e **Ctrl/Cmd+F** para buscar na saída e no histórico da aba ativa. A busca realça as ocorrências, mostra a posição atual e aceita expressão regular. Use **Enter** para avançar, **Shift+Enter** para voltar e **Esc** para fechar.

A confirmação de múltiplas linhas antecede o envio. A exportação grava o texto do buffer em um novo arquivo TXT escolhido em diálogo. O histórico segue o limite do perfil SSH ou o padrão de 4.000 linhas das sessões locais e Telnet. Confira o conteúdo quanto a dados sensíveis.

Com o terminal em foco, **Ctrl+C** copia uma seleção e **Ctrl+V** cola. **Ctrl+Shift+C** e **Ctrl+Shift+V** também funcionam. Use **Ctrl+C** sem seleção para interromper o programa em execução no terminal.

Ao selecionar texto com o mouse, ele já vai para a área de transferência, sem precisar de **Ctrl+C**. Um clique com o botão direito no terminal cola o conteúdo da área de transferência; colagens com várias linhas pedem confirmação, como no **Ctrl+V**. As duas opções ficam em **Configurações → Teclado → Mouse no terminal** e podem ser ligadas ou desligadas separadamente. No macOS, o sistema pode mostrar um botão **Colar** para confirmar a leitura da área de transferência.

Use **Terminal → Teclado do terminal** para ajustar Backspace e Delete. **Backspace neste servidor** salva a escolha para o mesmo endereço, protocolo e porta. Se Backspace não apagar, **Shift+Backspace** testa o outro código. No Telnet direto, a opção **Apagar caractere (Telnet EC)** também envia o comando de edição do protocolo. No modo automático, o Backspace acompanha o modo solicitado pelo terminal, com Ctrl+H como padrão no Telnet direto e DEL nas demais sessões. [RFC 854](https://www.rfc-editor.org/rfc/rfc854.html)

Em **Exibir**, alterne entre tema escuro e claro. Em **Configurações → Aparência**, escolha uma paleta para o terminal ou acompanhe a aparência da interface. **Preto clássico**, **Fundo creme** e **Verde sobre preto** são inspiradas nos esquemas do SecureCRT. Ajuste a cor do texto e do fundo individualmente. **Restaurar cores do tema** reaplica os valores da paleta selecionada.

Abra **Destaques** na lateral ou no menu **Editar** e escolha a cor do texto e do fundo. **Palavra inteira** diferencia `UP` de `BACKUP`. Para colorir nomes de interfaces, marque **Expressão regular (regex)**.

- Gigabit, Gi e Ge usam `\b(?:Gigabit(?:Ethernet)?|Gi|Ge)[0-9]+(?:/[0-9]+)*/?(?:\.[0-9]+)?`.
- Ethernet e Eth usam `\b(?:Ethernet|Eth)[0-9]+(?:/[0-9]+)*/?(?:\.[0-9]+)?`.

Digite o padrão sem as barras delimitadoras. O mecanismo de destaques aceita RE2 e usa PCRE2 para padrões com recursos adicionais, como retroreferências. **Adicionar UP e DOWN** cria os dois destaques literais. **Importar lista .ini** aceita vários arquivos de `VanDyke/Config/Keywords` na mesma seleção e preserva a cor, a opção de maiúsculas e minúsculas e o modo de linha das listas. As regras de expressão aparecem com a indicação **Regex**.

Clique no cabeçalho de uma regra para abrir ou recolher suas opções. **Nome da regra** altera o título exibido. Arraste o cabeçalho da janela **Configurações** para movê-la. O botão **Fechar** fica no cabeçalho enquanto o conteúdo rola.

**Adicionar destaques de prompts** cria regras editáveis para rótulos de usuário e senha e para hostnames em formatos como `SW-01>`, `<SW-01>` e `[SW-01]`. As regras reconhecem o prompt mesmo quando o comando aparece logo depois do hostname. Regex com âncoras ou que dependem de espaços ou do contexto vizinho avaliam a linha inteira, inclusive quando vieram de um INI antigo configurado para avaliar palavra por palavra.

As regras atuam sobre a saída visível da tela principal e o histórico ao rolar. As regex exigem palavra inteira por padrão. Para permitir um trecho interno, desmarque **Palavra inteira** na regra. Quando duas regras disputam o mesmo texto, prevalece o trecho mais longo e a ordem da lista resolve os empates. A saída e os arquivos exportados preservam o texto original. Os programas com tela alternativa, como alguns editores de terminal, usam suas próprias cores. [API do xterm.js](https://xtermjs.org/docs/api/terminal/classes/terminal/)

Na barra inferior, use **Criar grupo** e escolha o grupo no seletor. **Adicionar botão** permite escolher nome, ação, tecla e cor. Para criar uma ação só de teclado, use **Ações → Mapear tecla**. Clique em **Combinação de teclas** e pressione, por exemplo, F6. Edite os mapeamentos em **Configurações → Botões e atalhos**. As novas entradas aparecem no topo.

- **Enviar string** envia a sequência à guia ativa. `\r` e uma quebra de linha no campo enviam Enter. Uma barra invertida no fim da linha continua o texto na linha seguinte. `\p` aguarda um segundo, `\p{2500}` aguarda 2,5 segundos e `\033` envia Escape. Use `\w{Texto do prompt}` para aguardar a saída antes de prosseguir. Em sequências no formato comando Telnet seguido de usuário e senha com pausas, o ManusTerm aguarda os prompts de login antes de enviar cada campo. O envio para após 30 segundos se um prompt esperado não aparecer. [Referência de sequências](https://www.vandyke.com/support/tips/literal-backslash-character-in-send-string-function.html)
- **Executar VBScript** e **Executar Python** usam a guia ativa quando o arquivo chama a API `crt`. Scripts independentes abrem uma guia local. Na guia ativa, a compatibilidade cobre envio, leitura até um ou mais prompts, leitura de regiões da tela, status, pausa e gravação do texto capturado. `WaitForStrings` aceita prompts separados ou em uma lista, com tempo limite opcional. O menu **Scripts** permite selecionar o arquivo e cancelar a execução. O Windows precisa ter o mecanismo VBScript ou o Python 3 disponível, além das dependências usadas pelo arquivo. [Windows Script Host](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/cscript) [Guia de scripts do SecureCRT](https://www.vandyke.com/support/tips/scripting/scripting_essentials.pdf)
- **Inserir texto literal** mantém o comportamento dos botões criados nas edições anteriores. Uma colagem com quebras de linha pede confirmação antes do envio.

Os grupos, botões, atalhos e destaques ficam salvos junto com as outras preferências.

**Ações → Manter sessão ativa** envia um caractere literal, inclusive espaço, após o intervalo configurado sem digitação. Escolha 30, 50, 60 ou 120 segundos ou informe outro intervalo. Em SSH e Telnet, o ajuste é salvo por endereço, protocolo e porta e volta a ser ativado quando a sessão conecta. Para apagar a configuração salva, use **Desativar envio periódico** na mesma caixa.

## Comparar texto entre guias

Abra duas sessões e clique em **Comparar texto** na lateral. A mesma ação está no menu **Editar** e no menu de contexto da guia. Com mais de duas guias, escolha a outra sessão na lista. As colunas seguem a ordem das guias ou dos painéis divididos.

A janela localiza em cada sessão o prompt mais recente até a posição atual e a ocorrência anterior do mesmo prompt. O trecho inclui o comando logo após o primeiro prompt, toda a saída disponível entre os dois e termina no segundo prompt. Em uma sessão sem esse par no histórico disponível, a janela avisa e usa até 700 linhas anteriores. Quando o histórico está rolado, a busca começa na última linha visível. As linhas iguais ficam alinhadas e as alterações são marcadas com − e +. Use as setas no cabeçalho para navegar entre grupos de diferenças. A janela preserva o tema, a cor do texto, as cores ANSI e os destaques configurados. As sessões continuam acessíveis na janela principal. O conteúdo comparado fica em memória até fechar a janela.

## Organizar sessões no menu Janela

- **Guias** mostra uma sessão por vez e mantém as guias acessíveis no topo.
- **Mosaico vertical** põe os painéis lado a lado. **Mosaico horizontal** empilha os painéis. Novas sessões entram no mosaico automaticamente.
- **Cascata** sobrepõe os painéis. Clique no cabeçalho de uma sessão ou escolha-a na lista numerada do menu **Janela** para trazê-la à frente.
- **Grupo único de guias** reúne as duas divisões abertas por **Dividir em colunas** ou **Dividir em linhas** no menu **Ações**. A opção fica disponível quando essa divisão está ativa.

Nos mosaicos e na cascata, os cabeçalhos trazem controles para minimizar, maximizar, restaurar e fechar painéis. Para reabrir um painel minimizado, selecione a sessão na lista do menu **Janela**. O ManusTerm lembra o último modo escolhido.

## Atualizações

Alguns segundos depois de abrir, e depois a cada hora, o ManusTerm consulta a versão mais recente publicada em [Releases do GitHub](https://github.com/victormbr74-bot/ManusTerm/releases). Se houver uma versão nova, o robô ao lado do **+** fica em alerta com o balão **Nova versão X! Clique em mim** e dá um pulinho a cada meio minuto até você olhar; se você escolher **Agora não**, ele avisa de novo na próxima consulta, uma hora depois. O botão ao lado de **ManusTerm** na barra inferior também ganha uma marca. Clique no robô ou nesse botão para abrir a janela com a versão atual, a versão disponível, as novidades e três opções: **Agora não**, **Ignorar esta versão** e **Baixar e atualizar**. O mesmo botão e **Arquivo → Verificar atualizações…** consultam a qualquer momento. A caixa **Verificar atualizações ao iniciar** desliga a consulta automática.

- **Baixar e atualizar** baixa o pacote da mesma edição em uso e confere o SHA-256 com o `SHA256SUMS.txt` publicado na versão. Se não conferir, o arquivo é descartado e nada muda.
- **Portátil do Windows**: o `ManusTerm.exe` é trocado na própria pasta e a nova versão abre sozinha. A pasta `ManusTermData` é mantida.
- **Instalador do Windows** (setup ou MSI): o instalador novo abre em seguida. Se o ManusTerm não reabrir sozinho ao final, abra-o normalmente.
- **macOS** (aplicativo ou portátil): o `ManusTerm.app` é trocado no mesmo lugar e a nova versão abre sozinha. Um app aberto direto da imagem `.dmg` não pode ser atualizado; copie-o antes para **Aplicativos**.
- **Instalar ao fechar** baixa e confere a nova versão sem derrubar as sessões abertas e a instala quando você fechar o ManusTerm; o botão da versão avisa que ela está pronta. **Atualizar agora** fecha o ManusTerm na hora, encerrando as sessões, e reabre a nova versão.
- A janela de versão também mostra o desenvolvedor, Manoel Victor da Costa Barros. Se o GitHub não responder, ela abre mesmo assim, com a versão atual, o motivo e o botão **Tentar de novo**.
- A consulta usa a API pública do GitHub, sem enviar dados do usuário. Ela aceita 60 consultas por hora por endereço, dividido por todos os computadores de uma rede que saem pelo mesmo IP; quando esgota, o ManusTerm lê a versão pela página de Releases e pelo `SHA256SUMS.txt`, sem as notas da versão. É preciso acesso à internet e o `curl` do sistema, presente no Windows 10 1803 ou mais novo e no macOS. O ManusTerm usa o mesmo proxy do sistema que o navegador, inclusive o configurado por script automático de VPN corporativa, responde à autenticação do proxy com o login do Windows e tolera a falta do servidor de revogação de certificados em redes que inspecionam HTTPS. Se ainda assim falhar, a janela de versão mostra o detalhe técnico do erro.

## O robô

O robô ao lado do **+** acompanha você: olha para o mouse, pisca e de vez em quando passeia pela janela e muda de cor. Sem nenhuma sessão ativa ele dorme; com sessão ativa fica acordado e só boceja e dorme depois de 1 minuto sem você usar o teclado ou o mouse. Arrastado para outro lugar, fica assustado e volta andando; depois de um passeio longo no mouse, fica tonto.

- **Um clique**: ele fica em dúvida, consulta o GitHub e responde no balão: "tudo em dia", "não consegui consultar" ou o aviso de versão nova. O balão também lembra que dois cliques o desativam. Com uma versão nova já anunciada, um clique abre a janela de versão.
- **Dois cliques**: ele hiberna, cinza e parado no lugar, até receber dois cliques de novo. A escolha fica salva.
- **Três cliques**: ele pula de felicidade.

De vez em quando, durante o trabalho (em média a cada alguns minutos, nunca enquanto você digita ou com uma janela aberta), ele apronta: pega um elemento da tela, como o logo, um menu, um botão da barra ou da lateral, e o destrói, leva para outro canto ou esconde; ou vai até a seta do mouse e a come. Nada é alterado de verdade: o elemento volta ao lugar ao fim da cena, e a seta volta sozinha em poucos segundos ou na hora, ao clicar ou digitar. Hibernado, ele não apronta.

Ele tem 20 reações:

- **Eventos do terminal**: feliz (conexão pronta), triste (sessão encerrada), com raiva (erro), surpreso (sino ou pergunta do servidor), pensando (consultando atualizações), chorando (atualização que falhou), empolgado e em alerta (nova versão disponível).
- **Por conta própria**: rindo, apaixonado, comemorando, orgulhoso, piscando, curioso (quando o mouse chega perto), confuso, envergonhado, entediado e com sono.
