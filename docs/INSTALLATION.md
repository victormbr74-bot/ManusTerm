# Instalação

## Windows portátil

| Sistema | Executável direto | Arquivo ZIP |
|---|---|---|
| Windows de 32 bits ou Windows x64 com WOW64 | `ManusTerm-Portatil-x86.exe` | `ManusTerm-Portatil-x86.zip` |
| Windows x64 | `ManusTerm-Portatil-x64.exe` | `ManusTerm-Portatil-x64.zip` |

As edições portáteis ficam em `artifacts/`. Execute o EXE diretamente ou extraia todos os arquivos do ZIP e abra `ManusTerm.exe`. Use uma pasta gravável. Perfis, fingerprints SSH e preferências ficam em `ManusTermData`, ao lado do executável. Para transferir o ambiente, feche o ManusTerm e copie a pasta junto com o EXE.

Use Windows 10 22H2 ou Windows 11 na arquitetura aplicável, com o Microsoft Edge WebView2 Evergreen Runtime disponível. O runtime pode ser obtido separadamente no site da Microsoft. [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) · [Compatibilidade x86 via WOW64](https://learn.microsoft.com/windows/win32/winprog64/running-32-bit-applications)

## Instaladores

Windows utiliza os pacotes locais NSIS (`-setup.exe`) ou MSI quando disponíveis. Verifique SHA-256 com `Get-FileHash -Algorithm SHA256 <arquivo>`. O instalador padrão depende do WebView2.

Neste checkpoint, o build local gerou `artifacts/ManusTerm-Setup-x64.exe` e `artifacts/ManusTerm-x64.msi`. O manifesto `artifacts/SHA256SUMS.txt` lista os hashes dos artefatos Windows, incluindo as versões portáteis. A assinatura digital está pendente. [Resultados Windows](TEST_RESULTS.md)

macOS utiliza `.app` e `.dmg`. A distribuição pública deve passar pelo fluxo de assinatura Developer ID e notarização antes da validação de instalação via Gatekeeper. Confira os artefatos com procedência e os resultados por arquitetura. [Build Windows](BUILD_WINDOWS.md) · [Build macOS](BUILD_MACOS.md) · [Checklist](RELEASE_CHECKLIST.md)

## macOS portátil

Use `ManusTerm-Portatil-macOS-arm64.zip` em Apple Silicon ou `ManusTerm-Portatil-macOS-x64.zip` em Mac Intel. Extraia a pasta inteira para um local gravável e abra `ManusTerm.app` dentro dela.

O aplicativo cria `ManusTermData` ao seu lado com os perfis, fingerprints SSH e preferências. Para mover o ambiente, feche o aplicativo e transfira a pasta inteira. Revise os caminhos absolutos de scripts e chaves que estiverem fora dela.

Os pacotes macOS desta versão usam assinatura ad hoc. A notarização pública pela Apple exige credenciais de desenvolvedor. [Assinatura macOS no Tauri](https://v2.tauri.app/distribute/sign/macos/)
