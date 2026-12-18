# Histórico

## Não publicado

- Um clique no robô consulta a atualização: ele fica em dúvida e responde no balão se está tudo em dia, se há versão nova ou se não conseguiu consultar, lembrando que dois cliques o desativam.
- Aviso de versão nova mais visível: balão "Nova versão X! Clique em mim", pulinho a cada meio minuto até ser visto e novo aviso a cada consulta, agora de hora em hora, se a versão foi adiada.

## 0.1.12

- Download da atualização na VPN corporativa: a janela oculta do navegador usa a pasta de dados da edição portátil, e entra um novo caminho pelo próprio Windows (proxy do sistema com PAC e login do Windows) antes do curl. O erro mostra o motivo de cada caminho.

## 0.1.11

- O robô apronta de vez em quando: destrói, carrega para outro canto ou esconde um elemento da tela, ou come a seta do mouse. Tudo volta ao lugar quando a cena termina; a seta volta ao clicar ou digitar. Nunca durante a digitação, com janelas abertas ou hibernado.

## 0.1.10

- Atualizações em redes com proxy por script automático (PAC), como a VPN corporativa: a consulta e o download passam a usar a mesma rede do navegador (WebView2), com o curl como alternativa, que agora também lê o PAC e tenta os proxies dele.

## 0.1.9

- Robô: um clique reage e mostra como desativá-lo, dois cliques o deixam hibernando (cinza e parado, até novos dois cliques) e três cliques o fazem pular de felicidade. A cor muda de tempos em tempos.
- O robô dorme quando não há sessão ativa e, com sessão, só depois de 1 minuto sem teclado ou mouse do usuário. A saída do terminal e o keep-alive não o mantêm mais acordado.

## 0.1.8

- Atualização sem derrubar as sessões: "Instalar ao fechar" baixa e confere a nova versão agora e a instala quando o ManusTerm é fechado. "Atualizar agora" continua disponível.
- A consulta de versões funciona mesmo quando a API do GitHub recusa por limite de consultas (comum em redes com IP compartilhado), lendo a versão pela página de Releases e pelo SHA256SUMS.txt.
- Atualizações em VPN corporativa: o ManusTerm usa o proxy do sistema (inclusive por script automático) com o login do Windows e tolera servidores de revogação de certificado inacessíveis, como o navegador. Erros de rede mostram o detalhe técnico na janela de versão.
- A janela de versão sempre abre, mesmo sem resposta do GitHub, com a versão atual, o motivo e o botão "Tentar de novo", e mostra o desenvolvedor, Manoel Victor da Costa Barros.

## 0.1.7

- Robô redesenhado em blocos, verde-azulado, com 20 emoções: reage aos eventos do terminal e por conta própria, boceja antes de dormir e fica tonto quando é arrastado por muito tempo.
- Avisos de atualização pelo robô: quando há versão nova no GitHub, ele fica em alerta com um balão; um clique abre a janela de versão. A consulta se repete a cada seis horas.
- Botão ao lado de "ManusTerm" e da versão na barra inferior abre a janela com a versão atual e a disponível, com uma marca quando há atualização.

## 0.1.6

- Copiar ao selecionar: o texto selecionado no terminal vai direto para a área de transferência. O botão direito do mouse cola. As duas opções podem ser desligadas em Configurações → Teclado → Mouse no terminal, e os atalhos de teclado continuam funcionando.
- Atualizações pelo GitHub: o ManusTerm avisa quando há versão nova, mostra as novidades e, se o usuário aceitar, baixa o pacote da mesma edição (portátil ou instalador, Windows ou macOS), confere o SHA-256 e atualiza. Também em Arquivo → Verificar atualizações…; a consulta ao iniciar pode ser desligada.

## 0.1.5

- O robô ganhou vida própria: os olhos seguem o mouse e olham em volta sozinhos, ele pisca, faz reações espontâneas e de vez em quando passeia pela janela. Arrastado para outro lugar, reclama e volta andando para o seu lugar. O clique não dispara mais reações.

## 0.1.4

- Histórico do terminal ampliado: até 200.000 linhas (antes 50.000), com 100.000 como padrão para o terminal local e novos perfis. Sessões importadas do SecureCRT mantêm o tamanho original, como 128.000.
- Robô animado ao lado do botão de nova guia: mexe os olhos, dorme sem atividade e reage feliz (conexão pronta), triste (sessão encerrada), com raiva (erro) e surpreso (sino do terminal ou pergunta do servidor). Um clique mostra as reações.
- O menu de shells ao lado do + abre alinhado à direita e não sai mais da tela.

## 0.1.3

- Mapeamentos de teclado importados de arquivos `.key` do SecureCRT podem ser editados, excluídos e adicionados nas configurações de teclado, com busca e captura da tecla. Também é possível criar um mapa vazio.

## 0.1.2

