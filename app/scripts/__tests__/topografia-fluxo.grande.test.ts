import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { construirIndice, cotaNoPonto } from "@/lib/domain/landxml";
import { criarFiltroFaixa, lerSuperficieEmFluxo } from "../topografia-fluxo";

// Medida de memória e tempo com superfície fictícia de ~200 MB. Pesado: só roda com TOPOGRAFIA_TESTE_GRANDE=1
// (o arquivo é criado numa pasta temporária e apagado no fim; nunca vai para o repositório).
const rodar = process.env.TOPOGRAFIA_TESTE_GRANDE === "1";
const MB = 1024 * 1024;
const LADO = Number(process.env.TOPOGRAFIA_TESTE_GRANDE_LADO ?? 1310); // 1310 x 1310 pontos ≈ 200 MB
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

describe.skipIf(!rodar)("superfície grande em fluxo", () => {
  it("lê ~200 MB com memória limitada e guarda só a faixa do eixo", async () => {
    const pasta = await mkdtemp(join(tmpdir(), "topografia-grande-"));
    const arquivo = join(pasta, "superficie-ficticia.xml");
    try {
      const t0 = Date.now();
      await gerar(arquivo);
      const tamanho = (await stat(arquivo)).size;
      const tGerar = (Date.now() - t0) / 1000;

      // Eixo: diagonal de ~5,5 km pelo meio da malha.
      const lado = (LADO - 1) * PASSO;
      const eixo = Array.from({ length: 551 }, (_, k) => ({ n: N0 + 400 + k * 10, e: E0 + 400 + k * 10 }));
      const dentro = criarFiltroFaixa([eixo], 60);

      global.gc?.();
      const base = process.memoryUsage();
      let picoRss = base.rss;
      let picoHeap = base.heapUsed;
      const timer = setInterval(() => {
        const m = process.memoryUsage();
        picoRss = Math.max(picoRss, m.rss);
        picoHeap = Math.max(picoHeap, m.heapUsed);
      }, 25);
      const t1 = Date.now();
      const r = await lerSuperficieEmFluxo(createReadStream(arquivo, { highWaterMark: 1 << 20 }), dentro);
      const tLer = (Date.now() - t1) / 1000;
      clearInterval(timer);

      const idx = construirIndice(r.triangulos);
      const alvo = { n: eixo[100].n + 3.3, e: eixo[100].e + 1.7 };
      expect(cotaNoPonto(idx, alvo.n, alvo.e)).toBeCloseTo(z(alvo.n, alvo.e), 4);

      const linha = {
        arquivoMB: +(tamanho / MB).toFixed(1),
        ladoM: lado,
        geracaoS: +tGerar.toFixed(1),
        leituraS: +tLer.toFixed(1),
        mbPorS: +(tamanho / MB / tLer).toFixed(1),
        pontosLidos: r.pontosLidos,
        pontosGuardados: r.pontosGuardados,
        facesLidas: r.facesLidas,
        triangulosGuardados: r.facesGuardadas,
        rssBaseMB: +(base.rss / MB).toFixed(0),
        rssPicoMB: +(picoRss / MB).toFixed(0),
        rssAcrescimoMB: +((picoRss - base.rss) / MB).toFixed(0),
        heapAcrescimoMB: +((picoHeap - base.heapUsed) / MB).toFixed(0),
      };
      console.log(`MEDIDA-FLUXO ${JSON.stringify(linha)}`);

      expect(tamanho).toBeGreaterThan(150 * MB);
      expect(r.pontosLidos).toBe(LADO * LADO);
      expect(r.pontosGuardados).toBeLessThan(LADO * LADO * 0.1);
      // Limite de memória: bem abaixo do tamanho do arquivo.
      expect(picoRss - base.rss).toBeLessThan(tamanho / 2);
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  }, 600_000);
});
