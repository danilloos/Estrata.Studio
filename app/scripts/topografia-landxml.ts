/**
 * Carga da topografia do perfil de um eixo a partir de LandXML: traçado (alinhamentos) + superfície do terreno (TIN).
 * A cota sai da SUPERFÍCIE, amostrada ao longo do eixo a cada 20 m (--passo). A superfície é lida em fluxo (arquivos de
 * centenas de MB): só ficam na memória os triângulos a até --faixa (60 m) do eixo.
 *
 *   TOPOGRAFIA_DATABASE_URL="postgresql://…" npm run topografia:landxml -- \
 *     --tracado tracado.xml --superficie tn-01.xml --superficie tn-02.xml \
 *     --projeto <uuid> --eixo <uuid> --admin <uuid> \
 *     --justificativa "Carga da topografia do projeto" --referencia "tracado.xml sha256:…" \
 *     --datum "SIRGAS 2000" --data-levantamento 2026-01-15 --saida ./saida [--dry-run]
 *
 * Em duas etapas (arquivos num servidor sem banco): `--extrair <pontos.json>` (sem banco) e depois `--pontos <pontos.json>` (com banco).
 * Se mais de --max-fora % (padrão 5) dos pontos forem recusados pelo banco, não grava (código 3). Ver o texto de uso do comando.
 *
 * --eixo pode repetir (levantamento que cobre vários eixos): cada ponto vai para o eixo que o aceita mais perto e os eixos
 * são gravados na mesma transação; sai também `topografia-resumo.json` na pasta --saida.
 * Sem --dry-run, SUBSTITUI a topografia de cada eixo que recebeu pontos (o lote de cada eixo vai de uma vez).
 * A conexão é SÓ a de TOPOGRAFIA_DATABASE_URL (dono do banco); nada aponta para produção por padrão. A lógica está em
 * `topografia-comando.ts`; o modo de agir em nome do administrador, em `topografia-banco.ts`.
 */
import { createReadStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { abrirBancoPostgres } from "./topografia-banco";
import { executar } from "./topografia-comando";

executar(process.argv.slice(2), {
  env: process.env,
  lerArquivo: (c) => readFile(c, "utf8"),
  abrirFluxo: (c) => createReadStream(c, { highWaterMark: 1 << 20 }),
  gravarArquivo: async (c, t) => {
    await mkdir(dirname(c), { recursive: true });
    await writeFile(c, t, "utf8");
  },
  abrirBanco: abrirBancoPostgres,
  saida: (m) => console.log(m),
  erro: (m) => console.error(m),
}).then(
  (codigo) => process.exit(codigo),
  (err: Error) => {
    console.error(`Falha inesperada: ${err.message}`);
    process.exit(1);
  },
);
