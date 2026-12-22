import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { executar } from "../superficie-comando";

// Medida de memória e tempo do --dry-run com VÁRIOS arquivos fictícios grandes, lidos um por vez (como o comando faz):
// o pico de memória não pode crescer com o número de arquivos. Pesado: só roda com SUPERFICIE_TESTE_GRANDE=1 (os arquivos
// são criados numa pasta temporária e apagados no fim; nunca vão para o repositório).
// SUPERFICIE_TESTE_GRANDE_LADO (pontos por lado, padrão 548 → ~300 mil pontos por arquivo) e SUPERFICIE_TESTE_GRANDE_ARQUIVOS (padrão 3).
const rodar = process.env.SUPERFICIE_TESTE_GRANDE === "1";
const MB = 1024 * 1024;
const LADO = Number(process.env.SUPERFICIE_TESTE_GRANDE_LADO ?? 548);
const ARQUIVOS = Number(process.env.SUPERFICIE_TESTE_GRANDE_ARQUIVOS ?? 3);
const PASSO = 5; // m
const N0 = 8_000_000;
const E0 = 300_000;
const z = (n: number, e: number) => 100 + 0.01 * (n - N0) + 0.02 * (e - E0);

async function gerar(caminho: string): Promise<void> {
  const w = createWriteStream(caminho, { encoding: "utf8" });
  const escrever = async (s: string) => {
    if (!w.write(s)) await once(w, "drain");
  };
  await escrever('<?xml version="1.0"?>\n<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2"><Surfaces><Surface name="TN"><Definition surfType="TIN"><Pnts>\n');
  let buf: string[] = [];
  for (let i = 0; i < LADO; i++) {
    for (let j = 0; j < LADO; j++) {
      const n = N0 + i * PASSO;
      const e = E0 + j * PASSO;
      buf.push(`<P id="${i * LADO + j + 1}">${n.toFixed(3)} ${e.toFixed(3)} ${z(n, e).toFixed(3)}</P>\n`);
    }
    if (buf.length > 20000) {
      await escrever(buf.join(""));
      buf = [];
    }
  }
  await escrever(buf.join(""));
  await escrever("</Pnts><Faces>\n");
  buf = [];
  for (let i = 0; i < LADO - 1; i++) {
    for (let j = 0; j < LADO - 1; j++) {
      const a = i * LADO + j + 1;
      buf.push(`<F>${a} ${a + LADO} ${a + LADO + 1}</F>\n<F>${a} ${a + LADO + 1} ${a + 1}</F>\n`);
    }
    if (buf.length > 20000) {
      await escrever(buf.join(""));
      buf = [];
    }
  }
  await escrever(buf.join(""));
  await escrever("</Faces></Definition></Surface></Surfaces></LandXML>\n");
  w.end();
  await once(w, "finish");
}

describe.skipIf(!rodar)("superfície grande: --dry-run em fluxo", () => {
  it("mede vários arquivos grandes, um por vez; o pico de memória não cresce com o número de arquivos", async () => {
    const pasta = await mkdtemp(join(tmpdir(), "superficie-grande-"));
    try {
      const arquivos: string[] = [];
      let tamanhoTotal = 0;
      for (let i = 0; i < ARQUIVOS; i++) {
        const a = join(pasta, `superficie-ficticia-${i + 1}.xml`);
        await gerar(a);
        tamanhoTotal += (await stat(a)).size;
        arquivos.push(a);
      }

      global.gc?.();
      const base = process.memoryUsage();
      let pico = base.rss;
      const timer = setInterval(() => {
        pico = Math.max(pico, process.memoryUsage().rss);
      }, 25);
      const porArquivo: { arquivoMB: number; leituraS: number; picoAcumuladoMB: number }[] = [];
      let ultimoRelatorio = "";
      const t0 = Date.now();
      for (const a of arquivos) {
        const t1 = Date.now();
        const saidas: string[] = [];
        const codigo = await executar(["--arquivo", a, "--dry-run"], {
          abrirFluxo: (c) => createReadStream(c, { highWaterMark: 1 << 20 }),
          abrirBanco: async () => {
            throw new Error("abrirBanco não pode ser chamado");
          },
          saida: (m) => saidas.push(m),
          erro: (m) => saidas.push(m),
        });
        expect(codigo).toBe(0);
        ultimoRelatorio = saidas.join("\n");
        expect(ultimoRelatorio).toContain(`pontos: ${(LADO * LADO).toLocaleString("pt-BR")} lidos, 0 inválidos`);
        expect(ultimoRelatorio).toContain(`${(2 * (LADO - 1) * (LADO - 1)).toLocaleString("pt-BR")} válidas`);
        porArquivo.push({
          arquivoMB: +((await stat(a)).size / MB).toFixed(1),
          leituraS: +((Date.now() - t1) / 1000).toFixed(1),
          picoAcumuladoMB: +((pico - base.rss) / MB).toFixed(0),
        });
      }
      clearInterval(timer);

      console.log(
        `MEDIDA-SUPERFICIE ${JSON.stringify({
          arquivos: ARQUIVOS, pontosPorArquivo: LADO * LADO, totalMB: +(tamanhoTotal / MB).toFixed(0), totalS: +((Date.now() - t0) / 1000).toFixed(1),
          rssBaseMB: +(base.rss / MB).toFixed(0), rssPicoMB: +(pico / MB).toFixed(0), acrescimoPicoMB: +((pico - base.rss) / MB).toFixed(0), porArquivo,
        })}`,
      );
      console.log(`RELATORIO-AMOSTRA\n${ultimoRelatorio}`);
      const depoisDoPrimeiro = porArquivo[0].picoAcumuladoMB;
      const aoFim = porArquivo[porArquivo.length - 1].picoAcumuladoMB;
      expect(aoFim).toBeLessThan(depoisDoPrimeiro * 1.5 + 100);
      if (ARQUIVOS > 1) expect(pico - base.rss).toBeLessThan(tamanhoTotal / 2);
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  }, 900_000);
});
