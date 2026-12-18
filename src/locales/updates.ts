import type { UpdateEdition } from '../services/desktop';

export const updateMessages = {
  'pt-BR': {
    menu: 'Verificar atualizações…',
    currentVersion: 'Versão atual', availableVersion: 'Versão disponível', latestInstalled: 'Nenhuma, você já usa a mais recente',
    availableTitle: 'Atualização disponível', currentTitle: 'O ManusTerm está atualizado',
    edition: { windowsPortable: 'Portátil para Windows', windowsSetup: 'Instalador do Windows', windowsMsi: 'Instalador MSI do Windows',
      macApp: 'Aplicativo para macOS', macPortable: 'Portátil para macOS', unsupported: 'Edição sem atualização automática' } satisfies Record<UpdateEdition, string>,
    notes: 'Novidades',
    restartWarning: 'O ManusTerm baixa o pacote do GitHub, confere o SHA-256 publicado na versão e fecha para concluir a atualização. As sessões abertas serão encerradas.',
    installerNote: 'O instalador abre em seguida. Se o ManusTerm não reabrir sozinho ao final, abra-o normalmente.',
    notInstallable: 'Esta edição não tem pacote para atualização automática. Baixe a nova versão na página:',
    autoCheck: 'Verificar atualizações ao iniciar',
    later: 'Agora não', skip: 'Ignorar esta versão', install: 'Baixar e atualizar', installing: 'Baixando e verificando…',
    checking: 'Verificando atualizações…',
    available: (latest: string) => `ManusTerm ${latest} disponível.`,
  },
  en: {
    menu: 'Check for updates…',
    currentVersion: 'Current version', availableVersion: 'Available version', latestInstalled: 'None, you already have the latest',
    availableTitle: 'Update available', currentTitle: 'ManusTerm is up to date',
    edition: { windowsPortable: 'Windows portable', windowsSetup: 'Windows installer', windowsMsi: 'Windows MSI installer',
      macApp: 'macOS app', macPortable: 'macOS portable', unsupported: 'Edition without automatic updates' } satisfies Record<UpdateEdition, string>,
    notes: "What's new",
    restartWarning: 'ManusTerm downloads the package from GitHub, checks the SHA-256 published with the release and closes to finish the update. Open sessions will end.',
    installerNote: 'The installer opens next. If ManusTerm does not reopen by itself when it finishes, open it as usual.',
    notInstallable: 'This edition has no package for automatic updates. Download the new version from:',
    autoCheck: 'Check for updates at startup',
    later: 'Not now', skip: 'Skip this version', install: 'Download and update', installing: 'Downloading and verifying…',
    checking: 'Checking for updates…',
    available: (latest: string) => `ManusTerm ${latest} is available.`,
  },
};
