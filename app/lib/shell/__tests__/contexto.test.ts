import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-281 J2: `montarContextoShell` é o corpo que saiu do layout `(operacao)`. O comportamento com
 * obra fica coberto por `app/(operacao)/__tests__/layout.paralelo.test.tsx` (intacto); aqui, o
 * caso novo: sem obra ativa.
 */
const h = vi.hoisted(() => ({ podeEscrever: vi.fn(), temEmpresa: vi.fn(), membership: vi.fn(), faixas: vi.fn(), cor: null as string | null, lidas: [] as string[] }));

const OBRAS = [
  { id: "o1", projeto_id: "p1", projeto_nome: "Concessão", nome: "Obra 1", codigo: "O1", role: "gestor", situacao: "pausado" },
];

vi.mock("@/lib/auth", () => ({
  podeEscrever: (...a: unknown[]) => h.podeEscrever(...a),
  temEmpresa: (...a: unknown[]) => h.temEmpresa(...a),
  listAccessibleObras: async () => OBRAS,
}));
vi.mock("@/lib/tarefa/queries", () => ({ countTarefasAtivasUsuario: async () => 0 }));
vi.mock("@/lib/platform/queries", () => ({
  getPlatformContexto: async () => null,
  listClientesAtivos: async () => [],
  tocarAssuncaoAtual: async () => {},
}));
vi.mock("@/lib/lgpd/aceite", () => ({ usuarioAceitouVigente: async () => true }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from(tabela: string) {
      const b: Record<string, unknown> = {};
      b.select = (colunas: string) => {
        if (tabela === "tenant") h.lidas.push(colunas);
        // 1ª onda: as faixas saem sem filtro de concessão, esperadas direto do `select`.
        if (tabela === "obra_faixa") return h.faixas();
        return b;
      };
      // 1ª onda: os vínculos do usuário saem em lista (`select(...).eq("user_id")`), esperados direto do `eq`.
      b.eq = () => (tabela === "projeto_membership" ? h.membership() : b);
      b.in = async () => ({ data: [], error: null });
      b.maybeSingle = async () => {
        return { data: { nome: "N", is_tenant_admin: false, logo_url: "https://x.test/l.png", logo_branca_url: "https://x.test/b.png", cor_acento: "#064B63" } };
      };
      return b;
    },
  }),
}));

import { montarContextoShell } from "../contexto";

const USER = { id: "u1", email: "u@x.com" };

beforeEach(() => {
  h.podeEscrever.mockReset().mockResolvedValue(true);
  h.temEmpresa.mockReset().mockResolvedValue(false);
  h.membership.mockReset().mockResolvedValue({ data: [{ projeto_id: "p1", role: "gestor" }], error: null });
  h.faixas.mockReset().mockResolvedValue({ data: [], error: null });
  h.lidas.length = 0;
});

describe("montarContextoShell — cliente", () => {
  it("lê o cliente uma vez só e entrega cor e logo ao menu", async () => {
    const ctx = await montarContextoShell(USER, "o1");
    expect(h.lidas).toEqual(["id, nome, logo_url, logo_branca_url, cor_acento"]);
    expect(ctx.corAcento).toBe("#064B63");
    expect(ctx.sidebar.cliente).toEqual({ nome: "N", logoUrl: "https://x.test/l.png", logoBrancaUrl: "https://x.test/b.png" });
  });
});

describe("montarContextoShell — acesso a Contratos (0270)", () => {
  it("pessoa ligada a uma empresa: o menu recebe contratos = true", async () => {
    h.temEmpresa.mockResolvedValue(true);
    const ctx = await montarContextoShell(USER, "o1");
    expect(ctx.sidebar.contratos).toBe(true);
  });

  it("pessoa sem empresa: contratos = false", async () => {
    const ctx = await montarContextoShell(USER, "o1");
    expect(ctx.sidebar.contratos).toBe(false);
  });

  it("leitura falhou: o menu monta e contratos = false", async () => {
    h.temEmpresa.mockRejectedValue(new Error("falhou"));
    const ctx = await montarContextoShell(USER, "o1");
    expect(ctx.sidebar.contratos).toBe(false);
  });
});

