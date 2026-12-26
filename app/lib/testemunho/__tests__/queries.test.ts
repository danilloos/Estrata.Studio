import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  /** Resposta de cada tabela; a cadeia de filtros registra o que foi pedido. */
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
  filtros: [] as { tabela: string; op: string; col: string; val: unknown }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      const resp = () => h.respostas[tabela] ?? { data: [], error: null };
      for (const op of ["eq", "is", "lte", "in"]) {
        c[op] = (col: string, val: unknown) => {
          h.filtros.push({ tabela, op, col, val });
          return c;
        };
      }
      for (const m of ["select", "order", "limit"]) c[m] = () => c;
      c.maybeSingle = async () => {
        const r = resp();
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
      };
      c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resp()).then(ok, ko);
      return c;
    },
  }),
}));

import {
  anularCodigo,
  etiquetasParaImprimir,
  listarCodigosLivres,
  listarReservas,
  listarSemUso,
  projetoDaReserva,
  reservarCodigos,
} from "../queries";

beforeEach(() => {
  h.rpc.mockReset();
  h.respostas = {};
  h.filtros = [];
});

describe("reservarCodigos", () => {
  it("chama a função do banco e devolve lote e códigos na ordem", async () => {
    h.rpc.mockResolvedValue({
      data: [
        { id: "a", numero: 2, codigo: "CPA-0002", lote_id: "L9" },
        { id: "b", numero: 1, codigo: "CPA-0001", lote_id: "L9" },
      ],
      error: null,
    });
    const r = await reservarCodigos("p1", 2);
    expect(h.rpc).toHaveBeenCalledWith("testemunho_reservar_codigos", { p_projeto: "p1", p_quantidade: 2 });
    expect(r).toEqual({ ok: true, loteId: "L9", codigos: ["CPA-0001", "CPA-0002"] });
  });
  it("erro do banco vira frase por SQLSTATE, sem texto cru", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Seu papel nesta concessão não reserva" } });
    const r = await reservarCodigos("p1", 2);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/permiss/i) });
    h.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "Reserve de 1 a 50 códigos por vez." } });
    expect(await reservarCodigos("p1", 99)).toEqual({ ok: false, error: expect.stringMatching(/1 a 50/) });
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom interno" } });
    const r3 = await reservarCodigos("p1", 2);
    expect(r3.ok === false && r3.error).not.toMatch(/boom/);
  });
});

describe("anularCodigo", () => {
  it("passa reserva e motivo ao banco", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect(await anularCodigo("r1", "erro de impressão")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("testemunho_anular_codigo", { p_reserva: "r1", p_motivo: "erro de impressão" });
  });
  it("recusas conhecidas viram frase clara", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    expect(await anularCodigo("r1", "m")).toEqual({ ok: false, error: expect.stringMatching(/gestor|administrador/i) });
    h.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "Este código já foi usado por um testemunho" } });
    expect(await anularCodigo("r1", "m")).toEqual({ ok: false, error: expect.stringMatching(/já foi usado|anulado|motivo/i) });
  });
});

