import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0228: emissão da ficha antes da validação. A decisão de baixar o PDF (e a planilha) é uma função só em `lib/auth.ts`,
 * usada pela rota de exportação e pela tela. A regra por papel é provada em banco (C1355 a C1360); aqui, o contrato
 * da função e a paridade da lista de papéis da matriz.
 */
const h = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: h.rpc, from: h.from }),
}));
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { exportacoesDaFicha, obraDaFicha } from "../auth";
import {
  PAPEIS_EMITIR_FICHA_NAO_VALIDADA,
  PAPEIS_EMITIR_FICHA_REPROVADA,
  PAPEIS_PREENCHER_FICHA,
  PAPEIS_VER_FICHAS,
  USER_ROLES,
} from "@/lib/admin/schema";
import { FICHA_STATUSES } from "@/lib/ficha/status";

/** O banco responde por função; `ver` e `preencher` são as duas da 0226. */
function banco(ver: boolean, preencher: boolean) {
  h.rpc.mockImplementation(async (fn: string) => {
    if (fn === "pode_ver_fichas") return { data: ver, error: null };
    if (fn === "pode_preencher_ficha") return { data: preencher, error: null };
    return { data: null, error: { message: "função inesperada" } };
  });
}

beforeEach(() => h.rpc.mockReset());

describe("exportacoesDaFicha", () => {
  it("ficha validada: quem vê a ficha baixa PDF e planilha, com ou sem permissão de preencher", async () => {
    for (const preencher of [true, false]) {
      banco(true, preencher);
      expect(await exportacoesDaFicha("o-1", "validado")).toEqual({ pdf: true, xlsx: true });
    }
  });

  it("antes da validação (todo status diferente de validado): quem preenche e vê baixa só o PDF", async () => {
    banco(true, true);
    for (const s of FICHA_STATUSES.filter((x) => x !== "validado")) {
      expect(await exportacoesDaFicha("o-1", s), s).toEqual({ pdf: true, xlsx: false });
    }
  });

  it("antes da validação: quem só vê (leitor) não baixa nada, EXCETO a ficha reprovada (só o PDF)", async () => {
    banco(true, false);
    for (const s of FICHA_STATUSES.filter((x) => x !== "validado" && x !== "reprovado")) {
      expect(await exportacoesDaFicha("o-1", s), s).toEqual({ pdf: false, xlsx: false });
    }
    expect(await exportacoesDaFicha("o-1", "reprovado")).toEqual({ pdf: true, xlsx: false });
  });

  it("ficha reprovada: quem preenche e vê também baixa só o PDF (nunca a planilha)", async () => {
    banco(true, true);
    expect(await exportacoesDaFicha("o-1", "reprovado")).toEqual({ pdf: true, xlsx: false });
  });

  it("ficha reprovada: quem não vê a ficha (fiscal da usina, apontador) não baixa nada", async () => {
    banco(false, false);
    expect(await exportacoesDaFicha("o-1", "reprovado")).toEqual({ pdf: false, xlsx: false });
  });

  it("quem não vê a ficha (fiscal, apontador) não baixa nada, nem validada", async () => {
    banco(false, false);
    expect(await exportacoesDaFicha("o-1", "validado")).toEqual({ pdf: false, xlsx: false });
    expect(await exportacoesDaFicha("o-1", "em_ensaio")).toEqual({ pdf: false, xlsx: false });
  });

  it("preencher sem ver (caso impossível no banco) também nega: as duas condições valem", async () => {
    banco(false, true);
    expect(await exportacoesDaFicha("o-1", "rascunho")).toEqual({ pdf: false, xlsx: false });
  });

  it("passa a obra para o banco", async () => {
    banco(true, true);
    await exportacoesDaFicha("o-9", "rascunho");
    expect(h.rpc).toHaveBeenCalledWith("pode_ver_fichas", { p_obra: "o-9" });
    expect(h.rpc).toHaveBeenCalledWith("pode_preencher_ficha", { p_obra: "o-9" });
  });

  it("erro do banco ou situação desconhecida nega (deny by default)", async () => {
    h.rpc.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await exportacoesDaFicha("o-1", "validado")).toEqual({ pdf: false, xlsx: false });
    banco(true, true);
    expect(await exportacoesDaFicha("", "validado")).toEqual({ pdf: false, xlsx: false });
  });
});

describe("obraDaFicha", () => {
  it("lê a obra da ficha pela sessão (a RLS esconde ficha de fora da concessão)", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: { obra_id: "o-7" }, error: null });
    const eq = vi.fn(() => ({ maybeSingle }));
    h.from.mockReturnValue({ select: () => ({ eq }) });
    expect(await obraDaFicha("f-1")).toBe("o-7");
    expect(h.from).toHaveBeenCalledWith("ficha_en_saio");
    expect(eq).toHaveBeenCalledWith("id", "f-1");
  });

  it("ficha invisível ou erro: nulo", async () => {
    h.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) });
    expect(await obraDaFicha("f-1")).toBeNull();
    h.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: "x" } }) }) }) });
    expect(await obraDaFicha("f-1")).toBeNull();
  });
});

describe("papéis que emitem antes da validação (matriz)", () => {
  it("é quem preenche E vê: owner, admin, gestor, operador e laboratório; leitor, fiscal da usina e apontador ficam fora", () => {
    const esperado = PAPEIS_PREENCHER_FICHA.filter((p) => (PAPEIS_VER_FICHAS as readonly string[]).includes(p));
    expect([...PAPEIS_EMITIR_FICHA_NAO_VALIDADA].sort()).toEqual([...esperado].sort());
    expect([...PAPEIS_EMITIR_FICHA_NAO_VALIDADA].sort()).toEqual(["admin", "gestor", "laboratorio", "operador", "owner"]);
    for (const fora of ["leitor", "fiscal_usina", "apontador"]) {
      expect(PAPEIS_EMITIR_FICHA_NAO_VALIDADA as readonly string[], fora).not.toContain(fora);
    }
    for (const p of PAPEIS_EMITIR_FICHA_NAO_VALIDADA) expect(USER_ROLES as readonly string[]).toContain(p);
  });

  it("ficha reprovada: emite todo papel que vê as fichas (leitor incluído); fiscal da usina e apontador ficam fora", () => {
    expect([...PAPEIS_EMITIR_FICHA_REPROVADA].sort()).toEqual([...PAPEIS_VER_FICHAS].sort());
    expect(PAPEIS_EMITIR_FICHA_REPROVADA as readonly string[]).toContain("leitor");
    for (const fora of ["fiscal_usina", "apontador"]) {
      expect(PAPEIS_EMITIR_FICHA_REPROVADA as readonly string[], fora).not.toContain(fora);
    }
  });
});
