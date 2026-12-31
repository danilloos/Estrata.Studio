/** 0259: marcar o laboratorista responsável é só do administrador do cliente; a recusa do banco vira frase da tela. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), admin: true, escreve: true, revalidar: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidar }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: h.rpc }) }));
vi.mock("@/lib/auth", () => ({
  SO_CONSULTA: "só consulta",
  requireUser: async () => ({ id: "u" }),
  podeEscrever: async () => h.escreve,
  autorizar: async () => ({ isTenantAdmin: h.admin }),
  podeAdministrarCliente: (c: { isTenantAdmin: boolean }) => c.isTenantAdmin,
}));

import { desmarcarResponsavelAction, marcarResponsavelAction } from "@/app/(operacao)/laboratorios/actions";
import { listResponsaveis } from "../queries";

const LAB = "11111111-1111-4111-8111-111111111111";
const PESSOA = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  h.rpc.mockReset().mockResolvedValue({ data: "id", error: null });
  h.revalidar.mockReset();
  h.admin = true;
  h.escreve = true;
});

describe("marcar e desmarcar", () => {
  it("administrador: chama o banco com a função sem espaço sobrando", async () => {
    expect(await marcarResponsavelAction(LAB, PESSOA, "  Laboratorista  ")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("marcar_responsavel_laboratorio", { p_laboratorio: LAB, p_usuario: PESSOA, p_funcao: "Laboratorista" });
    expect(await desmarcarResponsavelAction(LAB, PESSOA)).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("desmarcar_responsavel_laboratorio", { p_laboratorio: LAB, p_usuario: PESSOA });
    expect(h.revalidar).toHaveBeenCalledWith(`/laboratorios/${LAB}`);
  });

  it("quem não administra não chega ao banco", async () => {
    h.admin = false;
    expect((await marcarResponsavelAction(LAB, PESSOA, "x y")).ok).toBe(false);
    expect((await desmarcarResponsavelAction(LAB, PESSOA)).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("pessoa não escolhida ou função curta não vai ao banco", async () => {
    expect(await marcarResponsavelAction(LAB, "", "Laboratorista")).toEqual({ ok: false, error: "Escolha a pessoa." });
    expect((await marcarResponsavelAction(LAB, PESSOA, "x")).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("recusa do banco vira frase da tela, sem texto do Postgres", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "23503", message: "violates" } });
    const r = await marcarResponsavelAction(LAB, PESSOA, "Laboratorista");
    expect(r).toEqual({ ok: false, error: expect.stringContaining("papel Laboratório") });
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "texto interno" } });
    expect(JSON.stringify(await marcarResponsavelAction(LAB, PESSOA, "Laboratorista"))).not.toContain("interno");
  });
});

describe("listResponsaveis", () => {
  it("falha de leitura é nula, não vazia", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "x" } });
    expect(await listResponsaveis(LAB)).toBeNull();
    h.rpc.mockResolvedValue({ data: [], error: null });
    expect(await listResponsaveis(LAB)).toEqual([]);
  });
});