- Guias e painéis podem ser renomeados por clique duplo, F2 ou menu de contexto; o nome é mantido ao reconectar.
- Importação de barras de botões do SecureCRT (`ButtonBarV3.ini`/`ButtonBarV5.ini`) como grupos, com resolução de `${VDS_USER_DATA_PATH}` para scripts.
- Importação de sessões SSH2 e Telnet do SecureCRT (`Config\Sessions\*.ini`) com pastas, terminal e vínculo com o grupo de botões.
- Limites ampliados para 300 botões personalizados e 50 grupos.

## 0.1.1

- Visual minimalista, com guias arredondadas e diálogo de autenticação simplificado.
- Compatibilidade SSH automática para servidores cujo fingerprint já foi verificado.
- Importação de mapas de teclado `.key`, biblioteca de scripts e comandos e menu de edição na barra de botões.
- Console serial, SFTP, logs de sessão e comparação por prompt com texto colado ou arquivos salvos.
- Instaladores macOS e ZIPs portáteis para Apple Silicon e Mac Intel, com perfis e preferências na pasta portátil.

## 0.1.0 · checkpoint de desenvolvimento

- Workspace Tauri com terminal xterm.js, temas e idiomas pt-BR/en.
- Shell local, SSH2 com senha/chave e Telnet com confirmação.
- Perfis SQLite em pastas lógicas e fingerprints SHA-256 por host e porta.
- Abas arrastáveis, divisão em dois painéis, pesquisa e exportação manual de histórico.
- Matriz clean room e infraestrutura inicial de testes, build e empacotamento.
- Instaladores NSIS e MSI para validar Windows x64, SBOMs CycloneDX e manifesto SHA-256.
- Executáveis e ZIPs portáteis para Windows x86 e x64, com perfis e dados do WebView2 ao lado do executável.
- Menus superiores compactos, navegação lateral por ícones e atalhos no rodapé.
- Fundo preto no terminal escuro, cores personalizáveis e busca com realce e contador.
- Perfis SSH abrem a aba diretamente e exibem avisos, senha e OTP conforme a solicitação do servidor.
- Compatibilidade SSH com ECDH NIST, DH com SHA-2 e AES-CTR, com mensagens para falhas de negociação.
- Emulação configurável por perfil SSH com os tipos Xterm 256 cores, Xterm e VT100, dimensões iniciais e histórico.
- AES-128-GCM e consulta das cifras, MACs e assinaturas de chave usadas na negociação SSH2. Assinaturas RSA usam SHA-256 ou SHA-512.
- Tentativa SSH de compatibilidade com RSA/SHA-1 e HMAC-SHA1 mediante confirmação para a conexão, com verificação do fingerprint preservada.
- Paletas de terminal preto clássico, fundo creme e verde sobre preto, com regras de destaque para palavras e frases.
- Barra inferior reorganizável com botões de texto e atalhos de teclado personalizáveis.
- Clonagem de sessões SSH autenticadas em novas guias com shell independente.
- Grupos de botões na barra inferior e acesso direto ao destaque por palavra e à importação de listas INI.
- Ações Send String com escapes de terminal e botões para executar scripts locais VBScript e Python.
- Continuação de linhas nos botões Send String com uma barra invertida no fim da linha.
- Comparação de históricos entre guias em janela independente, com navegação por diferenças e preservação das cores do terminal.
- Menu Janela com guias, mosaicos vertical e horizontal, cascata, grupo único de guias e seleção das sessões abertas.
- Regex nos destaques de texto, mapeamento direto de teclas, Send String com espera por resposta e envio periódico por sessão.
- VBScript com a API crt executado na sessão ativa e reorganização dos menus Ações e Scripts.
- Destaques estáveis ao rolar o histórico, importação de regex das listas VanDyke e regras nomeáveis e recolhidas.
- Janela de configurações arrastável com cabeçalho fixo e espera pelos prompts nas sequências de login Telnet.
- Atalhos de copiar e colar no terminal, compatibilidade de VBScript e Python com a sessão ativa e suporte a múltiplos prompts em `WaitForStrings`.
- Sequências Telnet em várias linhas evitam Enters duplicados e interrompem o envio da senha quando o equipamento volta a pedir o usuário.
- Compatibilidade configurável de Backspace e Delete, com retorno do foco ao terminal após fechar as configurações.
- Destaques prontos para prompts de usuário, senha e hostname e correspondência na linha inteira para regex que precisam de contexto.
- Backspace e envio periódico salvos por servidor, com tecla alternativa e suporte ao comando Telnet Erase Character.
- Comparação limitada às 700 linhas de texto anteriores à posição atual e regras de destaque sem sobreposição, com regex em palavra inteira por padrão.
- Comparação recortada entre as duas ocorrências mais recentes do mesmo prompt em cada sessão, com aviso quando é necessário usar o histórico por linhas.
