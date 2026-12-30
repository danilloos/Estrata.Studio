/**
 * Carga da superfície topográfica inteira (todo ponto de um LandXML), um arquivo por vez.
 *
 *   medir:    npm run superficie:carga -- --arquivo levantamento.xml --dry-run [--fuso 24 --hemisferio S] [--datum "<texto>"]
 *   carregar: npm run superficie:carga -- --arquivo levantamento.xml --superficie <uuid> --admin <uuid> --datum "<texto>" --fuso 24 --hemisferio S
 *
 * Com `--dry-run` lê o arquivo em fluxo e escreve o relatório de tamanho; não abre banco nem armazenamento. Sem ele, registra o arquivo,
 * envia o original comprimido (.gz) ao armazenamento, grava os blocos de 100 m em lotes e conclui a fase de blocos (o relevo de 1 m vem
 * em fatia posterior). Variáveis: `TOPOGRAFIA_DATABASE_URL` (conexão do dono do banco, a mesma da topografia) e `STORAGE_S3_*` (as
 * mesmas das fotos e anexos). Rodar de novo o mesmo comando continua de onde parou.
 * `--concluir-sem-relevo` (só na carga real) fecha o arquivo com zero ladrilhos: ele fica `completo` e legível, sem o relevo de 1 m.
 * A casca de Node está em `superficie-comando.ts`; o leitor, a validação e a sequência da carga, em `lib/domain/superficie/` (`fluxo.ts`, `validacao.ts`, `carga.ts`); o banco, em `superficie-banco.ts`.
 */
import { createReadStream } from "node:fs";
import { abrirArmazenamentoS3 } from "./superficie-armazenamento";
import { abrirBancoSuperficie } from "./superficie-banco";
import { executar } from "./superficie-comando";

executar(process.argv.slice(2), {
  abrirFluxo: (c) => createReadStream(c, { highWaterMark: 1 << 20 }),
  urlBanco: process.env.TOPOGRAFIA_DATABASE_URL,
  abrirBanco: abrirBancoSuperficie,
  abrirArmazenamento: () => abrirArmazenamentoS3(),
  saida: (m) => console.log(m),
  erro: (m) => console.error(m),
}).then(
  (codigo) => process.exit(codigo),
  (err: Error) => {
    console.error(`Falha inesperada: ${err.message}`);
    process.exit(1);
  },
);
