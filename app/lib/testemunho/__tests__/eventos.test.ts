import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: h.rpc }) }));

import { decidirPeca, FRASES_CAMADA, FRASES_DECISAO, marcarCamadaEnsaiar } from "../eventos";

const erro = (code: string, message = "x") => h.rpc.mockResolvedValue({ data: null, error: { code, message } });
beforeEach(() => h.rpc.mockReset().mockResolvedValue({ data: null, error: null }));

describe("decidirPeca", () => {
  it("chama a função do banco com o registro, a decisão e o motivo", async () => {
    expect(await decidirPeca("r1", "nova_extracao", "Desfez toda")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("testemunho_decidir", { p_recebimento: "r1", p_decisao: "nova_extracao", p_motivo: "Desfez toda" });
  });

  it("cada recusa do banco tem a sua frase", async () => {
    for (const [code, frase] of [
      ["42501", /gestor ou o administrador/i],
      ["23505", /já está registrada/i],
      ["P0002", /não encontrado/i],
      ["42883", /atualização do banco/i],
      ["XX000", /não foi possível/i],
    ] as const) {
      erro(code);
      expect(await decidirPeca("r1", "ensaiar", "m")).toEqual({ ok: false, error: expect.stringMatching(frase) });
    }
    for (const [inicio, frase] of FRASES_DECISAO) {
      erro("23514", `${inicio} e o resto.`);
      expect(await decidirPeca("r1", "ensaiar", "m")).toEqual({ ok: false, error: frase });
    }
  });
});

describe("marcarCamadaEnsaiar", () => {
  it("chama a função do banco com a camada, a marca e o motivo", async () => {
    expect(await marcarCamadaEnsaiar("c1", false, "Fina demais")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("testemunho_camada_ensaiar", { p_camada: "c1", p_ensaiar: false, p_motivo: "Fina demais" });
  });

  it("cada recusa do banco tem a sua frase", async () => {
    for (const [code, frase] of [
      ["42501", /só consulta/i],
      ["23505", /já está marcada/i],
      ["P0002", /não encontrada/i],
    ] as const) {
      erro(code);
      expect(await marcarCamadaEnsaiar("c1", false, "m")).toEqual({ ok: false, error: expect.stringMatching(frase) });
    }
    for (const [inicio, frase] of FRASES_CAMADA) {
      erro("23514", `${inicio} e o resto.`);
      expect(await marcarCamadaEnsaiar("c1", true, "")).toEqual({ ok: false, error: frase });
    }
  });
});
