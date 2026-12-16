# Roteiro automático de tela

Testa o Estrata.Studio pela tela, num navegador de verdade (Playwright + Chromium), contra uma pilha de servidor próprio recém-criada. Roda sozinho no GitHub (job "Roteiro de tela" em `.github/workflows/verificacao.yml`) e também no seu computador. Só usa dados fictícios. Não depende de `app/`: tem `package.json` e lockfile próprios.

## Rodar no servidor local (Linux com Docker)

1. Suba a pilha de ensaio e crie a instalação (leva alguns minutos na primeira vez, por causa da construção das imagens):

   ```bash
   e2e/scripts/pilha.sh subir
   ```

   Ela usa o projeto Docker `estrata_e2e`, só em `127.0.0.1` (portas 4501, 4502 e 4503; mude com `E2E_PORTA`, `E2E_HTTP_PORTA`, `E2E_CORREIO_PORTA` e, se mudar o nome, `E2E_PROJETO`). Não toca em outras pilhas.

2. Instale as dependências do roteiro:

   ```bash
   cd e2e && npm ci
   ```

3. Rode o roteiro. O script usa a imagem oficial do Playwright (mesma versão do pacote), então não precisa instalar navegador:

   ```bash
   scripts/rodar-local.sh                 # todos os casos
   scripts/rodar-local.sh casos/03        # só um arquivo
   scripts/rodar-local.sh -g "último"     # casos cujo nome contém o texto
   ```

   Com Playwright instalado no próprio computador (`npx playwright install chromium`), também serve `E2E_LINK_ADMIN="$(cat .estado/link-admin.txt)" npx playwright test`.

4. Quando um caso falha, a mensagem diz em português o que se esperava e o que apareceu. As capturas e o rastro ficam em `e2e/resultado/`.

5. Derrube a pilha e apague os volumes ao terminar:

   ```bash
   e2e/scripts/pilha.sh derrubar
   ```

## Como é organizado

- `preparar.ts`: ativa a administradora da plataforma (criada por `npm run instalacao:criar`) e guarda a sessão dela.
- `lib/`: ajudantes (login por papel, convite e ativação pelo link do correio de teste, cliente novo por caso, chamada direta à API de dados, leitura da auditoria).
- `casos/`: um arquivo por assunto. Cada caso cria o próprio cliente e as próprias pessoas (nomes únicos), então os casos não dependem uns dos outros e rodam em paralelo.

Regras ao escrever caso novo: sem esperas fixas (espere por estado); nome em português dizendo a regra; mensagem de falha dizendo o que esperava; só dados fictícios.
