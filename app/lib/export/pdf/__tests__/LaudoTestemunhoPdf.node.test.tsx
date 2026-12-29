// @vitest-environment node
/** Laudo do testemunho (0246): lê o texto do PDF gerado de verdade. `PDF_OUT` grava os arquivos para olhar. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { EnsaioListRow } from "@/lib/ensaio/schema";
import type { LaudoTestemunhoProps } from "../LaudoTestemunhoPdf";
import { renderLaudoTestemunho } from "../render";

const T = 60000;

/** Texto de cada página, um pedaço por linha desenhada. */
function paginas(pdf: Buffer): string[] {
  const bruto = pdf.toString("latin1");
  const saida: string[] = [];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const ini = m.index + m[0].length;
    const fim = bruto.indexOf("endstream", ini);
    if (fim < 0) continue;
    let conteudo: string;
    try {
      conteudo = inflateSync(Buffer.from(bruto.slice(ini, fim), "latin1")).toString("latin1");
    } catch {
      continue; // fluxo que não é conteúdo de página
    }
    if (!/\bT[jJ]\b/.test(conteudo)) continue;
    const linhas = conteudo.split("\n").filter((l) => /\bT[jJ]\b/.test(l));
    saida.push(linhas.map((l) => [...l.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => Buffer.from(h[1], "hex").toString("latin1")).join("")).join(" "));
  }
  return saida;
}

const ensaio = (id: string, extra: Partial<EnsaioListRow> = {}): EnsaioListRow => ({
  id, data: "2026-12-20", familia: "asfalto", etapa: "caracterizacao", ref_tipo: "sondagem_camada", ref_id: "c1", ref_label: null,
  tipo: "Ensaio inventado", norma: "NORMA 1", resultado_valor: 1.25, resultado_unidade: "MPa", parecer: "aprovado", responsavel: "Bia", laboratorio: "Lab Um",
  criado_em: "2026-12-20T12:00:00Z", ...extra,
} as EnsaioListRow);

const camada = (id: string, sufixo: string, de: number, ate: number, extra: Record<string, unknown> = {}) => ({ id, sufixo, prof_de_m: de, prof_ate_m: ate, ...extra });

const BASE: LaudoTestemunhoProps = {
  sondagem: {
    codigo: "CPA-0001", status: "rascunho", rodovia: "BR-101", km: 12.3, executora: "Sondas Exemplo", dados: { pav_sentido: "crescente", pav_faixa: null },
    camadas: [
      camada("c1", "A", 0, 0.12, { funcao_pavimento: "revestimento", material_pavimento_cod: "concreto_asfaltico", estados_pavimento: ["desagregada", "outro"], estados_visuais: ["desagregada"], estado_outro_texto: "Mancha escura", descricao: "Capa" }),
      camada("c2", "B", 0.12, 0.3, { funcao_pavimento: "sub_base", material_pavimento_cod: "outro", material_pavimento: "Escória" }),
    ],
  },
  historico: {
    naoEnsaiar: new Map([
      ["c1", { motivo: "MARCA ANTIGA", por: "Ana", em: "2026-12-10T12:00:00Z" }],
      ["c2", { motivo: "Fina demais", por: "Ana", em: "2026-12-10T12:00:00Z" }],
    ]),
    envio: { id: "e1", codigo: "G-0001", dataEnvio: "2026-12-05", transportadoPor: "Caio", laboratorio: { nome: "Lab Um", municipio: "Cidade", uf: "BA", endereco: "Rua 1" } },
    recebimento: {
      id: "r1", situacao: "trincada", porQr: true, observacao: "Trinca na base", fotoUrl: null, motivoCorrecao: null, por: null, em: "2026-12-06T12:00:00Z", visto: null,
      decisao: { tipo: "ensaiar", motivo: "Dá para ensaiar o topo", por: "Gil", em: "2026-12-07T12:00:00Z" },
    },
    correcoes: [
      { id: "x1", numero: 1, tipo: "profundidade", sondagemId: "s1", recebimentoId: null, camadaId: "c1", sufixo: "A", motivo: null, antes: { de: 0, ate: 0.1 }, depois: { de: 0, ate: 0.12 }, por: "Ana", em: "2026-12-08T12:00:00Z" },
    ],
    extracao: { em: "2026-12-01T12:00:00Z", por: "Ana", fechadoEm: "2026-12-01T13:00:00Z", material: "massa fria" },
  },
  ensaios: new Map([["c1", [ensaio("n1"), ensaio("n2", { parecer: "reprovado", norma: null, laboratorio: null, responsavel: null })]]]),
  geradoEm: "2026-12-28T15:00:00Z",
  tenantNome: "Cliente Exemplo",
};

