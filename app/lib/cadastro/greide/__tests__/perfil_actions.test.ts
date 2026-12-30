import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  ctx: { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false } as unknown,
  rpc: vi.fn(),
  carregarDadosTrecho: vi.fn(),
}));
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  autorizar: () => Promise.resolve(m.ctx),
}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: m.rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../queries", () => ({ carregarDadosTrecho: m.carregarDadosTrecho }));

import { carregarTrechoAction, gravarGreideAction, removerPontoGreideAction } from "../actions";

const E = "44444444-4444-4444-4444-444444444444";
const PONTO = (km: number, cota: number, comp = 0) => ({
  km,
  cota,
  comp_curva_m: comp,
  rampa_entrada_pct: null,
  rampa_saida_pct: null,
  km_pcv: null,
  km_ptv: null,
  tipo_curva: null,
  valor_k: null,
});
const ENTRADA = {
  eixoId: E,
  trecho: "999BBA0010",
  cenario: "PLANEJADO",
  pontos: [
    { km: 20, cota: 100, comp_curva_m: 0 },
    { km: 20.2, cota: 101, comp_curva_m: 0 },
  ],
  justificativa: "  revisão B do projeto  ",
};

beforeEach(() => {
  m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false };
  m.rpc.mockReset().mockResolvedValue({
    data: { inseridos: 2, alterados: 0, sem_mudanca: 0, pontos: [PONTO(20, 100), PONTO(20.2, 101)] },
    error: null,
  });
  m.carregarDadosTrecho.mockReset();
});

describe("gravarGreideAction", () => {
  it("administrador grava: o banco recebe só km, cota e curva, com a justificativa aparada", async () => {
    const r = await gravarGreideAction(ENTRADA);
    expect(m.rpc).toHaveBeenCalledWith("cadastro_greide_gravar", {
      p_eixo: E,
      p_trecho_snv: "999BBA0010",
      p_cenario: "PLANEJADO",
      p_pontos: [
        { km: 20, cota: 100, comp_curva_m: 0 },
        { km: 20.2, cota: 101, comp_curva_m: 0 },
      ],
      p_justificativa: "revisão B do projeto",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.pontos).toHaveLength(2);
      expect(r.mensagem).toBe("Gravado: 2 incluídos, 0 alterados, 0 sem mudança.");
    }
  });

  it("rampa que vier junto dos pontos nunca chega ao banco", async () => {
    await gravarGreideAction({ ...ENTRADA, pontos: [{ km: 20, cota: 100, comp_curva_m: 0, rampa_entrada_pct: 9, rampa_saida_pct: 9 }] });
    const enviado = m.rpc.mock.calls[0][1].p_pontos[0];
    expect(Object.keys(enviado).sort()).toEqual(["comp_curva_m", "cota", "km"]);
  });

  it("quem não administra é recusado sem chamar o banco", async () => {
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: false, isPlatformAdmin: false };
    const r = await gravarGreideAction(ENTRADA);
    expect(r.ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("sem sessão é recusado sem chamar o banco", async () => {
    m.ctx = null;
    expect((await gravarGreideAction(ENTRADA)).ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["vazia", ""],
    ["só espaços", "      "],
    ["com 4 caracteres", "abcd"],
    ["com mais de 500 caracteres", "x".repeat(501)],
  ])("justificativa %s não chama o banco", async (_nome, justificativa) => {
    const r = await gravarGreideAction({ ...ENTRADA, justificativa });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/justificativa|por que/i);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("sem justificativa nenhuma não chama o banco", async () => {
    const { justificativa: _j, ...semJust } = ENTRADA;
    expect((await gravarGreideAction(semJust)).ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["cenário que não existe", { cenario: "OUTRO" }],
    ["cenário Existente, que saiu do greide", { cenario: "EXISTENTE" }],
    ["lote sem ponto", { pontos: [] }],
    ["eixo inválido", { eixoId: "nao-e-uuid" }],
    ["comprimento negativo", { pontos: [{ km: 20, cota: 100, comp_curva_m: -1 }] }],
    ["cota que não é número", { pontos: [{ km: 20, cota: Number.NaN, comp_curva_m: 0 }] }],
  ])("entrada inválida (%s) não chama o banco", async (_nome, troca) => {
    const r = await gravarGreideAction({ ...ENTRADA, ...troca });
    expect(r.ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("lote recusado (23514) devolve os motivos linha a linha, vindos do detalhe do banco", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: {
        code: "23514",
        message: "Linhas inválidas; nada foi gravado. linha 2: km fora do trecho (20.000 a 20.400)",
        details: JSON.stringify([
          { linha: 2, motivo: "km fora do trecho (20.000 a 20.400)" },
          { linha: 3, motivo: "cota ausente ou não numérica" },
        ]),
      },
    });
    const r = await gravarGreideAction(ENTRADA);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.linhas).toEqual([
        { linha: 2, motivo: "km fora do trecho (20.000 a 20.400)" },
        { linha: 3, motivo: "cota ausente ou não numérica" },
      ]);
      expect(r.error).toMatch(/nada foi gravado/i);
    }
  });

  it("aceita o detalhe também no campo `detail`", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { code: "23514", message: "x", detail: JSON.stringify([{ linha: 1, motivo: "km ausente" }]) },
    });
    const r = await gravarGreideAction(ENTRADA);
    if (r.ok) throw new Error("devia recusar");
    expect(r.linhas).toEqual([{ linha: 1, motivo: "km ausente" }]);
  });

  it("23514 sem lista de linhas: frase própria, sem o texto do banco", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "texto interno do banco" } });
    const r = await gravarGreideAction(ENTRADA);
    if (r.ok) throw new Error("devia recusar");
    expect(r.linhas).toBeUndefined();
    expect(r.error).not.toContain("texto interno");
    expect(r.error).toMatch(/nada foi gravado/i);
  });

  it("23514 com detalhe que não é a lista esperada não quebra", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "x", details: "isto não é JSON" } });
    const r = await gravarGreideAction(ENTRADA);
    if (r.ok) throw new Error("devia recusar");
    expect(r.linhas).toBeUndefined();
  });

  it("42501 do banco vira a frase de permissão, por SQLSTATE", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "qualquer texto" } });
    const r = await gravarGreideAction(ENTRADA);
    if (r.ok) throw new Error("devia recusar");
    expect(r.error).toMatch(/permissão/i);
  });

  it("22023 do banco (justificativa ou entrada inválida) vira a frase da justificativa", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "texto interno" } });
    const r = await gravarGreideAction(ENTRADA);
    if (r.ok) throw new Error("devia recusar");
    expect(r.error).toMatch(/justificativa/i);
    expect(r.error).not.toContain("texto interno");
  });

  it("função ainda não aplicada no banco (42883) pede a atualização", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42883", message: "function does not exist" } });
    const r = await gravarGreideAction(ENTRADA);
    if (r.ok) throw new Error("devia recusar");
    expect(r.error).toMatch(/atualiza/i);
  });

  it("outro erro: frase padrão, sem o texto do banco", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "detalhe interno" } });
    const r = await gravarGreideAction(ENTRADA);
    if (r.ok) throw new Error("devia recusar");
    expect(r.error).not.toContain("detalhe interno");
  });
});

