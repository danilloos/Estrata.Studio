// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { executar } from "../../../../scripts/superficie-comando";
import { inteiro } from "@/lib/domain/superficie/carga";
import { medirArquivo, pedacosDoStream, TAMANHO_MAX_BYTES, type EntradaMedida } from "../medir";

// Tudo inventado e pequeno.
const landxml = (superficies: string, fim = "</Surfaces></LandXML>") =>
  `<?xml version="1.0"?><LandXML version="1.2"><Surfaces>${superficies}${fim}`;
const surf = (pts: string) => `<Surface name="S"><Definition surfType="TIN"><Pnts>${pts}</Pnts><Faces><F>1 2 3</F><F i="1">1 2 3</F></Faces></Definition></Surface>`;
const P = (id: number, n: number, e: number, z: number) => `<P id="${id}">${n} ${e} ${z}</P>`;

const VALIDO = landxml(
  surf(P(1, 8000000.5, 500000.25, 100) + P(2, 8000050, 500050, 110.5) + P(3, 8000150, 500050, 90)) +
    surf(P(1, 8000010, 500010, 120)),
);

async function* em(texto: string | Uint8Array, tam = 11): AsyncGenerator<Uint8Array> {
  const b = typeof texto === "string" ? new TextEncoder().encode(texto) : texto;
  for (let i = 0; i < b.length; i += tam) yield b.subarray(i, i + tam);
}

const entrada = (texto: string | Uint8Array, extra: Partial<EntradaMedida> = {}): EntradaMedida => {
  const b = typeof texto === "string" ? new TextEncoder().encode(texto) : texto;
  return { nome: "levantamento.xml", bytes: b.length, fluxo: em(b), tetoArquivo: 5_000_000, restanteCliente: 150_000_000, ...extra };
};