describe("montarContextoShell", () => {
  it("sem obra: não consulta escrita, nenhuma obra fica ativa, não lê papel de membership", async () => {
    const ctx = await montarContextoShell(USER, null);
    expect(h.podeEscrever).not.toHaveBeenCalled();
    expect(h.membership).not.toHaveBeenCalled();
    expect(ctx.escreve).toBe(false);
    expect(ctx.situacaoObra).toBeNull();
    expect(ctx.obraAcessivel).toBe(false);
    expect(ctx.topbar.concessoes.some((c) => c.ativa || c.obras.some((o) => o.ativa))).toBe(false);
    expect(ctx.precisaAceitar).toBe(false);
  });

  it("com obra: escrita pela obra, obra ativa marcada, papel da concessão", async () => {
    const ctx = await montarContextoShell(USER, "o1");
    expect(h.podeEscrever).toHaveBeenCalledWith("o1");
    expect(ctx.escreve).toBe(true);
    expect(ctx.situacaoObra).toBe("pausado");
    expect(ctx.obraAcessivel).toBe(true);
    expect(ctx.topbar.concessoes[0]).toMatchObject({ ativa: true, obras: [{ id: "o1", ativa: true }] });
    expect(ctx.topbar.userRole).toBe("gestor");
    // o "Sair" apaga só os rascunhos do usuário da sessão: o servidor entrega o id
    expect(ctx.topbar.userId).toBe("u1");
  });

  // DECISÃO-374: só o laboratório (papel fixo, sem obra) marca a barra como "só o nome do cliente".
  it("papel fixo (laboratório): marca a topbar como soLaboratorio; os demais não trazem a marca", async () => {
    const lab = await montarContextoShell(USER, null, "laboratorio");
    expect(lab.topbar.soLaboratorio).toBe(true);
    const outro = await montarContextoShell(USER, "o1");
    expect(outro.topbar.soLaboratorio).toBeUndefined();
  });

  it("cookie de obra que não está entre as acessíveis: obraAcessivel = false", async () => {
    const ctx = await montarContextoShell(USER, "o-velha");
    expect(ctx.obraAcessivel).toBe(false);
    expect(ctx.topbar.concessoes[0].ativa).toBe(false);
  });
});

describe("montarContextoShell — papel e km lidos na 1ª onda, casados em memória", () => {
  it("o vínculo da concessão ativa vence o papel da obra; vínculo de outra concessão não conta", async () => {
    h.membership.mockResolvedValue({
      data: [{ projeto_id: "p9", role: "visualizador" }, { projeto_id: "p1", role: "operador" }],
      error: null,
    });
    const ctx = await montarContextoShell(USER, "o1");
    expect(ctx.topbar.userRole).toBe("operador");
  });

  it("sem vínculo na concessão ativa ou com erro na leitura: cai no papel da obra (como antes)", async () => {
    h.membership.mockResolvedValue({ data: [{ projeto_id: "p9", role: "visualizador" }], error: null });
    expect((await montarContextoShell(USER, "o1")).topbar.userRole).toBe("gestor");
    h.membership.mockResolvedValue({ data: null, error: { message: "falhou" } });
    expect((await montarContextoShell(USER, "o1")).topbar.userRole).toBe("gestor");
  });

  it("cookie de obra fora das acessíveis: o vínculo não é usado (sem concessão ativa)", async () => {
    h.membership.mockResolvedValue({ data: [{ projeto_id: "p1", role: "visualizador" }], error: null });
    const ctx = await montarContextoShell(USER, "o-velha");
    expect(ctx.topbar.userRole).toBe("operador"); // fallback antigo da topbar, intacto
  });

  it("km: só as faixas das obras acessíveis entram, a de menor ordem vale; obra_faixa lida sem filtro de concessão", async () => {
    h.faixas.mockResolvedValue({
      data: [
        { obra_id: "o1", ordem: 2, rodovia: "BR-000", km_inicial: 50, km_final: 60 },
        { obra_id: "o1", ordem: 1, rodovia: "BR-000", km_inicial: 10, km_final: 12 },
        { obra_id: "alheia", ordem: 1, rodovia: "BR-000", km_inicial: 1, km_final: 2 },
        { obra_id: null, ordem: 1, rodovia: "BR-000", km_inicial: 3, km_final: 4 },
      ],
      error: null,
    });
    const ctx = await montarContextoShell(USER, "o1");
    const obras = ctx.topbar.concessoes.flatMap((c) => c.obras);
    expect(obras).toHaveLength(1);
    expect(obras[0].km).toContain("10,00");
    expect(obras[0].km).not.toContain("50,00");
  });

  it("erro ao ler as faixas: menu sem km, o resto monta", async () => {
    h.faixas.mockResolvedValue({ data: null, error: { message: "falhou" } });
    const ctx = await montarContextoShell(USER, "o1");
    expect(ctx.topbar.concessoes[0].obras[0].km).toBeNull();
    expect(ctx.obraAcessivel).toBe(true);
  });
});
