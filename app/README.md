# Aplicativo (Next.js 16)

Frontend e servidor do PaviTrack.Studio. Visão geral e mapa do repositório: [`../README.md`](../README.md). Regras de código e verificações: [`../CONTRIBUTING.md`](../CONTRIBUTING.md) e [`../docs/desenvolvimento.md`](../docs/desenvolvimento.md). Instalação: [`../docs/instalacao.md`](../docs/instalacao.md).

```bash
npm ci
cp .env.example .env.local   # preencha com valores de um ambiente de desenvolvimento, nunca de produção
npm run dev                  # http://localhost:3000
```

O aplicativo precisa de banco, login e API de dados para funcionar de verdade. Os testes (`npx vitest run --pool=forks`) não precisam de nenhum serviço.

As variáveis de ambiente estão documentadas em [`../docs/configuracao.md`](../docs/configuracao.md); o modelo, só com nomes e valores fictícios, está em [`.env.example`](.env.example).

## Estrutura

```
app/                  rotas (grupos: (auth), (obras), (operacao), (concessao), (admin)), api/, middleware
components/           ui/ (peças sem regra de negócio) e uma pasta por assunto
lib/
  domain/             cálculo puro (normas, fórmulas, catálogos de fichas)
  <assunto>/          actions.ts, queries.ts, schema.ts, status.ts por assunto
  neon/               login, sessão e arquivos
  db/                 classificação de erro do banco por SQLSTATE
  hooks/, form/       peças compartilhadas
public/               ícones, fontes e modelos
scripts/              scripts de implantação e de conferência
```