describe("medirArquivo", () => {
  it("arquivo válido: contagens, faixas, sha256, blocos e lotes", async () => {
    const r = await medirArquivo(entrada(VALIDO));
    if (!r.ok) throw new Error(r.mensagem);
    const rel = r.relatorio;
    expect(rel.nome).toBe("levantamento.xml");
    expect(rel.bytes).toBe(new TextEncoder().encode(VALIDO).length);
    expect(rel.sha256).toBe(createHash("sha256").update(VALIDO).digest("hex"));
    expect(rel.superficies).toBe(2);
    expect(rel.pontos).toBe(4);
    expect(rel.pontosInvalidos).toBe(0);
    expect(rel.norte).toEqual({ min: 8000000.5, max: 8000150 });
    expect(rel.leste).toEqual({ min: 500000.25, max: 500050 });
    expect(rel.cota).toEqual({ min: 90, max: 120 });
    // blocos de 100 m: (80000,5000) tem 3 pontos; (80001,5000) tem 1
    expect(rel.blocos).toBe(2);
    expect(rel.partes).toBe(2);
    expect(rel.bytesDeBloco).toBe(2 * 440 + 4 * 12);
    expect(rel.lotes).toBe(1);
    expect(rel.cabeNoArquivo).toBe(true);
    expect(rel.cabeNoCliente).toBe(true);
    expect(rel.recusas).toEqual([]);
  });

  it("o resultado não depende do tamanho dos pedaços", async () => {
    const a = await medirArquivo(entrada(VALIDO, { fluxo: em(VALIDO, 1) }));
    const b = await medirArquivo(entrada(VALIDO, { fluxo: em(VALIDO, 100000) }));
    expect(a).toEqual(b);
  });

  it("pontos acima do que resta do cliente: mede e avisa, sem recusar a leitura", async () => {
    const r = await medirArquivo(entrada(VALIDO, { restanteCliente: 3 }));
    if (!r.ok) throw new Error(r.mensagem);
    expect(r.relatorio.cabeNoCliente).toBe(false);
    expect(r.relatorio.cabeNoArquivo).toBe(true);
    expect(r.relatorio.recusas.join(" ")).toMatch(/teto do cliente/i);
  });

  it("acima do teto de pontos por arquivo: recusa, com o teto na frase", async () => {
    const r = await medirArquivo(entrada(VALIDO, { tetoArquivo: 3 }));
    expect(r).toMatchObject({ ok: false, motivo: "teto_arquivo" });
    if (!r.ok) expect(r.mensagem).toContain("3");
  });

  it("ponto inválido vira recusa no relatório (a carga não gravaria nada)", async () => {
    const xml = landxml(surf(P(1, 8000000, 500000, 100) + '<P id="2">a b c</P>' + P(3, -5, 500000, 1)));
    const r = await medirArquivo(entrada(xml));
    if (!r.ok) throw new Error(r.mensagem);
    expect(r.relatorio.pontos).toBe(2);
    expect(r.relatorio.pontosInvalidos).toBe(2);
    // Total do arquivo (uma só base): 1 válido + 1 fora da faixa + 1 não numérico.
    expect(r.relatorio.pontosTotal).toBe(3);
    expect(r.relatorio.recusas.join(" ")).toMatch(/inválid/i);
    expect(r.relatorio.recusas[0]).toMatch(/^2 pontos inválidos /);
  });

  it("a recusa por ponto inválido usa singular quando é um só, sem '(s)'", async () => {
    const xml = landxml(surf(P(1, 8000000, 500000, 100) + '<P id="2">a b c</P>'));
    const r = await medirArquivo(entrada(xml));
    if (!r.ok) throw new Error(r.mensagem);
    expect(r.relatorio.recusas[0]).toMatch(/^1 ponto inválido /);
    expect(r.relatorio.recusas[0]).not.toContain("(s)");
  });

  it("acima de 600 MB declarados: recusa antes de ler", async () => {
    let leu = false;
    async function* f() {
      leu = true;
      yield new Uint8Array(1);
    }
    const r = await medirArquivo({ ...entrada(VALIDO), bytes: TAMANHO_MAX_BYTES + 1, fluxo: f() });
    expect(r).toMatchObject({ ok: false, motivo: "grande" });
    expect(leu).toBe(false);
    expect(TAMANHO_MAX_BYTES).toBe(600 * 1024 * 1024);
  });

  it("arquivo vazio", async () => {
    expect(await medirArquivo(entrada(""))).toMatchObject({ ok: false, motivo: "vazio" });
  });

  it("arquivo cortado no meio", async () => {
    const r = await medirArquivo(entrada(VALIDO.slice(0, VALIDO.length - 40)));
    expect(r).toMatchObject({ ok: false, motivo: "cortado" });
  });

  it("arquivo que não é LandXML", async () => {
    expect(await medirArquivo(entrada("<html><body>oi</body></html>"))).toMatchObject({ ok: false, motivo: "nao_landxml" });
    expect(await medirArquivo(entrada("isto é um texto qualquer, sem tag"))).toMatchObject({ ok: false, motivo: "nao_landxml" });
    expect(await medirArquivo(entrada(new Uint8Array(100_000).fill(7)))).toMatchObject({ ok: false, motivo: "nao_landxml" });
  });

  it("LandXML sem nenhuma superfície", async () => {
    const r = await medirArquivo(entrada('<?xml version="1.0"?><LandXML version="1.2"></LandXML>'));
    expect(r).toMatchObject({ ok: false, motivo: "sem_superficie" });
  });

  it("cancelamento no meio da leitura: nada é devolvido além do cancelado", async () => {
    const ctl = new AbortController();
    let pedacos = 0;
    const r = await medirArquivo(
      entrada(VALIDO, {
        sinal: ctl.signal,
        aoProgredir: () => {
          if (++pedacos === 3) ctl.abort();
        },
      }),
    );
    expect(r).toMatchObject({ ok: false, motivo: "cancelado" });
  });

  it("progresso: bytes lidos crescem até o total", async () => {
    const vistos: number[] = [];
    const e = entrada(VALIDO, { aoProgredir: (n) => vistos.push(n) });
    await medirArquivo(e);
    expect(vistos.at(-1)).toBe(e.bytes);
    expect([...vistos].sort((a, b) => a - b)).toEqual(vistos);
  });
});

describe("paridade com o `--dry-run` do comando de terminal", () => {
  it("mesmo arquivo: mesmos bytes, sha256, pontos, blocos e partes", async () => {
    const saida: string[] = [];
    await executar(["--arquivo", "x.xml", "--dry-run"], {
      abrirFluxo: () => em(VALIDO, 13),
      saida: (m) => saida.push(m),
      erro: () => {},
    });
    const texto = saida.join("\n");
    const r = await medirArquivo(entrada(VALIDO));
    if (!r.ok) throw new Error(r.mensagem);
    const rel = r.relatorio;
    expect(texto).toContain(`sha256 ${rel.sha256}`);
    expect(texto).toContain(`tamanho: ${inteiro(rel.bytes)} bytes`);
    expect(texto).toContain(`<Surface> no arquivo: ${rel.superficies}`);
    expect(texto).toContain(`pontos: ${rel.pontos} lidos, ${rel.pontosInvalidos} inválidos`);
    expect(texto).toContain(`blocos de 100 m: ${rel.blocos} (${rel.partes} partes)`);
    expect(texto).toContain(`bytes de bloco: ${inteiro(rel.bytesDeBloco)} `);
  });
});

describe("pedacosDoStream", () => {
  it("lê um ReadableStream (sem depender de for-await no stream)", async () => {
    const blob = new Blob([VALIDO]);
    const partes: Uint8Array[] = [];
    for await (const p of pedacosDoStream(blob.stream())) partes.push(p);
    expect(new TextDecoder().decode(await new Blob(partes as BlobPart[]).arrayBuffer())).toBe(VALIDO);
  });
});