describe("leituras", () => {
  it("projetoDaReserva lê a concessão da própria reserva (a RLS esconde a alheia)", async () => {
    h.respostas.testemunho_codigo_reserva = { data: [{ projeto_id: "p7" }], error: null };
    expect(await projetoDaReserva("r1")).toBe("p7");
    h.respostas.testemunho_codigo_reserva = { data: [], error: null };
    expect(await projetoDaReserva("r1")).toBeNull();
  });

  it("listarReservas filtra pela concessão", async () => {
    h.respostas.testemunho_codigo_reserva = { data: [{ id: "r1", numero: 1, codigo: "CP-0001" }], error: null };
    const r = await listarReservas("p1");
    expect(r).toEqual({ ok: true, linhas: [{ id: "r1", numero: 1, codigo: "CP-0001" }] });
    expect(h.filtros).toContainEqual({ tabela: "testemunho_codigo_reserva", op: "eq", col: "projeto_id", val: "p1" });
  });

  it("listarReservas: se vierem 500 linhas, descarta o lote mais antigo (pode estar partido)", async () => {
    const linhas = Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, numero: 1000 - i, codigo: `CP-${1000 - i}`, lote_id: `L${Math.floor((i + 3) / 5)}` }));
    h.respostas.testemunho_codigo_reserva = { data: linhas, error: null };
    const r = await listarReservas("p1");
    const ultimoLote = linhas[499].lote_id;
    expect(r.ok && r.linhas.some((l) => l.lote_id === ultimoLote)).toBe(false);
    expect(r.ok && r.linhas.length).toBe(500 - linhas.filter((l) => l.lote_id === ultimoLote).length);
    h.respostas.testemunho_codigo_reserva = { data: linhas.slice(0, 499), error: null };
    const r2 = await listarReservas("p1");
    expect(r2.ok && r2.linhas.length).toBe(499);
  });

  it("listarSemUso pede só livres e não anuladas, reservadas há mais de 30 dias", async () => {
    h.respostas.testemunho_codigo_reserva = { data: [], error: null };
    await listarSemUso("p1", new Date("2026-12-31T12:00:00.000Z"));
    expect(h.filtros).toEqual(
      expect.arrayContaining([
        { tabela: "testemunho_codigo_reserva", op: "is", col: "sondagem_id", val: null },
        { tabela: "testemunho_codigo_reserva", op: "is", col: "anulado_em", val: null },
        { tabela: "testemunho_codigo_reserva", op: "lte", col: "reservado_em", val: "2026-12-01T12:00:00.000Z" },
      ]),
    );
  });

  it("leitura que falha é erro, não lista vazia", async () => {
    h.respostas.testemunho_codigo_reserva = { data: null, error: { code: "XX000", message: "x" } };
    expect((await listarReservas("p1")).ok).toBe(false);
    expect((await listarSemUso("p1")).ok).toBe(false);
    expect((await listarCodigosLivres("p1")).ok).toBe(false);
  });

  it("listarCodigosLivres devolve só os códigos livres da concessão, sem usados nem anulados", async () => {
    h.respostas.testemunho_codigo_reserva = { data: [{ codigo: "CP-0003" }, { codigo: "CP-0004" }], error: null };
    const r = await listarCodigosLivres("p1");
    expect(r).toEqual({ ok: true, codigos: ["CP-0003", "CP-0004"] });
    expect(h.filtros).toEqual(
      expect.arrayContaining([
        { tabela: "testemunho_codigo_reserva", op: "eq", col: "projeto_id", val: "p1" },
        { tabela: "testemunho_codigo_reserva", op: "is", col: "sondagem_id", val: null },
        { tabela: "testemunho_codigo_reserva", op: "is", col: "anulado_em", val: null },
      ]),
    );
  });
});

