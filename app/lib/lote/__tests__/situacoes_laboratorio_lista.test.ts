import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Etiqueta do laboratório na LISTA de lotes do fiscal da usina (campo, item 2b): a mesma regra do detalhe
 * (`situacaoLaboratorioLote`), com UMA leitura das fichas para todos os lotes da página (nunca uma por linha) e
 * os limites lidos uma vez. Só a palavra sai da camada do servidor.
 */
const m = vi.hoisted(() => ({ listFichasLotes: vi.fn(), listFichas: vi.fn(), getLimite: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("../detalhe/queries", () => ({
  listFichasMediaDoLote: (...a: unknown[]) => m.listFichas(...a),
  listFichasMediaDosLotes: (...a: unknown[]) => m.listFichasLotes(...a),
}));
vi.mock("@/lib/limite_aceite/queries", () => ({ getLimiteEfetivo: (...a: unknown[]) => m.getLimite(...a) }));

import { situacaoLaboratorioLote, situacoesLaboratorioDosLotes } from "../detalhe/media";

const f = (i: number, desvio: number) => ({
  fichaId: `f${i}`, codigo: `C${i}`, dataColeta: `2026-11-0${i}`, status: "validado", desvio,
});
const quatro = (desvio: number) => [1, 2, 3, 4].map((i) => f(i, desvio));
const lote = (teor: number, esp: number) => ({ teor: quatro(teor), espessura: quatro(esp) });

beforeEach(() => {
  m.listFichasLotes.mockReset();
  m.listFichas.mockReset();
  m.getLimite.mockReset().mockImplementation(async (_o: unknown, tipo: string) =>
    tipo === "tolerancia_teor_contrato"
      ? { tolerancia_pct: 0.3, tolerancia_media_pct: 0.3 }
      : { tol_percent: 5, tol_media_percent: 5, janela_m: 100 }
  );
});

describe("situacoesLaboratorioDosLotes", () => {
  it("uma leitura de fichas e uma de limites para todos os lotes, não uma por lote", async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `l${i}`);
    m.listFichasLotes.mockResolvedValue({ porLote: new Map(), leituraFalhou: false });
    await situacoesLaboratorioDosLotes("obra-1", ids);
    expect(m.listFichasLotes).toHaveBeenCalledTimes(1);
    expect(m.listFichasLotes).toHaveBeenCalledWith(ids, "obra-1");
    expect(m.getLimite).toHaveBeenCalledTimes(2);
    expect(m.listFichas).not.toHaveBeenCalled();
  });

  it("cada lote recebe a sua palavra (aprovado, reprovado, aguardando)", async () => {
    m.listFichasLotes.mockResolvedValue({
      porLote: new Map([
        ["a", lote(0.1, 1)],
        ["r", lote(0.5, 1)],
        ["p", { teor: quatro(0.1).slice(0, 2), espessura: quatro(1) }],
      ]),
      leituraFalhou: false,
    });
    const r = await situacoesLaboratorioDosLotes("obra-1", ["a", "r", "p", "sem-ficha"]);
    expect(r.get("a")).toBe("aprovado");
    expect(r.get("r")).toBe("reprovado");
    expect(r.get("p")).toBe("aguardando");
    expect(r.get("sem-ficha")).toBe("aguardando");
  });

  it("dá a mesma palavra que o detalhe do lote para as mesmas fichas", async () => {
    const dados = lote(0.5, 1);
    m.listFichas.mockResolvedValue({ ...dados, leituraFalhou: false });
    m.listFichasLotes.mockResolvedValue({ porLote: new Map([["x", dados]]), leituraFalhou: false });
    const detalhe = await situacaoLaboratorioLote("obra-1", "x");
    const lista = (await situacoesLaboratorioDosLotes("obra-1", ["x"])).get("x");
    expect(lista).toBe(detalhe);
  });

  it("leitura falhou: todos aguardando (nunca aprova nem reprova no escuro)", async () => {
    m.listFichasLotes.mockResolvedValue({ porLote: new Map(), leituraFalhou: true });
    const r = await situacoesLaboratorioDosLotes("obra-1", ["a", "b"]);
    expect([...r.values()]).toEqual(["aguardando", "aguardando"]);
  });

  it("sem lotes: nem lê o banco", async () => {
    const r = await situacoesLaboratorioDosLotes("obra-1", []);
    expect(r.size).toBe(0);
    expect(m.listFichasLotes).not.toHaveBeenCalled();
    expect(m.getLimite).not.toHaveBeenCalled();
  });

  it("devolve só palavras", async () => {
    m.listFichasLotes.mockResolvedValue({ porLote: new Map([["a", lote(0.5, 1)]]), leituraFalhou: false });
    const r = await situacoesLaboratorioDosLotes("obra-1", ["a"]);
    for (const v of r.values()) expect(["aprovado", "reprovado", "aguardando"]).toContain(v);
  });
});
