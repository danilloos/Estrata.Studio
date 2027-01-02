# Roteiro automático de tela

Testa o PaviTrack.Studio pela tela, num navegador de verdade (Playwright + Chromium), contra uma pilha de servidor próprio recém-criada. Roda sozinho no GitHub (job "Roteiro de tela" em `.github/workflows/verificacao.yml`) e também no seu computador. Só usa dados fictícios. Não depende de `app/`: tem `package.json` e lockfile próprios.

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

## Semente de campo e ficha

Os casos 07 a 09 (descarga, lotes, foto e ficha de umidade) precisam de obra com contrato, trecho, etapa, usina, caminhão e saídas de carga. Montar isso pela tela pede o assistente de implantação inteiro, então o roteiro usa `lib/semente.ts` (`semearCampo`) e `semente/campo.sql`:

- Pela tela: cliente novo, administrador, obra (com o campo "Contrato") e as pessoas por papel (apontador, segundo apontador, gestor, operador), cada uma ativando a conta pelo link do correio de teste.
- Pelo banco da pilha, como dono do banco (`docker exec estrata_e2e_db psql -U postgres`, sem tocar em nenhum outro banco): cadastro de apoio por `INSERT` (trecho, marcos da malha, etapa, usina, dois traços, termômetro, empreiteira, caminhão com 3 fotos e motorista) e, nas funções do próprio banco, `abrir_lote` (2 lotes), `registrar_saida` (como o administrador do cliente) e `registrar_descarga` (como o apontador 1, que abre a aplicação). Nada de linha crua em tabela de movimento.
- Cada execução cria cliente, obra, código de usina e códigos de carga novos (o código da usina é único no banco inteiro, por isso é sorteado). Parâmetros: `cargas` (saídas, lotes alternados A, B, A...) e `previas` (quantas já descarregadas, todas na mesma aplicação).
- No celular de teste (`entrarNoCelular`): GPS fixo em cima do trecho, aviso de localização já visto, sem `getUserMedia` (a foto entra por arquivo, de forma estável). A foto fictícia é desenhada no próprio navegador.

## Contratos (caso 43)

O caso `casos/43-contratos.spec.ts` usa `semearCampo` com gestor e operador e só acrescenta ao banco da pilha uma segunda empreiteira fictícia (`consultarBanco`), para existir um contrato que a pessoa da empresa não pode ver. O resto vai pela tela: o gestor cria o contrato com dois serviços e um aditivo, importa uma planilha de preços com data-base nova (gerada no próprio caso por `lib/xlsx_minimo.ts`, sem arquivo no repositório) e confere o histórico de preços; o administrador liga uma pessoa Visualizador à empresa pela ficha dela; essa pessoa vê só o contrato da empresa, sem botões de escrita. O operador não tem o item Contratos no menu, é recusado pelo endereço direto e não vê o campo de valor ao lançar produção (o gestor vê).

Só roda contra a pilha de ensaio (`estrata_e2e`); não use contra outra pilha.

Regras ao escrever caso novo: sem esperas fixas (espere por estado); nome em português dizendo a regra; mensagem de falha dizendo o que esperava; só dados fictícios.