const gerar = async (nome: string, p: LaudoTestemunhoProps) => {
  const pdf = await renderLaudoTestemunho(p, null);
  if (process.env.PDF_OUT) {
    mkdirSync(process.env.PDF_OUT, { recursive: true });
    writeFileSync(join(process.env.PDF_OUT, `${nome}.pdf`), pdf);
  }
  return paginas(pdf);
};
/** Sem espaços: a quebra de linha do PDF não pode decidir o teste. */
const junto = (t: string) => t.replace(/\s+/g, "");

describe("laudo do testemunho em PDF", () => {
  it("conta a peça da extração aos ensaios, com a decisão do gestor e a assinatura em branco", { timeout: T }, async () => {
    const texto = junto((await gerar("laudo-danificada", { ...BASE, corAcento: "#064B63" })).join(" "));
    for (const parte of [
      "Cliente Exemplo", "Laudo do testemunho CPA-0001", "Boletim em rascunho", "Gerado em 28/12/2026 12:00",
      "BR-101, km", "01/12/2026 09:00, por Ana", "com massa fria",
      "G-0001, em 05/12/2026, levado por Caio", "Lab Um, Rua 1, Cidade/BA", "06/12/2026 09:00", "Trincada. Trinca na base",
      "Ensaiar assim mesmo", "Dá para ensaiar o topo", "07/12/2026 09:00, por Gil",
      "0,00 a 0,12 m", "Revestimento", "Concreto asfáltico", "Desagregada (visual, com ensaio ligado: confira o resultado); Mancha escura",
      "Sub-base", "Escória", "Ensaio inventado", "NORMA 1", "20/12/2026", "1,25 MPa", "Aprovado", "Reprovado", "Lab Um, Bia",
      "Não ensaiada. Motivo: Fina demais", "De 0,00 a 0,10 m para 0,00 a 0,12 m", "Responsável técnico", "Registro profissional",
    ]) {
      expect(texto).toContain(junto(parte));
    }
    // A camada foi ensaiada: a marca antiga não aparece.
    expect(texto).not.toContain("MARCAANTIGA");
  });

  it("peça íntegra, sem correção: não fala em decisão nem em correção", { timeout: T }, async () => {
    const h = BASE.historico;
    const texto = junto((await gerar("laudo-integra", { ...BASE, sondagem: { ...BASE.sondagem, status: "conferida" }, historico: { ...h, correcoes: [], recebimento: { ...h.recebimento!, situacao: "integra", observacao: null, decisao: null } } })).join(" "));
    expect(texto).toContain("Boletimconferido.");
    expect(texto).toContain("Íntegra");
    expect(texto).not.toMatch(/Decisãodogestor|Correçõesdeprofundidade|rascunho/);
  });

  it("muitas camadas e ensaios passam de folha sem perder linha e com o rodapé em todas", { timeout: T }, async () => {
    const camadas = Array.from({ length: 26 }, (_, i) => camada(`k${i}`, String.fromCharCode(65 + i), i / 10, (i + 1) / 10, { descricao: `Descrição longa da camada número ${i} que quebra em mais de uma linha` }));
    const ensaios = new Map(camadas.map((c, i) => [c.id, [ensaio(`a${i}`, { tipo: `Tipo ${i} um` }), ensaio(`b${i}`, { tipo: `Tipo ${i} dois` })]]));
    const p = await gerar("laudo-longo", { ...BASE, sondagem: { ...BASE.sondagem, camadas }, ensaios });
    expect(p.length).toBeGreaterThan(2);
    const texto = junto(p.join(" "));
    for (let i = 0; i < 26; i++) for (const t of [`Tipo ${i} um`, `Tipo ${i} dois`]) expect(texto).toContain(junto(t));
    p.forEach((pagina, i) => expect(junto(pagina)).toContain(`${i + 1}/${p.length}`));
  });
});
