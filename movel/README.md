# Estrata Campo (aplicativo de campo, Android)

Aplicativo de campo do Estrata: registro de janela de pavimento e de testemunho, com envio quando há sinal. Expo (React Native) com TypeScript. Só Android, por arquivo instalável (sem loja).

Esta pasta tem `package.json` e `package-lock.json` próprios. Bibliotecas só em `movel/node_modules`. O código puro compartilhado com o site vem de `app/lib` pelo apelido `@/lib/*`. A lista do que o aplicativo pode importar e a guarda que a vigia estão em `app/lib/campo/__tests__/pureza_movel.test.ts`.

## Tipos e testes

Precisa de Node 24 (`.nvmrc` da raiz).

```
cd movel
npm ci
npm run tipos
npm test
```

## Chave de assinatura

A chave de assinatura do arquivo instalável NUNCA entra no repositório (nem `.jks`, nem `.keystore`, nem senha). Ela fica guardada no servidor, fora do repositório e da conversa.
