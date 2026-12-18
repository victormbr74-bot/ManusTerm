# ADR 0003 · Atualização pelo GitHub Releases

**Aceita em 18 de dezembro de 2026.**

O ManusTerm consulta `releases/latest` do repositório público no GitHub ao iniciar (pode ser desligado) e pelo menu **Arquivo**. A requisição sai do processo Rust pelo `curl` do sistema (Windows 10 1803+ e macOS), com HTTPS obrigatório também nos redirecionamentos; a interface continua sem `connect-src` externo na CSP.

Só são aceitos pacotes cujo endereço é exatamente `https://github.com/<repositório>/releases/download/<tag>/<nome>`, com o tamanho informado pela API e o SHA-256 listado no `SHA256SUMS.txt` da mesma versão. Um arquivo que não confere é apagado antes de qualquer troca.

A troca depende da edição: o portátil do Windows renomeia o executável em uso para `.old`, coloca o novo no lugar e o reabre; a nova instância apaga o `.old` assim que a anterior fecha. Instalações NSIS e MSI executam o instalador novo em modo passivo. No macOS o `.app` novo é extraído ao lado do atual e trocado por renomeação no mesmo volume.

Alternativa considerada: `tauri-plugin-updater`, que exige chave de assinatura própria guardada como segredo do CI e não cobre as edições portáteis. A verificação por SHA-256 protege contra corrupção e contra um arquivo trocado fora da versão, mas não contra quem controle a conta do GitHub; assinar os pacotes (Authenticode, notarização da Apple ou chave do updater) fica como evolução.

**Revisão de 18 de dezembro de 2026.** A API anônima do GitHub aceita 60 consultas por hora por endereço, e uma rede corporativa compartilha esse limite. Quando a API recusa, a tag vem do redirecionamento de `github.com/<repositório>/releases/latest` e a lista de arquivos do `SHA256SUMS.txt` da versão; o tamanho dos pacotes fica desconhecido e a integridade continua garantida pelo SHA-256. A instalação passou a ter duas etapas: preparar (baixar, conferir e, no macOS, extrair) e aplicar. Com **Instalar ao fechar**, o pacote conferido fica guardado em memória e é aplicado no evento de saída do aplicativo, sem reabrir, para que conexões abertas não sejam encerradas pela atualização; as conexões vivem no processo e não sobrevivem a uma troca imediata.
