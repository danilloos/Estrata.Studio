/**
 * Carga da superfície topográfica inteira (todo ponto e toda face de um LandXML). Nesta versão só mede:
 *
 *   npm run superficie:carga -- --arquivo levantamento.xml --dry-run [--fuso 24 --hemisferio S] [--datum "<texto>"]
 *
 * Lê o arquivo em fluxo (uma <Surface> por vez na memória) e escreve o relatório de tamanho: pontos, faces, blocos de 100 m,
 * bytes, repetição e ladrilhos. Não abre banco nem S3. Sem --dry-run recusa (a carga no banco é a fatia seguinte).
 * A lógica está em `superficie-comando.ts`; o leitor, em `superficie-fluxo.ts`.
 */
import { createReadStream } from "node:fs";
import { executar } from "./superficie-comando";

executar(process.argv.slice(2), {
  abrirFluxo: (c) => createReadStream(c, { highWaterMark: 1 << 20 }),
  saida: (m) => console.log(m),
  erro: (m) => console.error(m),
}).then(
  (codigo) => process.exit(codigo),
  (err: Error) => {
    console.error(`Falha inesperada: ${err.message}`);
    process.exit(1);
  },
);
