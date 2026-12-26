import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-281 J2: `montarContextoShell` é o corpo que saiu do layout `(operacao)`. O comportamento com
 * obra fica coberto por `app/(operacao)/__tests__/layout.paralelo.test.tsx` (intacto); aqui, o
 * caso novo: sem obra ativa.
 */
const h = vi.hoisted(() => ({ podeEscrever: vi.fn(), membership: vi.fn(), cor: null as string | null, lidas: [] as string[] }));

const OBRAS = [
  { id: "o1", projeto_id: "p1", projeto_nome: "Concessão", nome: "Obra 1", codigo: "O1", role: "gestor" },
];

vi.mock("@/lib/auth", () => ({
  podeEscrever: (...a: unknown[]) => h.podeEscrever(...a),
  listAccessibleObras: async () => OBRAS,
}));
vi.mock("@/lib/tarefa/queries", () => ({ countTarefasAtivasUsuario: async () => 0 }));
vi.mock("@/lib/theme/queries", () => ({ getTenantAccentVars: async () => ({}) }));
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
        return b;
      };
      b.eq = () => b;
      b.in = async () => ({ data: [], error: null });
      b.maybeSingle = async () => {
        if (tabela === "projeto_membership") return h.membership();
        return { data: { nome: "N", is_tenant_admin: false, logo_url: null, cor_acento: h.cor } };
      };
      return b;
    },
  }),
}));

import { montarContextoShell } from "../contexto";

const USER = { id: "u1", email: "u@x.com" };

beforeEach(() => {
  h.podeEscrever.mockReset().mockResolvedValue(true);
  h.membership.mockReset().mockResolvedValue({ data: { role: "gestor" } });
  h.cor = null;
  h.lidas.length = 0;
});

describe("montarContextoShell — cor de acento", () => {
  it("vem na mesma leitura do cliente (uma ida só) e vira as variáveis do acento", async () => {
    h.cor = "#B8860B";
    const ctx = await montarContextoShell(USER, "o1");
    expect(h.lidas).toEqual(["id, nome, logo_url, cor_acento"]);
    expect(Object.keys(ctx.accentVars).sort()).toEqual(["--accent-300", "--accent-50", "--accent-500", "--accent-700", "--accent-900"]);
  });

  it("cor ausente ou inválida cai no padrão (a tela não quebra)", async () => {
    h.cor = null;
    const semCor = await montarContextoShell(USER, "o1");
    h.cor = "não é cor";
    const invalida = await montarContextoShell(USER, "o1");
    expect(invalida.accentVars).toEqual(semCor.accentVars);
    h.cor = "#B8860B";
    const propria = await montarContextoShell(USER, "o1");
    expect(propria.accentVars).not.toEqual(semCor.accentVars);
  });
});

describe("montarContextoShell", () => {
  it("sem obra: não consulta escrita, nenhuma obra fica ativa, não lê papel de membership", async () => {
    const ctx = await montarContextoShell(USER, null);
    expect(h.podeEscrever).not.toHaveBeenCalled();
    expect(h.membership).not.toHaveBeenCalled();
    expect(ctx.escreve).toBe(false);
    expect(ctx.obraAcessivel).toBe(false);
    expect(ctx.topbar.concessoes.some((c) => c.ativa || c.obras.some((o) => o.ativa))).toBe(false);
    expect(ctx.precisaAceitar).toBe(false);
  });

  it("com obra: escrita pela obra, obra ativa marcada, papel da concessão", async () => {
    const ctx = await montarContextoShell(USER, "o1");
    expect(h.podeEscrever).toHaveBeenCalledWith("o1");
    expect(ctx.escreve).toBe(true);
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