describe("etiquetasParaImprimir", () => {
  it("lote e reserva: só reserva livre (nem usada, nem anulada)", async () => {
    h.respostas.testemunho_codigo_reserva = { data: [{ codigo: "CP-0001" }], error: null };
    await etiquetasParaImprimir({ lote: "L1" });
    expect(h.filtros).toEqual(
      expect.arrayContaining([
        { tabela: "testemunho_codigo_reserva", op: "is", col: "sondagem_id", val: null },
        { tabela: "testemunho_codigo_reserva", op: "is", col: "anulado_em", val: null },
      ]),
    );
    h.filtros = [];
    await etiquetasParaImprimir({ reserva: "r1" });
    expect(h.filtros).toContainEqual({ tabela: "testemunho_codigo_reserva", op: "is", col: "sondagem_id", val: null });
  });

  it("lote: uma etiqueta em branco por código não anulado, na ordem", async () => {
    h.respostas.testemunho_codigo_reserva = { data: [{ codigo: "CP-0001" }, { codigo: "CP-0002" }], error: null };
    const e = await etiquetasParaImprimir({ lote: "L1" });
    expect(e?.map((x) => [x.codigo, x.km])).toEqual([["CP-0001", null], ["CP-0002", null]]);
    expect(h.filtros).toEqual(
      expect.arrayContaining([
        { tabela: "testemunho_codigo_reserva", op: "eq", col: "lote_id", val: "L1" },
        { tabela: "testemunho_codigo_reserva", op: "is", col: "anulado_em", val: null },
      ]),
    );
  });

  it("reserva única", async () => {
    h.respostas.testemunho_codigo_reserva = { data: [{ codigo: "CP-0005" }], error: null };
    expect((await etiquetasParaImprimir({ reserva: "r5" }))?.[0].codigo).toBe("CP-0005");
  });

  it("testemunho cadastrado: etiqueta preenchida (km, sentido, faixa e data da extração)", async () => {
    h.respostas.sondagem = {
      data: [{ codigo: "CP-0003", rodovia: "BR-101/ES", km: 12.5, pav_sentido: "crescente", pav_faixa: "faixa_1", data_inicio: "2026-11-01" }],
      error: null,
    };
    h.respostas.testemunho_dado = { data: [{ extraido_em: "2026-12-20T15:00:00Z" }], error: null };
    h.respostas.tenant = { data: [{ nome: "Concessionária Exemplo" }], error: null };
    const e = await etiquetasParaImprimir({ sondagem: "s3" });
    expect(e).toEqual([
      {
        codigo: "CP-0003",
        qr: "CP-0003",
        concessionaria: "Concessionária Exemplo",
        rodovia: "BR-101/ES",
        rodoviasMarcar: [],
        km: "12+500",
        sentido: "Crescente",
        faixa: "Faixa 1",
        data: "20/12/2026",
      },
    ]);
    expect(h.filtros).toContainEqual({ tabela: "sondagem", op: "eq", col: "tipo", val: "testemunho" });
  });

  it("reserva: concessionária e rodovias vigentes da concessão do código, sem repetir", async () => {
    h.respostas.testemunho_codigo_reserva = { data: [{ codigo: "CP-0001", projeto_id: "p1" }], error: null };
    h.respostas.tenant = { data: [{ nome: "Concessionária Exemplo" }], error: null };
    h.respostas.eixo = { data: [{ rodovia: "BR-101/ES" }, { rodovia: "BR-101/ES" }, { rodovia: "BR-262/ES" }], error: null };
    const e = await etiquetasParaImprimir({ lote: "L1" });
    expect(e?.[0]).toMatchObject({ concessionaria: "Concessionária Exemplo", rodovia: null, rodoviasMarcar: ["BR-101/ES", "BR-262/ES"] });
    expect(h.filtros).toEqual(
      expect.arrayContaining([
        { tabela: "eixo", op: "eq", col: "projeto_id", val: "p1" },
        { tabela: "eixo", op: "is", col: "vig_fim", val: null },
      ]),
    );
  });

  it("falha ao ler concessionária ou malha não impede a impressão: a linha sai em branco", async () => {
    const erro = { data: null, error: { code: "XX000", message: "x" } };
    h.respostas.testemunho_codigo_reserva = { data: [{ codigo: "CP-0001", projeto_id: "p1" }], error: null };
    h.respostas.tenant = erro;
    h.respostas.eixo = erro;
    expect((await etiquetasParaImprimir({ lote: "L1" }))?.[0]).toMatchObject({ codigo: "CP-0001", concessionaria: null, rodovia: null, rodoviasMarcar: [] });
  });

  it("sem extração, a data cai na data de início da sondagem", async () => {
    h.respostas.sondagem = {
      data: [{ codigo: "CP-0003", km: 1, pav_sentido: null, pav_faixa: null, data_inicio: "2026-11-01" }],
      error: null,
    };
    h.respostas.testemunho_dado = { data: [], error: null };
    expect((await etiquetasParaImprimir({ sondagem: "s3" }))?.[0].data).toBe("01/11/2026");
  });

  it("nada achado (RLS, outro tipo, anulado) ou leitura com erro: null", async () => {
    h.respostas.testemunho_codigo_reserva = { data: [], error: null };
    expect(await etiquetasParaImprimir({ lote: "L1" })).toBeNull();
    h.respostas.sondagem = { data: [], error: null };
    expect(await etiquetasParaImprimir({ sondagem: "s9" })).toBeNull();
    h.respostas.testemunho_codigo_reserva = { data: null, error: { code: "XX000", message: "x" } };
    expect(await etiquetasParaImprimir({ reserva: "r" })).toBeNull();
  });

  it("sem nenhum critério: null", async () => {
    expect(await etiquetasParaImprimir({})).toBeNull();
  });
});
