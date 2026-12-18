import type { UpdateEdition } from '../services/desktop';

export const DEVELOPER = 'Manoel Victor da Costa Barros';

export const updateMessages = {
  'pt-BR': {
    menu: 'Verificar atualizações…',
    currentVersion: 'Versão atual', availableVersion: 'Versão disponível', latestInstalled: 'Nenhuma, você já usa a mais recente',
    unknownVersion: 'Não foi possível consultar', developer: 'Desenvolvedor',
    availableTitle: 'Atualização disponível', currentTitle: 'O ManusTerm está atualizado', versionTitle: 'Versão do ManusTerm',
    edition: { windowsPortable: 'Portátil para Windows', windowsSetup: 'Instalador do Windows', windowsMsi: 'Instalador MSI do Windows',
      macApp: 'Aplicativo para macOS', macPortable: 'Portátil para macOS', unsupported: 'Edição sem atualização automática' } satisfies Record<UpdateEdition, string>,
    notes: 'Novidades',
    verifyNote: 'O ManusTerm baixa o pacote do GitHub e confere o SHA-256 publicado na versão. Atualizar agora fecha e reabre o aplicativo.',
    sessionsNote: 'Há sessões abertas. Instalar ao fechar baixa e confere a nova versão agora, sem derrubar as sessões, e a instala quando você fechar o ManusTerm. Atualizar agora encerra as sessões.',
    installerNote: 'O instalador do Windows abre no momento da instalação.',
    notInstallable: 'Esta edição não tem pacote para atualização automática. Baixe a nova versão na página:',
    autoCheck: 'Verificar atualizações ao iniciar',
    later: 'Agora não', skip: 'Ignorar esta versão', installOnExit: 'Instalar ao fechar', installNow: 'Atualizar agora',
    installing: 'Baixando e verificando…', retry: 'Tentar de novo',
    stagedNote: (latest: string) => `A versão ${latest} já foi baixada e conferida. Ela será instalada quando você fechar o ManusTerm.`,
    stagedButton: (latest: string) => `ManusTerm ${latest} pronto: será instalado ao fechar`,
    checking: 'Verificando atualizações…',
  },
  en: {
    menu: 'Check for updates…',
    currentVersion: 'Current version', availableVersion: 'Available version', latestInstalled: 'None, you already have the latest',
    unknownVersion: 'Could not check', developer: 'Developer',
    availableTitle: 'Update available', currentTitle: 'ManusTerm is up to date', versionTitle: 'ManusTerm version',
    edition: { windowsPortable: 'Windows portable', windowsSetup: 'Windows installer', windowsMsi: 'Windows MSI installer',
      macApp: 'macOS app', macPortable: 'macOS portable', unsupported: 'Edition without automatic updates' } satisfies Record<UpdateEdition, string>,
    notes: "What's new",
    verifyNote: 'ManusTerm downloads the package from GitHub and checks the SHA-256 published with the release. Update now closes and reopens the app.',
    sessionsNote: 'Sessions are open. Install on close downloads and checks the new version now, without dropping the sessions, and installs it when you close ManusTerm. Update now ends the sessions.',
    installerNote: 'The Windows installer opens when the update is installed.',
    notInstallable: 'This edition has no package for automatic updates. Download the new version from:',
    autoCheck: 'Check for updates at startup',
    later: 'Not now', skip: 'Skip this version', installOnExit: 'Install on close', installNow: 'Update now',
    installing: 'Downloading and verifying…', retry: 'Try again',
    stagedNote: (latest: string) => `Version ${latest} is downloaded and verified. It will be installed when you close ManusTerm.`,
    stagedButton: (latest: string) => `ManusTerm ${latest} ready: installs on close`,
    checking: 'Checking for updates…',
  },
};
