import { describe, expect, it } from 'vitest';
import { errorMessage } from './locales/messages';

describe('error messages', () => {
  it('shows the network detail that comes with an update error', () => {
    expect(errorMessage('updateCheck', 'pt-BR')).toMatch(/^Não foi possível consultar as versões no GitHub/);
    const message = errorMessage('updateCheck: curl: (35) schannel: next InitializeSecurityContext failed', 'pt-BR');
    expect(message).toMatch(/^Não foi possível consultar as versões no GitHub/);
    expect(message).toContain('Detalhe técnico: curl: (35) schannel');
    expect(errorMessage('updateDownload: curl: (7) Failed to connect', 'en')).toContain('Technical detail: curl: (7)');
  });
});