describe("removerPontoGreideAction", () => {
  const REMOVER = { eixoId: E, trecho: "999BBA0010", cenario: "PLANEJADO", km: 20.2, justificativa: "ponto lançado por engano" };

  beforeEach(() => {
    m.rpc.mockResolvedValue({ data: { removidos: 1, pontos: [PONTO(20, 100)] }, error: null });
  });

  it("administrador remove e a mensagem repete o verbo do botão", async () => {
    const r = await removerPontoGreideAction(REMOVER);
    expect(m.rpc).toHaveBeenCalledWith("cadastro_greide_remover_ponto", {
      p_eixo: E,
      p_trecho_snv: "999BBA0010",
      p_cenario: "PLANEJADO",
      p_km: 20.2,
      p_justificativa: "ponto lançado por engano",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.mensagem).toBe("Removido: ponto do km 20,200.");
      expect(r.pontos).toHaveLength(1);
    }
  });

  it("quem não administra é recusado sem chamar o banco", async () => {
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: false, isPlatformAdmin: false };
    expect((await removerPontoGreideAction(REMOVER)).ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("sem justificativa não chama o banco", async () => {
    expect((await removerPontoGreideAction({ ...REMOVER, justificativa: "  " })).ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("ponto que não existe (23514) é recusado com frase própria", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "texto do banco" } });
    const r = await removerPontoGreideAction(REMOVER);
    if (r.ok) throw new Error("devia recusar");
    expect(r.error).not.toContain("texto do banco");
  });
});

describe("carregarTrechoAction", () => {
  it("sem sessão é recusado e não lê o banco", async () => {
    m.ctx = null;
    const r = await carregarTrechoAction(E, "999BBA0010");
    expect(r.ok).toBe(false);
    expect(m.carregarDadosTrecho).not.toHaveBeenCalled();
  });

  it("leitor lê (leitura não exige administrador)", async () => {
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: false, isPlatformAdmin: false };
    m.carregarDadosTrecho.mockResolvedValue({ ok: true, dados: { trecho: "999BBA0010", terreno: [], greide: {} } });
    const r = await carregarTrechoAction(E, "999BBA0010");
    expect(r.ok).toBe(true);
    expect(m.carregarDadosTrecho).toHaveBeenCalledWith(E, "999BBA0010");
  });

  it("eixo inválido não lê o banco", async () => {
    expect((await carregarTrechoAction("x", "999BBA0010")).ok).toBe(false);
    expect(m.carregarDadosTrecho).not.toHaveBeenCalled();
  });

  it("falha de leitura vira frase com o que fazer", async () => {
    m.carregarDadosTrecho.mockResolvedValue({ ok: false });
    const r = await carregarTrechoAction(E, "999BBA0010");
    if (r.ok) throw new Error("devia falhar");
    expect(r.error).toMatch(/tente de novo|recarregue/i);
  });
});
