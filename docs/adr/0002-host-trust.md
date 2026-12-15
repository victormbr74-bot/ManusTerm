# ADR 0002 · Confiança SSH

**Aceita em 7 de dezembro de 2026.**

Guardar SHA-256 por endereço normalizado e porta. A primeira tentativa observa e rejeita uma chave desconhecida. A nova tentativa requer confirmação do mesmo valor e grava mediante transação. Uma chave diferente falha independentemente da aprovação enviada no IPC. Rotação assistida e importação segura ficam previstas em tarefa própria.

O identificador DNS é armazenado como digitado após normalização. Dois nomes DNS que resolvem para o mesmo dispositivo possuem decisões de confiança distintas. O usuário confirma identidade por uma fonte confiável antes de iniciar autenticação.
